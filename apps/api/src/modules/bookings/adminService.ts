import {
  advanceAmount,
  allocateNumber,
  allowedEvents,
  applyAdjustment,
  derivePaymentStatus,
  formatReceiptNumber,
  parseRefundTiers,
  suggestRefund,
  nextAmountDue,
  splitTax,
  todayIST,
  transition,
  validateCustomAdvance,
  type BookingStatus,
  type Counter,
} from '@studio/booking-core';
import type { AdjustmentBody, AdminCreateBookingBody } from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Clock } from '../../lib/clock';
import { ApiError } from '../../lib/http';
import type { DomainEvents, EventBus } from '../events';
import type { AdminRepository } from './adminRepository';
import {
  BOOKINGS_NOT_CANCELLABLE,
  BOOKINGS_PAYMENT_WAITING,
  BOOKINGS_REFUND_DONE,
  BOOKINGS_REFUND_TOO_HIGH,
  BOOKINGS_NOT_FOUND,
  BOOKINGS_NOT_PAYABLE,
  BOOKINGS_METHOD_UNAVAILABLE,
} from './errors';
import { placeBooking } from './place';
import type { BookingsRepository, PlannedBooking } from './repository';
import type { BookingTerms, PricedSelection } from './service';

/** A payment waiting longer than this is flagged in the queue and in the owner's daily reminder. */
export const STALE_AFTER_HOURS = 24;

export interface ReceiptContext {
  prefix: string;
  counter: Counter;
  gstin: string;
  gstRateBp: number;
  gstInclusive: boolean;
  studio: { name: string; address: string; phone: string; email: string };
}

export interface AdminServiceDeps {
  repo: AdminRepository;
  bookingsRepo: BookingsRepository;
  clock: Clock;
  events: EventBus<DomainEvents>;
  receiptContext: () => Promise<ReceiptContext>;
  documents: (bookingId: string) => Promise<unknown>;
  refundContext: () => Promise<{ prefix: string; counter: Counter; studio: ReceiptContext['studio'] }>;
  documentType: (gstin: string) => 'receipt' | 'tax_invoice';
  terms: () => Promise<BookingTerms>;
  priceSelection: (body: AdminCreateBookingBody) => Promise<PricedSelection>;
  hashIp: (ip: string) => Promise<string>;
  random: (n: number) => Uint8Array;
}

const notFound = (what: string) => new ApiError(404, BOOKINGS_NOT_FOUND, `${what} not found`);
const ADJUST_MESSAGES = {
  reason_required: 'Say why you are changing the price (at least 3 characters).',
  invalid_amount: 'That amount is not valid.',
  discount_too_big: 'The discount is bigger than the total.',
  below_paid: 'The total cannot go below what has already been paid.',
} as const;

