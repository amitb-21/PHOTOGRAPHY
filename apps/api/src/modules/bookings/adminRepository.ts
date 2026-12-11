/** All SQL for the owner's side: lists, detail, verifying money (with receipt numbers), adjustments, quote requests. */
import { derivePaymentStatus } from '@studio/booking-core';
import { ledger, type LedgerFilter } from './ledger';
import { completeOne } from './completion';
import { assignTeam, daysWithTeams, fillOnlyFreeTeam } from './teamDays';
export interface QueueRow {
  paymentId: string;
  bookingId: string;
  code: string;
  customerName: string;
  customerPhone: string;
  method: string;
  kind: string;
  amount: number;
  utr: string | null;
  hasScreenshot: number;
  submittedAt: string;
  bookingStatus: string;
  bookingTotal: number;
}

export interface BookingFull {
  id: string;
  code: string;
  status: string;
  source: string;
  packageId: string;
  packageName: string;
  estimateTotal: number;
  finalTotal: number | null;
  advanceDue: number;
  advanceMode: 'percent' | 'fixed';
  advanceValue: number;
  paymentMethod: string | null;
  holdExpiresAt: string | null;
  refundPolicySnapshot: string | null;
  linesSnapshot: string | null;
  notes: string | null;
  quoteRequestId: string | null;
  statusBeforeCancelRequest: string | null;
  cancelReason: string | null;
  cancelRequestedAt: string | null;
  createdAt: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
}

export interface ReceiptWrite {
  id: string;
  number: string;
  type: 'receipt' | 'tax_invoice';
  taxableAmount: number;
  taxAmount: number;
  snapshot: string;
  /** The counter to store after this number (financial year and the number the next receipt gets). */
  nextFy: string;
  nextNo: number;
}

/** Verified money minus refunds paid out. */
const NET = `((SELECT COALESCE(SUM(amount), 0) FROM payments WHERE booking_id = b.id AND status = 'verified')
      - (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE booking_id = b.id AND status = 'refunded'))`;
const TOTAL = 'COALESCE(b.final_total, b.estimate_total)';
/** The same four answers as derivePaymentStatus, as SQL, so the list can be filtered before paging. */
const PAYMENT_IS: Record<string, string> = {
  unpaid: `${NET} <= 0`,
  fully_paid: `${NET} > 0 AND ${NET} >= ${TOTAL}`,
  advance_paid: `${NET} > 0 AND ${NET} < ${TOTAL} AND ${NET} >= b.advance_due`,
  partly_paid: `${NET} > 0 AND ${NET} < ${TOTAL} AND ${NET} < b.advance_due`,
};

export interface VerifyPlan {
  /** An existing submitted payment, or a new one (cash the owner received). */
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
  bookingId: string;
  adminId: string;
  receipt: ReceiptWrite;
  /** Set when the booking moves (for example to confirmed); `from` is the status it was read in. */
  move: { from: string; to: string } | null;
  now: Date;
}

export type VerifyResult = { ok: true } | { ok: false; reason: 'number_taken' | 'already_done' };

