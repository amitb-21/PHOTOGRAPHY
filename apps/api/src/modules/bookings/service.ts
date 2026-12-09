import {
  checkQuote,
  derivePaymentStatus,
  generateBookingCode,
  maskPhone,
  nextAmountDue,
  normalizeBookingCode,
  transition,
  type BookingStatus,
} from '@studio/booking-core';
import type { CreateBookingBody, QuoteRequestBody, SubmitPaymentBody } from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Clock } from '../../lib/clock';
import { ApiError } from '../../lib/http';
import type { Limiter } from '../../lib/ratelimit';
import type { Turnstile } from '../../lib/turnstile';
import type { DomainEvents, EventBus } from '../events';
import {
  BOOKINGS_BAD_REFERENCE,
  BOOKINGS_HOLD_EXPIRED,
  BOOKINGS_HUMAN_CHECK_FAILED,
  BOOKINGS_NOT_FOUND,
  BOOKINGS_NOT_PAYABLE,
  BOOKINGS_PAY_AT_STUDIO,
  BOOKINGS_PAYMENT_PENDING,
  BOOKINGS_UTR_USED,
  BOOKINGS_METHOD_UNAVAILABLE,
  BOOKINGS_PRICE_CHANGED,
  BOOKINGS_QUOTE_NEEDED,
  BOOKINGS_RATE_LIMITED,
  BOOKINGS_SLOT_TAKEN,
  BOOKINGS_TOO_MANY_UNPAID,
} from './errors';
import type { BookingsRepository, PlannedBooking } from './repository';

/** The two things this module needs from the packages and payments modules (wired in compose.ts, mocked in tests). */
export interface PricedSelection {
  priceVersion: number;
  package: { id: string; name: string; tierId: string; basePrice: number };
  estimate: {
    lines: { key: string; label: string; detail: string; amount: number }[];
    total: number;
    advanceDue: number;
    hours: number;
    travelQuoted: boolean;
  };
  advance: { mode: 'percent' | 'fixed'; value: number };
  addons: { id: string; name: string; qty: number; unitPrice: number; lineTotal: number }[];
  travelZone: string | null;
  dates: string[];
}
export interface BookingTerms {
  methods: readonly string[];
  holdHours: Record<string, number>;
  refundPolicy: unknown;
  bookingPrefix: string;
}

export interface Instructions {
  methodId: string;
  title: string;
  lines: { label: string; value: string }[];
  link?: string;
}
export type ReferenceAnswer = {
  needsReference: boolean;
  check: { ok: true; reference: string | null } | { ok: false; code: string; message: string };
} | null;

/** What a payment screenshot may be: checked by its first bytes, never by the name or the type the browser claims. */
export const SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export function sniffImage(b: Uint8Array): { type: string; ext: string } | null {
  const at = (o: number, s: number[]) => s.every((v, i) => b[o + i] === v);
  if (at(0, [0xff, 0xd8, 0xff])) return { type: 'image/jpeg', ext: 'jpg' };
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: 'image/png', ext: 'png' };
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]))
    return { type: 'image/webp', ext: 'webp' };
  return null;
}

export interface BookingsServiceDeps {
  repo: BookingsRepository;
  clock: Clock;
  events: EventBus<DomainEvents>;
  turnstile: Turnstile;
  bookingLimiter: Limiter;
  quoteLimiter: Limiter;
  hashIp: (ip: string) => Promise<string>;
  priceSelection: (body: CreateBookingBody) => Promise<PricedSelection>;
  terms: () => Promise<BookingTerms>;
  random?: (n: number) => Uint8Array;
  viewLimiter: Limiter;
  payLimiter: Limiter;
  screenshotLimiter: Limiter;
  instructions: (methodId: string, amount: number, reference: string) => Promise<Instructions | null>;
  checkReference: (methodId: string, input: string | undefined) => Promise<ReferenceAnswer>;
  bucket: Pick<R2Bucket, 'put' | 'get'>;
}

/** Most bookings still waiting for their first payment, for one phone number or one visitor. */
export const MAX_UNPAID = 2;