export function createAdminService(deps: AdminServiceDeps) {
  const { repo, clock, events } = deps;

  async function figuresOf(b: {
    id: string;
    estimateTotal: number;
    finalTotal: number | null;
    advanceDue: number;
  }) {
    const f = await repo.figures(b.id);
    return { total: b.finalTotal ?? b.estimateTotal, advanceDue: b.advanceDue, ...f };
  }

  /**
   * Issues the receipt and records the money as verified, in one batch (see the repository). The caller decides what
   * the booking does next; a number that was taken a moment ago just means: read the counter again.
   */
  async function verifyAndReceipt(input: {
    payment:
      | { existingId: string }
      | {
          id: string;
          method: string;
          kind: string;
          amount: number;
          utr: string | null;
          paidOn: string | null;
          note: string | null;
        };
    paymentId: string;
    kind: string;
    method: string;
    amount: number;
    utr: string | null;
    booking: {
      id: string;
      code: string;
      status: string;
      packageName: string;
      customerName: string;
      estimateTotal: number;
      finalTotal: number | null;
      advanceDue: number;
      linesSnapshot: string | null;
    };
    paidBefore: number;
    adminId: string;
    moveTo: BookingStatus | null;
  }) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const now = clock.now();
      const ctx = await deps.receiptContext();
      const alloc = allocateNumber(ctx.counter, todayIST(now));
      const number = formatReceiptNumber(ctx.prefix, alloc.fy, alloc.n);
      const type = deps.documentType(ctx.gstin);
      const split =
        type === 'tax_invoice'
          ? splitTax({ amount: input.amount, rateBp: ctx.gstRateBp, inclusive: ctx.gstInclusive })
          : { taxable: input.amount, tax: 0, total: input.amount };
      const total = input.booking.finalTotal ?? input.booking.estimateTotal;
      const paid = input.paidBefore + input.amount;
      const { extraPhotos } = await repo.figures(input.booking.id);
      const snapshot = {
        number,
        type,
        issuedAt: now.toISOString(),
        studio: ctx.studio,
        gstin: type === 'tax_invoice' ? ctx.gstin : null,
        gstRateBp: type === 'tax_invoice' ? ctx.gstRateBp : null,
        gstInclusive: ctx.gstInclusive,
        booking: {
          code: input.booking.code,
          packageName: input.booking.packageName,
          customerName: input.booking.customerName,
        },
        lines: input.booking.linesSnapshot ? JSON.parse(input.booking.linesSnapshot) : [],
        quoteTotal: input.booking.estimateTotal,
        total,
        adjustment: total - input.booking.estimateTotal,
        extraPhotos,
        payment: { method: input.method, kind: input.kind, amount: input.amount, utr: input.utr },
        paidToDate: paid,
        balance: Math.max(0, total - paid),
        taxable: split.taxable,
        tax: split.tax,
      };
      const res = await repo.verify({
        payment: input.payment,
        paymentId: input.paymentId,
        bookingId: input.booking.id,
        adminId: input.adminId,
        receipt: {
          id: nanoid(),
          number,
          type,
          taxableAmount: split.taxable,
          taxAmount: split.tax,
          snapshot: JSON.stringify(snapshot),
          nextFy: alloc.fy,
          nextNo: alloc.n + 1,
        },
        move: input.moveTo ? { from: input.booking.status, to: input.moveTo } : null,
        now,
      });
      if (res.ok) return { number, type };
      if (res.reason === 'already_done')
        throw new ApiError(409, 'BOOKINGS_PAYMENT_NOT_PENDING', 'This payment has already been checked.');
      // number_taken: someone else took this number a moment ago; try again with a fresh counter
    }
    throw new ApiError(500, 'COMMON_INTERNAL', 'Could not issue a receipt number. Please try again.');
  }

  return {
    // ---------------------------------------------------------------- queue and lists
    /** Payments waiting for the owner, oldest first, with how long each has waited. */
    async queue() {
      const now = clock.now().getTime();
      const rows = await repo.queue();
      return rows.map((r) => {
        const waitedMinutes = Math.max(0, Math.floor((now - new Date(r.submittedAt).getTime()) / 60_000));
        return {
          ...r,
          hasScreenshot: r.hasScreenshot === 1,
          waitedMinutes,
          stale: waitedMinutes >= STALE_AFTER_HOURS * 60,
        };
      });
    },
    list: (f: Parameters<typeof repo.list>[0]) => repo.list(f),
    ledger: (f: Parameters<typeof repo.ledger>[0]) => repo.ledger(f),

    /** The owner's "send balance reminder" button; nothing is sent on its own (DECISIONS #24). */
    async balanceReminder(bookingId: string) {
      const b = await repo.booking(bookingId);
      if (!b) throw notFound('Booking');
      const [figures, payments] = await Promise.all([repo.figures(b.id), repo.payments(b.id)]);
      const balance = (b.finalTotal ?? b.estimateTotal) - figures.verifiedPaid;
      if (!['confirmed', 'completed'].includes(b.status) || balance <= 0)
        throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'There is no balance to ask for on this booking.');
      if (payments.some((p) => p.status === 'submitted'))
        throw new ApiError(
          409,
          BOOKINGS_NOT_PAYABLE,
          'A payment is waiting for you to check. Check it first.',
        );
      await events.emit('balance.reminder', { bookingId, balance });
      return { balance };
    },

    async markCompleted(bookingId: string) {
      if (!(await repo.booking(bookingId))) throw notFound('Booking');
      const result = await repo.complete(bookingId, clock.now());
      if (result === 'early')
        throw new ApiError(
          409,
          'BOOKINGS_TOO_EARLY',
          'A booking can be marked completed from its last event day.',
        );
      if (result !== 'done')
        throw new ApiError(409, 'BOOKINGS_WRONG_STATE', 'Only a confirmed booking can be marked completed.');
      return { status: 'completed' as const };
    },

    async assignTeam(dayId: string, teamId: string | null) {
      const result = await repo.assignTeam(dayId, teamId);
      if (result === 'not_found')
        throw new ApiError(404, 'COMMON_NOT_FOUND', 'That booked day was not found.');
      if (result === 'busy')
        throw new ApiError(409, 'BOOKINGS_TEAM_BUSY', 'That team already has a booking on this date.');
      if (result === 'wrong_team')
        throw new ApiError(400, 'COMMON_BAD_REQUEST', 'Choose a team from the booked tier that is in use.');
      if (result === 'not_confirmed')
        throw new ApiError(409, 'BOOKINGS_WRONG_STATE', 'A team can be set once the booking is confirmed.');
      return { ok: true };
    },

    async detail(id: string) {
      const b = await repo.booking(id);
      if (!b) throw notFound('Booking');
      const [days, payments, changes, refunds, figures] = await Promise.all([
        repo.days(id),
        repo.payments(id),
        repo.changes(id),
        repo.refunds(id),
        repo.figures(id),
      ]);
      const total = b.finalTotal ?? b.estimateTotal;
      const f = { total, advanceDue: b.advanceDue, ...figures };
      const now = clock.now();
      return {
        id: b.id,
        code: b.code,
        status: b.status as BookingStatus,
        source: b.source,
        packageName: b.packageName,
        customer: { id: b.customerId, name: b.customerName, phone: b.customerPhone, email: b.customerEmail },
        days,
        lines: b.linesSnapshot ? JSON.parse(b.linesSnapshot) : [],
        quoteTotal: b.estimateTotal,
        total,
        adjustment: total - b.estimateTotal,
        extraPhotos: figures.extraPhotos,
        advanceDue: b.advanceDue,
        advance: { mode: b.advanceMode, value: b.advanceValue },
        paid: figures.verifiedPaid - figures.refunded,
        paymentStatus: derivePaymentStatus(f),
        next: nextAmountDue(f),
        method: b.paymentMethod,
        holdExpiresAt: b.holdExpiresAt,
        holdOver: b.holdExpiresAt !== null && new Date(b.holdExpiresAt) <= now,
        notes: b.notes,
        quoteRequestId: b.quoteRequestId,
        createdAt: b.createdAt,
        allowedEvents: allowedEvents(b.status as BookingStatus),
        payments: payments.map((p) => ({
          ...p,
          hasScreenshot: p.hasScreenshot === 1,
          waitedMinutes:
            p.status === 'submitted'
              ? Math.max(0, Math.floor((now.getTime() - new Date(p.createdAt).getTime()) / 60_000))
              : null,
        })),
        changes: changes.map((c) => ({
          ...c,
          before: JSON.parse(c.before),
          after: JSON.parse(c.after),
        })),
        refunds,
        cancellation:
          b.status === 'cancellation_requested'
            ? {
                reason: b.cancelReason,
                requestedAt: b.cancelRequestedAt,
                suggestion: await this.suggestion(b),
              }
            : null,
        reschedules: (await repo.reschedulesOf(b.id)).map((q) => ({ ...q, days: JSON.parse(q.days) })),
      };
    },

    // ---------------------------------------------------------------- verify / reject / cash
    /** The owner checked the money arrived. Only here does anything become verified (CLAUDE.md rule 6). */
    async verifyPayment(paymentId: string, adminId: string) {
      const p = await repo.paymentWithBooking(paymentId);
      if (!p) throw notFound('Payment');
      if (p.status !== 'submitted')
        throw new ApiError(409, 'BOOKINGS_PAYMENT_NOT_PENDING', 'This payment has already been checked.');
      const figures = await repo.figures(p.bookingId);
      let moveTo: BookingStatus | null = null;
      if (p.kind === 'advance') {
        const t = transition(p.bookingStatus as BookingStatus, 'verify_advance');
        if (!t.ok) throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'This booking cannot take a payment now.');
        moveTo = t.status;
      }
      const r = await verifyAndReceipt({
        payment: { existingId: p.id },
        paymentId: p.id,
        kind: p.kind,
        method: p.method,
        amount: p.amount,
        utr: p.utr,
        booking: {
          id: p.bookingId,
          code: p.code,
          status: p.bookingStatus,
          packageName: p.packageName,
          customerName: p.customerName,
          estimateTotal: p.estimateTotal,
          finalTotal: p.finalTotal,
          advanceDue: p.advanceDue,
          linesSnapshot: p.linesSnapshot,
        },
        paidBefore: figures.verifiedPaid - figures.refunded,
        adminId,
        moveTo,
      });
      await events.emit('payment.verified', { bookingId: p.bookingId, paymentId: p.id });
      if (moveTo === 'confirmed') await events.emit('booking.confirmed', { bookingId: p.bookingId });
      return { receiptNumber: r.number, documentType: r.type, bookingStatus: moveTo ?? p.bookingStatus };
    },

    /** The money did not arrive (or the reference is wrong). The booking waits again if its hold is still running. */
    async rejectPayment(paymentId: string, reason: string, adminId: string) {
      const p = await repo.paymentWithBooking(paymentId);
      if (!p) throw notFound('Payment');
      if (p.status !== 'submitted')
        throw new ApiError(409, 'BOOKINGS_PAYMENT_NOT_PENDING', 'This payment has already been checked.');
      const now = clock.now();
      let moveTo: BookingStatus | null = null;
      if (p.bookingStatus === 'payment_submitted') {
        const holdValid = p.holdExpiresAt !== null && new Date(p.holdExpiresAt) > now;
        const t = transition('payment_submitted', 'reject_payment', { holdValid });
        if (t.ok) moveTo = t.status;
      }
      const done = await repo.reject({
        paymentId: p.id,
        bookingId: p.bookingId,
        reason,
        adminId,
        moveTo,
        releaseDays: moveTo === 'expired',
        now,
      });
      if (!done)
        throw new ApiError(409, 'BOOKINGS_PAYMENT_NOT_PENDING', 'This payment has already been checked.');
      await events.emit('payment.rejected', { bookingId: p.bookingId, paymentId: p.id, reason });
      return { bookingStatus: moveTo ?? p.bookingStatus };
    },

    async documents(bookingId: string) {
      if (!(await repo.booking(bookingId))) throw notFound('Booking');
      return deps.documents(bookingId);
    },

    // ------------------------------------------------------------ cancellations and refunds
    /** The suggestion the owner sees: from the tiers frozen on the booking, on what is paid and not yet refunded. */
    async suggestion(b: { id: string; refundPolicySnapshot: string | null }) {
      const [figures, committed, first] = await Promise.all([
        repo.figures(b.id),
        repo.refundCommitted(b.id),
        repo.firstDay(b.id),
      ]);
      const refundable = Math.max(0, figures.verifiedPaid - committed);
      const s = first
        ? suggestRefund({
            firstEventDay: first,
            today: todayIST(clock.now()),
            verifiedPaid: refundable,
            tiers: parseRefundTiers(b.refundPolicySnapshot),
          })
        : { days: 0, pct: 0, amount: 0 };
      return { ...s, paid: figures.verifiedPaid, refundable, firstEventDay: first };
    },

    async cancellationRequests() {
      const rows = await repo.cancellationQueue();
      return {
        items: await Promise.all(
          rows.map(async (r) => {
            const b = await repo.booking(r.id);
            return {
              ...r,
              suggestion: await this.suggestion({
                id: r.id,
                refundPolicySnapshot: b?.refundPolicySnapshot ?? null,
              }),
            };
          }),
        ),
      };
    },

    /**
     * Approves a cancellation request or cancels directly. Status, released days and the pending refund record are
     * written together. A payment still waiting to be checked must be dealt with first: it may be real money.
     */
    async cancel(bookingId: string, body: { refundAmount?: number; reason: string }, adminId: string) {
      void adminId;
      const b = await repo.booking(bookingId);
      if (!b) throw notFound('Booking');
      const event = b.status === 'cancellation_requested' ? 'approve_cancellation' : 'owner_cancel';
      const t = transition(b.status as BookingStatus, event);
      if (!t.ok) throw new ApiError(409, BOOKINGS_NOT_CANCELLABLE, 'This booking cannot be cancelled now.');
      if ((await repo.waitingPayments(b.id)) > 0)
        throw new ApiError(
          409,
          BOOKINGS_PAYMENT_WAITING,
          'A payment is waiting to be checked. Mark it received or not received first.',
        );
      const sug = await this.suggestion(b);
      const amount = body.refundAmount ?? sug.amount;
      if (amount > sug.refundable)
        throw new ApiError(
          400,
          BOOKINGS_REFUND_TOO_HIGH,
          `At most ${sug.refundable} paise can be refunded: that is what was paid and not yet refunded.`,
        );
      const ok = await repo.finalizeCancel({
        bookingId: b.id,
        from: b.status,
        reason: body.reason || null,
        refund: amount > 0 ? { id: nanoid(), suggested: sug.amount, amount } : null,
        now: clock.now(),
      });
      if (!ok) throw new ApiError(409, BOOKINGS_NOT_CANCELLABLE, 'This booking changed. Please refresh.');
      await events.emit('booking.cancelled', { bookingId: b.id });
      return { status: 'cancelled' as const, refund: amount, suggested: sug.amount };
    },

    async declineCancellation(bookingId: string) {
      const b = await repo.booking(bookingId);
      if (!b) throw notFound('Booking');
      const t = transition(b.status as BookingStatus, 'decline_cancellation', {
        statusBeforeCancelRequest: b.statusBeforeCancelRequest as BookingStatus | null,
      });
      if (!t.ok)
        throw new ApiError(409, BOOKINGS_NOT_CANCELLABLE, 'There is no cancellation request to decline.');
      if (!(await repo.declineCancellation(b.id, t.status, clock.now())))
        throw new ApiError(409, BOOKINGS_NOT_CANCELLABLE, 'This booking changed. Please refresh.');
      await events.emit('booking.cancel_declined', { bookingId: b.id });
      return { status: t.status };
    },

    async refunds(status?: string) {
      return { items: await repo.refundList(status) };
    },

    /** The owner paid the refund. It gets the next refund-note number (own series, continuous). */
    async markRefunded(
      refundId: string,
      body: { method: string; utr: string; paidOn: string; note: string },
    ) {
      const r = await repo.refund(refundId);
      if (!r) throw notFound('Refund');
      if (r.status !== 'pending')
        throw new ApiError(409, BOOKINGS_REFUND_DONE, 'This refund is already marked as paid.');
      for (let attempt = 0; attempt < 4; attempt++) {
        const ctx = await deps.refundContext();
        const alloc = allocateNumber(ctx.counter, todayIST(clock.now()));
        const number = formatReceiptNumber(ctx.prefix, alloc.fy, alloc.n);
        const res = await repo.markRefundPaid({
          refundId,
          number,
          nextFy: alloc.fy,
          nextNo: alloc.counter.next,
          method: body.method,
          utr: body.utr || null,
          note: body.note || null,
          paidOn: body.paidOn,
          now: clock.now(),
        });
        if (res.ok) {
          await events.emit('refund.paid', { bookingId: r.bookingId, refundId });
          return { number };
        }
        if (res.reason === 'already_done')
          throw new ApiError(409, BOOKINGS_REFUND_DONE, 'This refund is already marked as paid.');
      }
      throw new ApiError(409, 'BOOKINGS_BUSY', 'Many changes at once. Please try again.');
    },

    // ------------------------------------------------------------ reschedule requests (the owner moves bookings in Phase 4)
    async rescheduleRequests(status = 'open') {
      const rows = await repo.rescheduleRequests(status);
      return { items: rows.map((q) => ({ ...q, days: JSON.parse(q.days) })) };
    },
    async declineReschedule(id: string) {
      const bookingId = await repo.declineReschedule(id, clock.now());
      if (!bookingId)
        throw new ApiError(409, 'BOOKINGS_ALREADY_ANSWERED', 'This request was already answered.');
      await events.emit('reschedule.declined', { bookingId });
      return { ok: true };
    },

    /** Cash the owner received: recorded as verified straight away, with its receipt. */
    async recordCash(
      bookingId: string,
      body: { amount: number; paidOn: string; note: string },
      adminId: string,
    ) {
      const b = await repo.booking(bookingId);
      if (!b) throw notFound('Booking');
      if (!['pending_payment', 'payment_submitted', 'confirmed', 'completed'].includes(b.status))
        throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'This booking cannot take a payment now.');
      const f = await figuresOf(b as never);
      const net = f.verifiedPaid - f.refunded;
      const remaining = f.total - net;
      if (remaining <= 0)
        throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'This booking is already paid in full.');
      if (body.amount > remaining)
        throw new ApiError(
          400,
          'BOOKINGS_AMOUNT_TOO_HIGH',
          'That is more than what is still due on this booking.',
        );
      const kind = net < f.advanceDue ? 'advance' : 'balance';
      const reachesAdvance = net + body.amount >= f.advanceDue;
      let moveTo: BookingStatus | null = null;
      if (reachesAdvance && (b.status === 'pending_payment' || b.status === 'payment_submitted')) {
        const t = transition(b.status as BookingStatus, 'verify_advance');
        if (t.ok) moveTo = t.status;
      }
      const id = nanoid();
      const r = await verifyAndReceipt({
        payment: {
          id,
          method: 'cash',
          kind,
          amount: body.amount,
          utr: null,
          paidOn: body.paidOn,
          note: body.note || null,
        },
        paymentId: id,
        kind,
        method: 'cash',
        amount: body.amount,
        utr: null,
        booking: {
          id: b.id,
          code: b.code,
          status: b.status,
          packageName: b.packageName,
          customerName: b.customerName,
          estimateTotal: b.estimateTotal,
          finalTotal: b.finalTotal,
          advanceDue: b.advanceDue,
          linesSnapshot: b.linesSnapshot,
        },
        paidBefore: net,
        adminId,
        moveTo,
      });
      await events.emit('payment.verified', { bookingId: b.id, paymentId: id });
      if (moveTo === 'confirmed') await events.emit('booking.confirmed', { bookingId: b.id });
      return {
        paymentId: id,
        receiptNumber: r.number,
        documentType: r.type,
        bookingStatus: moveTo ?? b.status,
      };
    },

    // ---------------------------------------------------------------- billing adjustments and custom advance
    async adjust(bookingId: string, body: AdjustmentBody, adminId: string) {
      const b = await repo.booking(bookingId);
      if (!b) throw notFound('Booking');
      if (['cancelled', 'expired', 'cancellation_requested'].includes(b.status))
        throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'This booking can no longer be re-priced.');
      const f = await figuresOf(b as never);
      const paid = f.verifiedPaid - f.refunded;
      const res = applyAdjustment({
        quote: b.estimateTotal,
        current: f.total,
        paid,
        adjustment: body.adjustment,
        reason: body.reason,
      });
      if (!res.ok) throw new ApiError(400, 'BOOKINGS_ADJUSTMENT_INVALID', ADJUST_MESSAGES[res.reason]);
      // The advance follows the new total, by how it was set: a percent is worked out again; a fixed amount stays
      // fixed but is capped at the new total (and comes back up if the total rises). Never below what is paid.
      const advanceDue = Math.min(
        res.total,
        Math.max(paid, advanceAmount({ mode: b.advanceMode, value: b.advanceValue }, res.total)),
      );
      await repo.changePrice({
        id: nanoid(),
        bookingId,
        finalTotal: res.total,
        advanceDue,
        adminId,
        kind: 'price',
        before: { total: f.total, advanceDue: b.advanceDue },
        after: { total: res.total, advanceDue, adjustment: body.adjustment },
        reason: body.reason,
        alsoLog:
          advanceDue === b.advanceDue
            ? undefined
            : {
                id: nanoid(),
                kind: 'advance',
                before: { advanceDue: b.advanceDue, mode: b.advanceMode, value: b.advanceValue },
                after: { advanceDue, mode: b.advanceMode, value: b.advanceValue },
                reason: `Follows the price change (${b.advanceMode === 'percent' ? `${b.advanceValue}% of the new total` : 'fixed amount, capped at the new total'}): ${body.reason}`,
              },
        now: clock.now(),
      });
      await events.emit('booking.adjusted', { bookingId });
      if (advanceDue !== b.advanceDue) await events.emit('booking.advance_changed', { bookingId });
      return { total: res.total, advanceDue };
    },

    async setAdvance(
      bookingId: string,
      body: { mode: 'percent' | 'fixed'; value: number; reason: string },
      adminId: string,
    ) {
      const b = await repo.booking(bookingId);
      if (!b) throw notFound('Booking');
      if (!['pending_payment', 'payment_submitted', 'confirmed'].includes(b.status))
        throw new ApiError(
          409,
          BOOKINGS_NOT_PAYABLE,
          'The advance of this booking can no longer be changed.',
        );
      const f = await figuresOf(b as never);
      const paid = f.verifiedPaid - f.refunded;
      const v = validateCustomAdvance({
        advance: { mode: body.mode, value: body.value },
        total: f.total,
        paid,
      });
      if (!v.ok)
        throw new ApiError(
          400,
          'BOOKINGS_ADVANCE_INVALID',
          v.reason === 'below_paid'
            ? 'The advance cannot be less than what has already been paid.'
            : v.reason === 'above_total'
              ? 'The advance cannot be more than the total.'
              : 'That advance is not valid.',
        );
      await repo.changePrice({
        id: nanoid(),
        bookingId,
        finalTotal: f.total,
        advanceDue: v.amount,
        adminId,
        kind: 'advance',
        before: { advanceDue: b.advanceDue, mode: b.advanceMode, value: b.advanceValue },
        after: { advanceDue: v.amount, mode: body.mode, value: body.value },
        reason: body.reason,
        advance: { mode: body.mode, value: body.value },
        now: clock.now(),
      });
      await events.emit('booking.advance_changed', { bookingId });
      return { advanceDue: v.amount };
    },

    // ---------------------------------------------------------------- quote requests and owner-made bookings
    quoteRequests: async (status?: string) =>
      (await repo.quoteRequests(status)).map((q) => ({ ...q, dates: JSON.parse(q.dates) })),
    async declineQuoteRequest(id: string) {
      if (!(await repo.quoteRequest(id))) throw notFound('Quote request');
      if (!(await repo.declineQuoteRequest(id, clock.now())))
        throw new ApiError(409, 'BOOKINGS_QUOTE_HANDLED', 'This request was already handled.');
    },

    /**
     * The owner makes a booking (from a quote request, or a phone enquiry) with an agreed total and advance. It goes
     * through the same capacity guard and the same state machine; it skips only Turnstile, the rate limit and the
     * 2-unpaid limit. The date is held for the "admin" hold hours.
     */
    async createBooking(body: AdminCreateBookingBody) {
      const now = clock.now();
      const terms = await deps.terms();
      if (!terms.methods.includes(body.method))
        throw new ApiError(400, BOOKINGS_METHOD_UNAVAILABLE, 'That way of paying is not turned on.');
      if (body.quoteRequestId) {
        const q = await repo.quoteRequest(body.quoteRequestId);
        if (!q) throw notFound('Quote request');
        if (q.status !== 'new')
          throw new ApiError(409, 'BOOKINGS_QUOTE_HANDLED', 'This request was already handled.');
      }
      const q = await deps.priceSelection(body);
      const total = body.customTotal ?? q.estimate.total;
      const lines = [...q.estimate.lines];
      if (total !== q.estimate.total)
        lines.push({
          key: 'custom',
          label: 'Agreed with the studio',
          detail: 'Adjustment to the price list',
          amount: total - q.estimate.total,
        });
      let advanceDue = q.estimate.advanceDue;
      let advance = q.advance;
      if (body.advance) {
        const v = validateCustomAdvance({ advance: body.advance, total, paid: 0 });
        if (!v.ok)
          throw new ApiError(
            400,
            'BOOKINGS_ADVANCE_INVALID',
            v.reason === 'above_total'
              ? 'The advance cannot be more than the total.'
              : 'That advance is not valid.',
          );
        advanceDue = v.amount;
        advance = body.advance;
      } else if (body.customTotal !== undefined) {
        advanceDue = advanceAmount(advance, total);
      }
      const holdHours = terms.holdHours.admin ?? 48;
      const holdExpiresAt = new Date(now.getTime() + holdHours * 3_600_000).toISOString();
      const existing = await deps.bookingsRepo.customerByPhone(body.customer.phone);
      const id = nanoid();
      const plan: PlannedBooking = {
        id,
        code: '',
        customer: { id: existing?.id ?? nanoid(), isNew: !existing, ...body.customer },
        packageId: q.package.id,
        packagePrice: q.package.basePrice,
        priceVersion: q.priceVersion,
        total,
        advanceDue,
        advanceMode: advance.mode,
        advanceValue: advance.value,
        method: body.method,
        holdExpiresAt,
        refundPolicySnapshot: JSON.stringify(terms.refundPolicy),
        source: 'admin',
        quoteRequestId: body.quoteRequestId ?? null,
        linesSnapshot: JSON.stringify(lines),
        ipHash: null,
        notes: body.notes || null,
        tierId: q.package.tierId,
        hours: q.estimate.hours,
        dates: [...q.dates].sort(),
        addons: [
          ...q.addons.map((a) => ({ ...a, id: a.id as string | null, travelZone: null as string | null })),
          ...(q.travelZone
            ? q.estimate.lines
                .filter((l) => l.key === 'travel')
                .map((l) => ({
                  id: null,
                  name: `Travel: ${q.travelZone}`,
                  qty: 1,
                  unitPrice: l.amount,
                  lineTotal: l.amount,
                  travelZone: q.travelZone,
                }))
            : []),
        ],
      };
      await placeBooking(
        deps.bookingsRepo,
        plan,
        terms.bookingPrefix,
        deps.random,
        now,
        'One of those dates is already full.',
      );
      await events.emit('booking.created', { bookingId: id });
      return { id, code: plan.code, total, advanceDue, holdExpiresAt, dates: plan.dates };
    },
  };
}
export type AdminService = ReturnType<typeof createAdminService>;