export function createAdminRepository(db: D1Database) {
  const all = async <T>(sql: string, ...b: unknown[]) =>
    (
      await db
        .prepare(sql)
        .bind(...b)
        .all<T>()
    ).results;
  const one = <T>(sql: string, ...b: unknown[]) =>
    db
      .prepare(sql)
      .bind(...b)
      .first<T>();

  return {
    // ---------------------------------------------------------------- lists
    queue: () =>
      all<QueueRow>(
        `SELECT p.id AS paymentId, b.id AS bookingId, b.code, b.customer_name AS customerName, c.phone AS customerPhone,
                p.method, p.kind, p.amount, p.utr, p.screenshot_r2_key IS NOT NULL AS hasScreenshot,
                p.created_at AS submittedAt, b.status AS bookingStatus, COALESCE(b.final_total, b.estimate_total) AS bookingTotal
           FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN customers c ON c.id = b.customer_id
          WHERE p.status = 'submitted' ORDER BY p.created_at, p.rowid`,
      ),
    ledger: (f: LedgerFilter) => ledger(db, f),
    complete: (bookingId: string, now: Date) => completeOne(db, bookingId, now),
    async list(f: {
      status?: string;
      q?: string;
      payment?: string;
      from?: string;
      to?: string;
      limit: number;
      offset: number;
    }) {
      const where: string[] = [];
      const b: unknown[] = [];
      if (f.status) {
        where.push('b.status = ?');
        b.push(f.status);
      }
      if (f.q) {
        where.push(
          "(b.code LIKE ? ESCAPE '\\' OR b.customer_name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\')",
        );
        const like = `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
        b.push(like, like, like);
      }
      if (f.payment && PAYMENT_IS[f.payment]) where.push(PAYMENT_IS[f.payment]!);
      if (f.from || f.to) {
        // any event day inside the range
        where.push(
          'EXISTS (SELECT 1 FROM booking_days d WHERE d.booking_id = b.id AND d.date BETWEEN ? AND ?)',
        );
        b.push(f.from ?? '0000-01-01', f.to ?? '9999-12-31');
      }
      const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const items = await all<{ total: number; advanceDue: number; verifiedPaid: number; refunded: number }>(
        `SELECT b.id, b.code, b.status, b.source, p.name AS packageName, b.customer_name AS customerName, c.phone AS customerPhone,
                (SELECT MIN(date) FROM booking_days WHERE booking_id = b.id) AS firstDate,
                COALESCE(b.final_total, b.estimate_total) AS total,
                (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE booking_id = b.id AND status = 'verified') AS paid,
                (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE booking_id = b.id AND status = 'verified') AS verifiedPaid,
                (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE booking_id = b.id AND status = 'refunded') AS refunded,
                b.advance_due AS advanceDue, b.created_at AS createdAt
           FROM bookings b JOIN customers c ON c.id = b.customer_id JOIN packages p ON p.id = b.package_id
           ${w} ORDER BY b.created_at DESC, b.rowid DESC LIMIT ? OFFSET ?`,
        ...b,
        f.limit,
        f.offset,
      );
      const total = (await one<{ n: number }>(
        `SELECT COUNT(*) AS n FROM bookings b JOIN customers c ON c.id = b.customer_id ${w}`,
        ...b,
      ))!.n;
      return { items: items.map((x) => ({ ...x, paymentStatus: derivePaymentStatus(x) })), total };
    },

    // ---------------------------------------------------------------- one booking
    booking: (id: string) =>
      one<BookingFull>(
        `SELECT b.id, b.code, b.status, b.source, b.package_id AS packageId, p.name AS packageName,
                b.estimate_total AS estimateTotal, b.final_total AS finalTotal, b.advance_due AS advanceDue,
                b.advance_mode AS advanceMode, b.advance_value AS advanceValue, b.payment_method AS paymentMethod,
                b.hold_expires_at AS holdExpiresAt, b.refund_policy_snapshot AS refundPolicySnapshot,
                b.lines_snapshot AS linesSnapshot, b.notes, b.quote_request_id AS quoteRequestId,
                b.status_before_cancel_request AS statusBeforeCancelRequest, b.cancel_reason AS cancelReason, b.cancel_requested_at AS cancelRequestedAt,
                b.created_at AS createdAt, c.id AS customerId, b.customer_name AS customerName, c.phone AS customerPhone, b.customer_email AS customerEmail
           FROM bookings b JOIN customers c ON c.id = b.customer_id JOIN packages p ON p.id = b.package_id WHERE b.id = ?`,
        id,
      ),
    days: (bookingId: string) => daysWithTeams(db, bookingId),
    assignTeam: (dayId: string, teamId: string | null) => assignTeam(db, dayId, teamId),
    payments: (bookingId: string) =>
      all<{ hasScreenshot: number; status: string; createdAt: string } & Record<string, unknown>>(
        `SELECT p.id, p.method, p.kind, p.amount, p.utr, p.status, p.paid_on AS paidOn, p.note,
                p.screenshot_r2_key IS NOT NULL AS hasScreenshot, p.rejected_reason AS rejectedReason,
                p.verified_at AS verifiedAt, p.created_at AS createdAt, r.number AS receiptNumber
           FROM payments p LEFT JOIN receipts r ON r.payment_id = p.id WHERE p.booking_id = ? ORDER BY p.created_at, p.rowid`,
        bookingId,
      ),
    changes: (bookingId: string) =>
      all<{ before: string; after: string } & Record<string, unknown>>(
        `SELECT g.id, g.kind, g.before, g.after, g.reason, g.created_at AS createdAt, a.email AS adminEmail
           FROM booking_changes g LEFT JOIN admin_users a ON a.id = g.admin_id WHERE g.booking_id = ? ORDER BY g.created_at, g.rowid`,
        bookingId,
      ),
    refunds: (bookingId: string) =>
      all(
        'SELECT id, number, suggested_amount AS suggestedAmount, amount, method, utr, status, refunded_at AS refundedAt FROM refunds WHERE booking_id = ? ORDER BY created_at',
        bookingId,
      ),
    figures: async (bookingId: string) =>
      (await one<{ verifiedPaid: number; refunded: number; extraPhotos: number }>(
        `SELECT (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE booking_id = ?1 AND status = 'verified') AS verifiedPaid,
                (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE booking_id = ?1 AND status = 'refunded') AS refunded,
                (SELECT COALESCE(SUM(extra_charged), 0) FROM galleries WHERE booking_id = ?1) AS extraPhotos`,
        bookingId,
      ))!,
    paymentWithBooking: (paymentId: string) =>
      one<{
        id: string;
        bookingId: string;
        method: string;
        kind: string;
        amount: number;
        utr: string | null;
        status: string;
        bookingStatus: string;
        holdExpiresAt: string | null;
        code: string;
        customerName: string;
        packageName: string;
        estimateTotal: number;
        finalTotal: number | null;
        advanceDue: number;
        linesSnapshot: string | null;
      }>(
        `SELECT p.id, p.booking_id AS bookingId, p.method, p.kind, p.amount, p.utr, p.status, b.status AS bookingStatus,
                b.hold_expires_at AS holdExpiresAt, b.code, b.customer_name AS customerName, pk.name AS packageName,
                b.estimate_total AS estimateTotal, b.final_total AS finalTotal, b.advance_due AS advanceDue,
                b.lines_snapshot AS linesSnapshot
           FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN customers c ON c.id = b.customer_id
           JOIN packages pk ON pk.id = b.package_id WHERE p.id = ?`,
        paymentId,
      ),

    // ---------------------------------------------------------------- verifying money
    /**
     * Marks a payment verified, gives it the next receipt number, and (when the booking moves) confirms the booking and
     * its days: ONE batch. The counter update, the receipt row (UNIQUE number, UNIQUE payment) and the payment update
     * all happen or none do. Two owners verifying at once read the same counter: the second hits the UNIQUE number
     * and is told to try again, so numbers never repeat and never skip.
     */
    async verify(v: VerifyPlan): Promise<VerifyResult> {
      const iso = v.now.toISOString();
      const stmts: D1PreparedStatement[] = [];
      if ('existingId' in v.payment) {
        stmts.push(
          db
            .prepare(
              "UPDATE payments SET status = 'verified', verified_at = ?, verified_by = ? WHERE id = ? AND status = 'submitted'",
            )
            .bind(iso, v.adminId, v.payment.existingId),
        );
      } else {
        const p = v.payment;
        stmts.push(
          db
            .prepare(
              `INSERT INTO payments (id, booking_id, method, kind, amount, utr, status, paid_on, note, verified_at, verified_by)
               VALUES (?,?,?,?,?,?, 'verified', ?,?,?,?)`,
            )
            .bind(p.id, v.bookingId, p.method, p.kind, p.amount, p.utr, p.paidOn, p.note, iso, v.adminId),
        );
      }
      stmts.push(
        db
          .prepare('UPDATE settings SET receipt_fy = ?, next_receipt_no = ? WHERE id = 1')
          .bind(v.receipt.nextFy, v.receipt.nextNo),
        db
          .prepare(
            `INSERT INTO receipts (id, payment_id, number, type, taxable_amount, tax_amount, snapshot)
             SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM payments WHERE id = ? AND status = 'verified' AND verified_at = ?)`,
          )
          .bind(
            v.receipt.id,
            v.paymentId,
            v.receipt.number,
            v.receipt.type,
            v.receipt.taxableAmount,
            v.receipt.taxAmount,
            v.receipt.snapshot,
            v.paymentId,
            iso,
          ),
      );
      // Nothing may go on if this batch did not issue the receipt (the payment was already verified by someone else).
      stmts.push(
        db
          .prepare(
            'INSERT INTO capacity_guard (ok) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM receipts WHERE id = ?)',
          )
          .bind(v.receipt.id),
      );
      if (v.move)
        stmts.push(
          db
            .prepare('UPDATE bookings SET status = ?, updated_at = ? WHERE id = ? AND status = ?')
            .bind(v.move.to, iso, v.bookingId, v.move.from),
          ...(v.move.to === 'confirmed'
            ? [
                db
                  .prepare(
                    "UPDATE booking_days SET state = 'confirmed' WHERE booking_id = ? AND state = 'held'",
                  )
                  .bind(v.bookingId),
                fillOnlyFreeTeam(db, v.bookingId),
              ]
            : []),
        );
      try {
        await db.batch(stmts);
        return { ok: true };
      } catch (err) {
        const msg =
          String((err as Error)?.message ?? err) + String((err as { cause?: unknown })?.cause ?? '');
        if (/receipts\.number/i.test(msg)) return { ok: false, reason: 'number_taken' };
        if (/receipts\.payment_id|capacity_guard/i.test(msg)) return { ok: false, reason: 'already_done' };
        throw err;
      }
    },
    async receiptExists(paymentId: string) {
      return Boolean(await one('SELECT 1 AS x FROM receipts WHERE payment_id = ?', paymentId));
    },

    /** Rejects a waiting payment; the booking goes back to waiting for payment, or expires if its hold ran out. */
    async reject(r: {
      paymentId: string;
      bookingId: string;
      reason: string;
      adminId: string;
      moveTo: string | null;
      releaseDays: boolean;
      now: Date;
    }): Promise<boolean> {
      const iso = r.now.toISOString();
      const stmts = [
        db
          .prepare(
            "UPDATE payments SET status = 'rejected', rejected_reason = ?, verified_at = ?, verified_by = ? WHERE id = ? AND status = 'submitted'",
          )
          .bind(r.reason, iso, r.adminId, r.paymentId),
      ];
      if (r.moveTo)
        stmts.push(
          db
            .prepare(
              `UPDATE bookings SET status = ?, updated_at = ? WHERE id = ? AND status = 'payment_submitted'
                AND EXISTS (SELECT 1 FROM payments WHERE id = ? AND status = 'rejected')`,
            )
            .bind(r.moveTo, iso, r.bookingId, r.paymentId),
        );
      if (r.releaseDays)
        stmts.push(
          db
            .prepare(
              "UPDATE booking_days SET state = 'released' WHERE booking_id = ? AND EXISTS (SELECT 1 FROM bookings WHERE id = ? AND status = 'expired')",
            )
            .bind(r.bookingId, r.bookingId),
        );
      const res = await db.batch(stmts);
      return (res[0]!.meta.changes ?? 0) === 1;
    },

    // ---------------------------------------------------------------- price and advance changes
    async changePrice(c: {
      bookingId: string;
      finalTotal: number;
      advanceDue: number;
      adminId: string;
      kind: 'price' | 'advance';
      before: unknown;
      after: unknown;
      reason: string;
      advance?: { mode: string; value: number };
      /** A second log row written in the same batch (the advance that followed a price change). */
      alsoLog?: { id: string; kind: 'advance'; before: unknown; after: unknown; reason: string };
      id: string;
      now: Date;
    }) {
      const iso = c.now.toISOString();
      await db.batch([
        c.advance
          ? db
              .prepare(
                'UPDATE bookings SET final_total = ?, advance_due = ?, advance_mode = ?, advance_value = ?, updated_at = ? WHERE id = ?',
              )
              .bind(c.finalTotal, c.advanceDue, c.advance.mode, c.advance.value, iso, c.bookingId)
          : db
              .prepare('UPDATE bookings SET final_total = ?, advance_due = ?, updated_at = ? WHERE id = ?')
              .bind(c.finalTotal, c.advanceDue, iso, c.bookingId),
        db
          .prepare(
            'INSERT INTO booking_changes (id, booking_id, kind, admin_id, before, after, reason) VALUES (?,?,?,?,?,?,?)',
          )
          .bind(
            c.id,
            c.bookingId,
            c.kind,
            c.adminId,
            JSON.stringify(c.before),
            JSON.stringify(c.after),
            c.reason,
          ),
        ...(c.alsoLog
          ? [
              db
                .prepare(
                  'INSERT INTO booking_changes (id, booking_id, kind, admin_id, before, after, reason) VALUES (?,?,?,?,?,?,?)',
                )
                .bind(
                  c.alsoLog.id,
                  c.bookingId,
                  c.alsoLog.kind,
                  c.adminId,
                  JSON.stringify(c.alsoLog.before),
                  JSON.stringify(c.alsoLog.after),
                  c.alsoLog.reason,
                ),
            ]
          : []),
      ]);
    },

    // ---------------------------------------------------------------- cancellations and refunds
    cancellationQueue: () =>
      all<{
        id: string;
        code: string;
        customerName: string;
        customerPhone: string;
        cancelReason: string | null;
        cancelRequestedAt: string | null;
        statusBefore: string | null;
        firstDate: string | null;
      }>(
        `SELECT b.id, b.code, b.customer_name AS customerName, c.phone AS customerPhone, b.cancel_reason AS cancelReason, b.cancel_requested_at AS cancelRequestedAt,
                b.cancel_requested_at AS cancelRequestedAt, b.status_before_cancel_request AS statusBefore,
                (SELECT MIN(date) FROM booking_days WHERE booking_id = b.id AND state != 'released') AS firstDate
           FROM bookings b JOIN customers c ON c.id = b.customer_id
          WHERE b.status = 'cancellation_requested' ORDER BY b.cancel_requested_at, b.rowid`,
      ),
    async firstDay(bookingId: string) {
      return (
        (
          await one<{ d: string | null }>(
            "SELECT MIN(date) AS d FROM booking_days WHERE booking_id = ? AND state != 'released'",
            bookingId,
          )
        )?.d ?? null
      );
    },
    /** Refunds already asked for (pending) or paid: what can no longer be refunded again. */
    async refundCommitted(bookingId: string) {
      return (await one<{ n: number }>(
        "SELECT COALESCE(SUM(amount), 0) AS n FROM refunds WHERE booking_id = ? AND status IN ('pending','refunded')",
        bookingId,
      ))!.n;
    },
    async waitingPayments(bookingId: string) {
      return (await one<{ n: number }>(
        "SELECT COUNT(*) AS n FROM payments WHERE booking_id = ? AND status = 'submitted'",
        bookingId,
      ))!.n;
    },
    /**
     * Cancels a booking: status, released days and the pending refund record, in one batch. The days are free for other
     * customers at once. `from` is the status it was read in; if it changed, nothing is written.
     */
    async finalizeCancel(c: {
      bookingId: string;
      from: string;
      reason: string | null;
      refund: { id: string; suggested: number; amount: number } | null;
      now: Date;
    }): Promise<boolean> {
      const iso = c.now.toISOString();
      const stmts = [
        db
          .prepare(
            `UPDATE bookings SET status = 'cancelled', cancelled_at = ?1, updated_at = ?1, status_before_cancel_request = NULL,
                    cancel_reason = COALESCE(NULLIF(?2, ''), cancel_reason) WHERE id = ?3 AND status = ?4`,
          )
          .bind(iso, c.reason ?? '', c.bookingId, c.from),
        db
          .prepare(
            "UPDATE booking_days SET state = 'released' WHERE booking_id = ? AND EXISTS (SELECT 1 FROM bookings WHERE id = ? AND status = 'cancelled' AND cancelled_at = ?)",
          )
          .bind(c.bookingId, c.bookingId, iso),
        ...(c.refund
          ? [
              db
                .prepare(
                  `INSERT INTO refunds (id, booking_id, suggested_amount, amount, status)
                   SELECT ?, ?, ?, ?, 'pending' WHERE EXISTS (SELECT 1 FROM bookings WHERE id = ? AND status = 'cancelled' AND cancelled_at = ?)`,
                )
                .bind(c.refund.id, c.bookingId, c.refund.suggested, c.refund.amount, c.bookingId, iso),
            ]
          : []),
      ];
      const res = await db.batch(stmts);
      return (res[0]!.meta.changes ?? 0) === 1;
    },
    async declineCancellation(bookingId: string, restoreTo: string, now: Date) {
      const iso = now.toISOString();
      const res = await db
        .prepare(
          `UPDATE bookings SET status = ?, status_before_cancel_request = NULL, cancel_reason = NULL, cancel_requested_at = NULL, updated_at = ?
            WHERE id = ? AND status = 'cancellation_requested'`,
        )
        .bind(restoreTo, iso, bookingId)
        .run();
      return (res.meta.changes ?? 0) === 1;
    },
    refundList: (status?: string) =>
      all(
        `SELECT r.id, r.number, r.suggested_amount AS suggestedAmount, r.amount, r.method, r.utr, r.status, r.refunded_at AS refundedAt,
                r.created_at AS createdAt, b.id AS bookingId, b.code, b.customer_name AS customerName, c.phone AS customerPhone
           FROM refunds r JOIN bookings b ON b.id = r.booking_id JOIN customers c ON c.id = b.customer_id
          ${status ? 'WHERE r.status = ?' : ''} ORDER BY r.created_at DESC, r.rowid DESC LIMIT 200`,
        ...(status ? [status] : []),
      ),
    refund: (id: string) =>
      one<{ id: string; bookingId: string; status: string; amount: number }>(
        'SELECT id, booking_id AS bookingId, status, amount FROM refunds WHERE id = ?',
        id,
      ),
    /** Marks a refund paid and gives it the next refund-note number in the same batch (see verify for the numbering rule). */
    async markRefundPaid(p: {
      refundId: string;
      number: string;
      nextFy: string;
      nextNo: number;
      method: string;
      utr: string | null;
      note: string | null;
      paidOn: string;
      now: Date;
    }): Promise<VerifyResult> {
      try {
        await db.batch([
          db
            .prepare('UPDATE settings SET refund_fy = ?, next_refund_no = ? WHERE id = 1')
            .bind(p.nextFy, p.nextNo),
          db
            .prepare(
              "UPDATE refunds SET status = 'refunded', number = ?, method = ?, utr = ?, note = ?, refunded_at = ? WHERE id = ? AND status = 'pending'",
            )
            .bind(p.number, p.method, p.utr, p.note, p.paidOn, p.refundId),
          db
            .prepare(
              "INSERT INTO capacity_guard (ok) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM refunds WHERE id = ? AND status = 'refunded' AND number = ?)",
            )
            .bind(p.refundId, p.number),
        ]);
        return { ok: true };
      } catch (err) {
        const msg =
          String((err as Error)?.message ?? err) + String((err as { cause?: unknown })?.cause ?? '');
        if (/refunds\.number/i.test(msg)) return { ok: false, reason: 'number_taken' };
        if (/capacity_guard/i.test(msg)) return { ok: false, reason: 'already_done' };
        throw err;
      }
    },

    // ---------------------------------------------------------------- reschedule requests
    rescheduleRequests: (status: string) =>
      all<{ days: string } & Record<string, unknown>>(
        `SELECT q.id, q.proposed_days AS days, q.note, q.status, q.created_at AS createdAt, q.decided_at AS decidedAt,
                b.id AS bookingId, b.code, b.customer_name AS customerName, c.phone AS customerPhone,
                (SELECT MIN(date) FROM booking_days WHERE booking_id = b.id AND state != 'released') AS firstDate
           FROM reschedule_requests q JOIN bookings b ON b.id = q.booking_id JOIN customers c ON c.id = b.customer_id
          WHERE q.status = ? ORDER BY q.created_at DESC, q.rowid DESC LIMIT 200`,
        status,
      ),
    reschedulesOf: (bookingId: string) =>
      all<{ days: string } & Record<string, unknown>>(
        'SELECT id, proposed_days AS days, note, status, created_at AS createdAt, decided_at AS decidedAt FROM reschedule_requests WHERE booking_id = ? ORDER BY created_at DESC',
        bookingId,
      ),
    /** The booking it was about, or null when the request was already answered. */
    async declineReschedule(id: string, now: Date) {
      const row = await db
        .prepare(
          "UPDATE reschedule_requests SET status = 'declined', decided_at = ? WHERE id = ? AND status = 'open' RETURNING booking_id AS bookingId",
        )
        .bind(now.toISOString(), id)
        .first<{ bookingId: string }>();
      return row?.bookingId ?? null;
    },

    // ---------------------------------------------------------------- quote requests
    quoteRequests: (status?: string) =>
      all<{ dates: string } & Record<string, unknown>>(
        `SELECT id, name, phone, email, event_type AS eventType, dates, location, notes, status, booking_id AS bookingId,
                created_at AS createdAt, handled_at AS handledAt
           FROM quote_requests ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC, rowid DESC LIMIT 200`,
        ...(status ? [status] : []),
      ),
    quoteRequest: (id: string) =>
      one<{ id: string; status: string }>('SELECT id, status FROM quote_requests WHERE id = ?', id),
    async declineQuoteRequest(id: string, now: Date) {
      const r = await db
        .prepare(
          "UPDATE quote_requests SET status = 'declined', handled_at = ? WHERE id = ? AND status = 'new'",
        )
        .bind(now.toISOString(), id)
        .run();
      return (r.meta.changes ?? 0) === 1;
    },
  };
}
export type AdminRepository = ReturnType<typeof createAdminRepository>;