const cryptoRandom = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export function createBookingsService(deps: BookingsServiceDeps) {
  const { repo, clock, events, turnstile } = deps;
  const random = deps.random ?? cryptoRandom;

  async function limit(limiter: Limiter, ip: string) {
    const hit = await limiter.hit(ip);
    if (!hit.ok)
      throw new ApiError(
        429,
        BOOKINGS_RATE_LIMITED,
        'Too many requests from this connection. Please wait a little and try again.',
        { retryAfter: hit.retryAfter },
        { 'Retry-After': String(hit.retryAfter) },
      );
  }
  async function gate(limiter: Limiter, ip: string, token: string) {
    await limit(limiter, ip);
    if (!(await turnstile.verify(token, ip)))
      throw new ApiError(403, BOOKINGS_HUMAN_CHECK_FAILED, 'The human check did not pass. Please try again.');
  }

  async function load(rawCode: string) {
    const b = await repo.byCode(normalizeBookingCode(rawCode));
    if (!b) throw new ApiError(404, BOOKINGS_NOT_FOUND, 'We could not find a booking with that code.');
    return b;
  }

  return {
    /** A customer books: price check, limits, then the dates are held in one batch. */
    async create(body: CreateBookingBody, ip: string) {
      await gate(deps.bookingLimiter, ip, body.turnstileToken);
      const now = clock.now();
      const terms = await deps.terms();
      if (!terms.methods.includes(body.method))
        throw new ApiError(
          400,
          BOOKINGS_METHOD_UNAVAILABLE,
          'That way of paying is not available. Please choose another.',
        );
      const q = await deps.priceSelection(body);
      if (q.estimate.travelQuoted)
        throw new ApiError(
          400,
          BOOKINGS_QUOTE_NEEDED,
          'Travel to that place is quoted by the studio. Please send a custom quote request instead.',
        );
      const check = checkQuote(
        { priceVersion: body.priceVersion, expectedTotal: body.expectedTotal },
        { priceVersion: q.priceVersion, total: q.estimate.total },
      );
      if (!check.ok)
        throw new ApiError(
          409,
          BOOKINGS_PRICE_CHANGED,
          'The price changed while you were booking. Please check the new price.',
          { priceVersion: q.priceVersion, total: q.estimate.total, advanceDue: q.estimate.advanceDue },
        );

      const ipHash = await deps.hashIp(ip);
      const tooMany = new ApiError(
        409,
        BOOKINGS_TOO_MANY_UNPAID,
        `You already have ${MAX_UNPAID} bookings waiting for payment. Please pay for one, or wait for it to expire, before booking another.`,
      );
      if ((await repo.unpaidCount({ phone: body.customer.phone }, now)) >= MAX_UNPAID) throw tooMany;
      if ((await repo.unpaidCount({ ipHash }, now)) >= MAX_UNPAID) throw tooMany;

      const holdHours = terms.holdHours[body.method] ?? 24;
      const holdExpiresAt = new Date(now.getTime() + holdHours * 3_600_000).toISOString();
      const existing = await repo.customerByContact(body.customer.phone, body.customer.email);
      const id = nanoid();
      const plan: PlannedBooking = {
        id,
        code: '',
        customer: {
          id: existing?.id ?? nanoid(),
          isNew: !existing,
          name: body.customer.name,
          phone: body.customer.phone,
          email: body.customer.email,
        },
        packageId: q.package.id,
        packagePrice: q.package.basePrice,
        priceVersion: q.priceVersion,
        total: q.estimate.total,
        advanceDue: q.estimate.advanceDue,
        advanceMode: q.advance.mode,
        advanceValue: q.advance.value,
        method: body.method,
        holdExpiresAt,
        refundPolicySnapshot: JSON.stringify(terms.refundPolicy),
        source: 'public',
        quoteRequestId: null,
        linesSnapshot: JSON.stringify(q.estimate.lines),
        ipHash,
        notes: null,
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

      for (let attempt = 0; attempt < 4; attempt++) {
        plan.code = generateBookingCode(terms.bookingPrefix, random);
        const res = await repo.place(plan, now);
        if (res.ok) {
          await events.emit('booking.created', { bookingId: id });
          return {
            code: plan.code,
            status: 'pending_payment' as const,
            method: body.method,
            total: plan.total,
            advanceDue: plan.advanceDue,
            holdExpiresAt,
            dates: plan.dates,
          };
        }
        if (res.reason === 'slot_taken')
          throw new ApiError(
            409,
            BOOKINGS_SLOT_TAKEN,
            'Sorry, one of those dates was just taken. Please choose other dates.',
            { dates: await repo.fullDates(plan.tierId, plan.dates, now) },
          );
        // code_taken: a one-in-a-billion clash; try another code
      }
      throw new ApiError(500, 'COMMON_INTERNAL', 'Could not create a booking code. Please try again.');
    },

    /** "Request a custom quote": stored for the owner; nothing is held and nothing is paid. */
    async requestQuote(body: QuoteRequestBody, ip: string) {
      await gate(deps.quoteLimiter, ip, body.turnstileToken);
      const id = nanoid();
      await repo.insertQuoteRequest({
        id,
        name: body.name,
        phone: body.phone,
        email: body.email,
        eventType: body.eventType,
        dates: [...new Set(body.dates)].sort(),
        location: body.location,
        notes: body.notes,
        ipHash: await deps.hashIp(ip),
      });
      await events.emit('quote.requested', { quoteRequestId: id });
      return { ok: true as const };
    },

    /** The customer's booking page: the code is the key. Phone is masked; no account details unless a payment is due. */
    async view(rawCode: string, ip: string) {
      await limit(deps.viewLimiter, ip);
      const b = await load(rawCode);
      const now = clock.now();
      const [days, payments, figures] = await Promise.all([
        repo.daysOf(b.id),
        repo.paymentsOf(b.id),
        repo.figures(b.id),
      ]);
      const total = b.finalTotal ?? b.estimateTotal;
      const f = { total, advanceDue: b.advanceDue, ...figures };
      const next = nextAmountDue(f);
      const holdOver = b.holdExpiresAt !== null && new Date(b.holdExpiresAt) <= now;
      const waiting = payments.some((p) => p.status === 'submitted');
      const canPay =
        !waiting &&
        next.kind !== 'none' &&
        ((b.status === 'pending_payment' && !holdOver) ||
          (b.status === 'confirmed' && next.kind === 'balance'));
      const method = b.paymentMethod ?? '';
      return {
        code: b.code,
        status: b.status as BookingStatus,
        packageName: b.packageName,
        dates: days.map((d) => d.date),
        hours: days[0]?.hours ?? null,
        lines: b.linesSnapshot ? JSON.parse(b.linesSnapshot) : [],
        total,
        advanceDue: b.advanceDue,
        paid: figures.verifiedPaid - figures.refunded,
        paymentStatus: derivePaymentStatus(f),
        next: canPay ? next : { kind: 'none' as const, amount: 0 },
        method,
        holdExpiresAt: b.status === 'pending_payment' ? b.holdExpiresAt : null,
        holdOver: b.status === 'pending_payment' && holdOver,
        customer: { name: b.customerName, phone: maskPhone(b.customerPhone) },
        refundPolicy: b.refundPolicySnapshot ? JSON.parse(b.refundPolicySnapshot) : [],
        payments: payments.map((p) => ({
          id: p.id,
          method: p.method,
          kind: p.kind,
          amount: p.amount,
          status: p.status,
          hasScreenshot: p.hasScreenshot === 1,
          rejectedReason: p.rejectedReason,
          createdAt: p.createdAt,
        })),
        instructions: canPay && method ? await deps.instructions(method, next.amount, b.code) : null,
      };
    },

    /**
     * "I paid": the customer sends the transaction reference. The amount is fixed by the server (the next amount due);
     * nothing here marks anything verified. The owner checks the money arrived (CLAUDE.md rule 6).
     */
    async submitPayment(rawCode: string, body: SubmitPaymentBody, ip: string) {
      await limit(deps.payLimiter, ip);
      const b = await load(rawCode);
      const now = clock.now();
      const [payments, figures] = await Promise.all([repo.paymentsOf(b.id), repo.figures(b.id)]);
      const f = { total: b.finalTotal ?? b.estimateTotal, advanceDue: b.advanceDue, ...figures };
      const next = nextAmountDue(f);
      if (payments.some((p) => p.status === 'submitted'))
        throw new ApiError(
          409,
          BOOKINGS_PAYMENT_PENDING,
          'Your payment is already with the studio, waiting to be checked.',
        );
      const first = b.status === 'pending_payment';
      if (!(first || (b.status === 'confirmed' && next.kind === 'balance')) || next.kind === 'none')
        throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'Nothing is due on this booking right now.');
      if (first && b.holdExpiresAt && new Date(b.holdExpiresAt) <= now)
        throw new ApiError(
          409,
          BOOKINGS_HOLD_EXPIRED,
          'The time to pay for this booking has run out. Please contact the studio.',
        );
      const method = body.method ?? b.paymentMethod ?? '';
      const answer = await deps.checkReference(method, body.utr);
      if (!answer) throw new ApiError(400, BOOKINGS_BAD_REFERENCE, 'That way of paying is not available.');
      if (!answer.needsReference)
        throw new ApiError(
          400,
          BOOKINGS_PAY_AT_STUDIO,
          'Cash is paid at the studio; the studio will record it.',
        );
      if (!answer.check.ok) throw new ApiError(400, BOOKINGS_BAD_REFERENCE, answer.check.message);
      const utr = answer.check.reference;
      if (utr && (await repo.utrInUse(utr)))
        throw new ApiError(
          409,
          BOOKINGS_UTR_USED,
          'That reference was already used. Check it, or contact the studio.',
        );
      const moveTo = first ? transition('pending_payment', 'submit_payment') : null;
      if (moveTo && !moveTo.ok)
        throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'Nothing is due on this booking right now.');
      const id = nanoid();
      const written = await repo.submitPayment({
        id,
        bookingId: b.id,
        status: b.status,
        method,
        kind: next.kind,
        amount: next.amount,
        utr,
        moveTo: moveTo?.ok ? moveTo.status : null,
        now,
      });
      if (!written)
        throw new ApiError(
          409,
          BOOKINGS_PAYMENT_PENDING,
          'This booking changed while you were sending. Please refresh and check.',
        );
      await events.emit('payment.submitted', { bookingId: b.id, paymentId: id });
      return { paymentId: id, amount: next.amount, kind: next.kind };
    },

    /** An optional picture of the payment. Stored in R2 by its first bytes' type; the owner still checks the money. */
    async addScreenshot(rawCode: string, paymentId: string, bytes: Uint8Array, ip: string) {
      await limit(deps.screenshotLimiter, ip);
      const b = await load(rawCode);
      const pay = await repo.paymentOf(b.id, paymentId);
      if (!pay) throw new ApiError(404, BOOKINGS_NOT_FOUND, 'Payment not found');
      if (pay.status !== 'submitted')
        throw new ApiError(409, BOOKINGS_NOT_PAYABLE, 'This payment has already been checked.');
      if (pay.key)
        throw new ApiError(409, 'BOOKINGS_SCREENSHOT_EXISTS', 'A picture was already added to this payment.');
      if (bytes.byteLength === 0 || bytes.byteLength > SCREENSHOT_MAX_BYTES)
        throw new ApiError(413, 'BOOKINGS_SCREENSHOT_TOO_LARGE', 'The picture must be 5 MB or smaller.');
      const kind = sniffImage(bytes);
      if (!kind) throw new ApiError(415, 'BOOKINGS_SCREENSHOT_TYPE', 'Send a JPEG, PNG or WebP picture.');
      const key = `payment-proofs/${paymentId}.${kind.ext}`;
      // Claim the slot first (only while pending and empty), so two uploads at once cannot both win and nothing is overwritten.
      if (!(await repo.claimScreenshot(paymentId, key)))
        throw new ApiError(
          409,
          'BOOKINGS_SCREENSHOT_EXISTS',
          'A picture was already added to this payment, or it has been checked.',
        );
      try {
        await deps.bucket.put(key, bytes, { httpMetadata: { contentType: kind.type } });
      } catch (err) {
        await repo.releaseScreenshot(paymentId);
        throw err;
      }
      return { ok: true as const };
    },

    /** Admin only (the route sits behind the sign-in check): the stored picture of a payment. */
    async screenshotOf(paymentId: string) {
      const key = await repo.screenshotKey(paymentId);
      if (!key) throw new ApiError(404, BOOKINGS_NOT_FOUND, 'No screenshot');
      const obj = await deps.bucket.get(key);
      if (!obj) throw new ApiError(404, BOOKINGS_NOT_FOUND, 'No screenshot');
      return {
        body: obj.body,
        type: obj.httpMetadata?.contentType ?? 'application/octet-stream',
        name: key.split('/').pop()!,
      };
    },

    /** Hourly: holds that ran out release their dates. */
    expireHolds: () => repo.expireHolds(clock.now()),
  };
}
export type BookingsService = ReturnType<typeof createBookingsService>;
