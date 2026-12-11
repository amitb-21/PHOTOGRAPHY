/** All SQL for bookings and quote requests. The capacity guard lives here: one D1 batch, all or nothing. */
export interface PlannedBooking {
  id: string;
  code: string;
  customer: { id: string; isNew: boolean; name: string; phone: string; email: string };
  packageId: string;
  packagePrice: number;
  priceVersion: number;
  total: number;
  advanceDue: number;
  advanceMode: 'percent' | 'fixed';
  advanceValue: number;
  method: string | null;
  holdExpiresAt: string;
  refundPolicySnapshot: string;
  source: 'public' | 'admin';
  quoteRequestId: string | null;
  linesSnapshot: string;
  ipHash: string | null;
  notes: string | null;
  tierId: string;
  hours: number;
  dates: string[];
  addons: {
    id: string | null;
    name: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
    travelZone: string | null;
  }[];
}

export interface BookingRecord {
  id: string;
  code: string;
  status: string;
  packageName: string;
  estimateTotal: number;
  finalTotal: number | null;
  advanceDue: number;
  paymentMethod: string | null;
  holdExpiresAt: string | null;
  refundPolicySnapshot: string | null;
  linesSnapshot: string | null;
  customerName: string;
  customerPhone: string;
  statusBeforeCancelRequest: string | null;
  cancelReason: string | null;
  cancelRequestedAt: string | null;
}
export interface PaymentRecord {
  id: string;
  method: string;
  kind: string;
  amount: number;
  status: string;
  hasScreenshot: number;
  rejectedReason: string | null;
  createdAt: string;
}

export type PlaceResult = { ok: true } | { ok: false; reason: 'slot_taken' | 'code_taken' };

/** One date is full when the days taken reach the teams, or the owner's limit for that date if lower. */
export const FULL = `(SELECT COUNT(*) FROM booking_days d JOIN bookings b ON b.id = d.booking_id
                WHERE d.tier_id = ?1 AND d.date = ?2
                  AND (d.state = 'confirmed' OR (d.state = 'held' AND (b.status = 'payment_submitted' OR b.hold_expires_at > ?3))))
              >= MIN((SELECT COUNT(*) FROM teams WHERE tier_id = ?1 AND active = 1),
                     COALESCE((SELECT COALESCE(max_bookings, 0) FROM date_blocks WHERE tier_id = ?1 AND date = ?2), 1000000))`;

export function createBookingsRepository(db: D1Database) {
  return {
    /**
     * Writes the booking and holds its days in ONE batch. Before each day is written, a guard row is inserted that
     * violates a CHECK when the date is already full, which rolls the whole batch back (CLAUDE.md rule 5). Two
     * customers asking for the last team at the same moment: one batch runs first, the other hits the guard.
     */
    async place(p: PlannedBooking, now: Date): Promise<PlaceResult> {
      const nowIso = now.toISOString();
      const stmts: D1PreparedStatement[] = [];
      // one customer row per phone, holding the latest name and email; in this batch, so a full date changes nothing
      stmts.push(
        p.customer.isNew
          ? db
              .prepare('INSERT INTO customers (id, name, phone, email) VALUES (?,?,?,?)')
              .bind(p.customer.id, p.customer.name, p.customer.phone, p.customer.email)
          : db
              .prepare('UPDATE customers SET name = ?, email = ? WHERE id = ?')
              .bind(p.customer.name, p.customer.email, p.customer.id),
      );
      stmts.push(
        db
          .prepare(
            `INSERT INTO bookings (id, code, customer_id, package_id, package_price, price_version, status, estimate_total,
               advance_due, payment_method, hold_expires_at, refund_policy_snapshot, source, quote_request_id, advance_mode,
               advance_value, lines_snapshot, ip_hash, notes, customer_name, customer_email)
             VALUES (?,?,?,?,?,?, 'pending_payment', ?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .bind(
            p.id,
            p.code,
            p.customer.id,
            p.packageId,
            p.packagePrice,
            p.priceVersion,
            p.total,
            p.advanceDue,
            p.method,
            p.holdExpiresAt,
            p.refundPolicySnapshot,
            p.source,
            p.quoteRequestId,
            p.advanceMode,
            p.advanceValue,
            p.linesSnapshot,
            p.ipHash,
            p.notes,
            p.customer.name,
            p.customer.email,
          ),
      );
      for (const date of p.dates) {
        stmts.push(
          db.prepare(`INSERT INTO capacity_guard (ok) SELECT 0 WHERE ${FULL}`).bind(p.tierId, date, nowIso),
          db
            .prepare(
              `INSERT INTO booking_days (id, booking_id, date, hours, tier_id, state) VALUES (?,?,?,?,?, 'held')`,
            )
            .bind(`${p.id}:${date}`.slice(0, 64), p.id, date, p.hours, p.tierId),
        );
      }
      for (const [i, a] of p.addons.entries())
        stmts.push(
          db
            .prepare(
              `INSERT INTO booking_addons (id, booking_id, addon_id, name, qty, unit_price, line_total, travel_zone)
               VALUES (?,?,?,?,?,?,?,?)`,
            )
            .bind(`${p.id}:${i}`, p.id, a.id, a.name, a.qty, a.unitPrice, a.lineTotal, a.travelZone),
        );
      if (p.quoteRequestId)
        stmts.push(
          db
            .prepare(
              "UPDATE quote_requests SET status = 'booked', booking_id = ?, handled_at = ? WHERE id = ?",
            )
            .bind(p.id, nowIso, p.quoteRequestId),
        );
      try {
        await db.batch(stmts);
        return { ok: true };
      } catch (err) {
        const msg =
          String((err as Error)?.message ?? err) + String((err as { cause?: unknown })?.cause ?? '');
        if (/capacity_guard/i.test(msg)) return { ok: false, reason: 'slot_taken' };
        if (/bookings\.code/i.test(msg)) return { ok: false, reason: 'code_taken' };
        throw err;
      }
    },

    async byCode(code: string): Promise<BookingRecord | null> {
      return db
        .prepare(
          `SELECT b.id, b.code, b.status, p.name AS packageName, b.estimate_total AS estimateTotal, b.final_total AS finalTotal,
                  b.advance_due AS advanceDue, b.payment_method AS paymentMethod, b.hold_expires_at AS holdExpiresAt,
                  b.refund_policy_snapshot AS refundPolicySnapshot, b.lines_snapshot AS linesSnapshot,
                  b.customer_name AS customerName, c.phone AS customerPhone,
                  b.status_before_cancel_request AS statusBeforeCancelRequest, b.cancel_reason AS cancelReason,
                  b.cancel_requested_at AS cancelRequestedAt
             FROM bookings b JOIN customers c ON c.id = b.customer_id JOIN packages p ON p.id = b.package_id
            WHERE b.code = ?`,
        )
        .bind(code)
        .first<BookingRecord>();
    },
    async daysOf(bookingId: string) {
      return (
        await db
          .prepare('SELECT date, hours FROM booking_days WHERE booking_id = ? AND state != ? ORDER BY date')
          .bind(bookingId, 'released')
          .all<{ date: string; hours: number }>()
      ).results;
    },
    async paymentsOf(bookingId: string) {
      return (
        await db
          .prepare(
            `SELECT id, method, kind, amount, status, screenshot_r2_key IS NOT NULL AS hasScreenshot,
                    rejected_reason AS rejectedReason, created_at AS createdAt
               FROM payments WHERE booking_id = ? ORDER BY created_at, rowid`,
          )
          .bind(bookingId)
          .all<PaymentRecord>()
      ).results;
    },
    /** Verified payments and refunds paid out, in paise: the two figures payment status is derived from. */
    async figures(bookingId: string) {
      const r = await db
        .prepare(
          `SELECT (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE booking_id = ?1 AND status = 'verified') AS verifiedPaid,
                  (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE booking_id = ?1 AND status = 'refunded') AS refunded,
                  (SELECT COALESCE(SUM(extra_charged), 0) FROM galleries WHERE booking_id = ?1) AS extraPhotos`,
        )
        .bind(bookingId)
        .first<{ verifiedPaid: number; refunded: number; extraPhotos: number }>();
      return r!;
    },
    utrInUse: async (utr: string) =>
      Boolean(
        await db
          .prepare("SELECT 1 AS x FROM payments WHERE utr = ? AND status IN ('submitted','verified') LIMIT 1")
          .bind(utr)
          .first(),
      ),
    /**
     * Records "I paid" and, for a first payment, moves the booking to payment_submitted, in one batch. Both writes
     * check the booking is still in the status it was read in and that no other payment is waiting, so a double
     * click or a cron run in between cannot produce two submissions or a payment on an expired booking.
     */
    async submitPayment(p: {
      id: string;
      bookingId: string;
      status: string;
      method: string;
      kind: string;
      amount: number;
      utr: string | null;
      moveTo: string | null;
      now: Date;
    }): Promise<boolean> {
      const iso = p.now.toISOString();
      const stmts = [
        db
          .prepare(
            `INSERT INTO payments (id, booking_id, method, kind, amount, utr, status)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'submitted'
              WHERE EXISTS (SELECT 1 FROM bookings WHERE id = ?2 AND status = ?7)
                AND NOT EXISTS (SELECT 1 FROM payments WHERE booking_id = ?2 AND status = 'submitted')`,
          )
          .bind(p.id, p.bookingId, p.method, p.kind, p.amount, p.utr, p.status),
      ];
      if (p.moveTo)
        stmts.push(
          db
            .prepare(
              `UPDATE bookings SET status = ?1, updated_at = ?2
                WHERE id = ?3 AND status = ?4 AND EXISTS (SELECT 1 FROM payments WHERE id = ?5)`,
            )
            .bind(p.moveTo, iso, p.bookingId, p.status, p.id),
        );
      const res = await db.batch(stmts);
      return (res[0]!.meta.changes ?? 0) === 1;
    },
    paymentOf: (bookingId: string, paymentId: string) =>
      db
        .prepare('SELECT id, status, screenshot_r2_key AS key FROM payments WHERE id = ? AND booking_id = ?')
        .bind(paymentId, bookingId)
        .first<{ id: string; status: string; key: string | null }>(),
    /** Takes the one screenshot slot of a payment that is still waiting; false if it is taken or the payment was checked. */
    async claimScreenshot(paymentId: string, key: string) {
      const res = await db
        .prepare(
          "UPDATE payments SET screenshot_r2_key = ? WHERE id = ? AND status = 'submitted' AND screenshot_r2_key IS NULL",
        )
        .bind(key, paymentId)
        .run();
      return (res.meta.changes ?? 0) === 1;
    },
    async releaseScreenshot(paymentId: string) {
      await db.prepare('UPDATE payments SET screenshot_r2_key = NULL WHERE id = ?').bind(paymentId).run();
    },
    async screenshotKey(paymentId: string) {
      return (
        (
          await db
            .prepare('SELECT screenshot_r2_key AS key FROM payments WHERE id = ?')
            .bind(paymentId)
            .first<{ key: string | null }>()
        )?.key ?? null
      );
    },

    /** Unpaid booking cancelled by the customer: cancelled and its days released together. */
    async cancelUnpaid(bookingId: string, reason: string, now: Date): Promise<boolean> {
      const iso = now.toISOString();
      const [res] = await db.batch([
        db
          .prepare(
            "UPDATE bookings SET status = 'cancelled', cancel_reason = ?, cancelled_at = ?, updated_at = ? WHERE id = ? AND status = 'pending_payment'",
          )
          .bind(reason, iso, iso, bookingId),
        db
          .prepare(
            "UPDATE booking_days SET state = 'released' WHERE booking_id = ? AND EXISTS (SELECT 1 FROM bookings WHERE id = ? AND status = 'cancelled')",
          )
          .bind(bookingId, bookingId),
      ]);
      return (res!.meta.changes ?? 0) === 1;
    },
    async requestCancellation(bookingId: string, from: string, reason: string, now: Date): Promise<boolean> {
      const iso = now.toISOString();
      const res = await db
        .prepare(
          "UPDATE bookings SET status = 'cancellation_requested', status_before_cancel_request = ?, cancel_reason = ?, cancel_requested_at = ?, updated_at = ? WHERE id = ? AND status = ?",
        )
        .bind(from, reason, iso, iso, bookingId, from)
        .run();
      return (res.meta.changes ?? 0) === 1;
    },
    async firstDay(bookingId: string) {
      return (
        (
          await db
            .prepare("SELECT MIN(date) AS d FROM booking_days WHERE booking_id = ? AND state != 'released'")
            .bind(bookingId)
            .first<{ d: string | null }>()
        )?.d ?? null
      );
    },
    refundsOf: async (bookingId: string) =>
      (
        await db
          .prepare(
            'SELECT id, number, amount, status, method, refunded_at AS refundedAt FROM refunds WHERE booking_id = ? ORDER BY created_at, rowid',
          )
          .bind(bookingId)
          .all<{
            id: string;
            number: string | null;
            amount: number;
            status: string;
            method: string | null;
            refundedAt: string | null;
          }>()
      ).results,
    openReschedule: (bookingId: string) =>
      db
        .prepare(
          "SELECT id, proposed_days AS days, created_at AS createdAt FROM reschedule_requests WHERE booking_id = ? AND status = 'open'",
        )
        .bind(bookingId)
        .first<{ id: string; days: string; createdAt: string }>(),
    /** One open request per booking: the conditional insert makes two at once safe. */
    async insertReschedule(id: string, bookingId: string, days: unknown, note: string): Promise<boolean> {
      const res = await db
        .prepare(
          `INSERT INTO reschedule_requests (id, booking_id, proposed_days, note, status)
           SELECT ?1, ?2, ?3, ?4, 'open' WHERE NOT EXISTS (SELECT 1 FROM reschedule_requests WHERE booking_id = ?2 AND status = 'open')`,
        )
        .bind(id, bookingId, JSON.stringify(days), note)
        .run();
      return (res.meta.changes ?? 0) === 1;
    },

    /** The dates (of those asked) that cannot take another booking right now. */
    async fullDates(tierId: string, dates: string[], now: Date): Promise<string[]> {
      const out: string[] = [];
      for (const date of dates) {
        const r = await db
          .prepare(`SELECT (${FULL}) AS full`)
          .bind(tierId, date, now.toISOString())
          .first<{ full: number }>();
        if (r?.full) out.push(date);
      }
      return out;
    },

    customerByPhone: (phone: string) =>
      db
        .prepare('SELECT id FROM customers WHERE phone = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
        .bind(phone)
        .first<{ id: string }>(),

    /** Bookings still waiting for their first payment whose hold has not run out, for one phone or one address hash. */
    async unpaidCount(by: { phone?: string; ipHash?: string | null }, now: Date): Promise<number> {
      const r = by.phone
        ? await db
            .prepare(
              `SELECT COUNT(*) AS n FROM bookings b JOIN customers c ON c.id = b.customer_id
                WHERE c.phone = ? AND b.status = 'pending_payment' AND b.hold_expires_at > ?`,
            )
            .bind(by.phone, now.toISOString())
            .first<{ n: number }>()
        : await db
            .prepare(
              `SELECT COUNT(*) AS n FROM bookings WHERE ip_hash = ? AND status = 'pending_payment' AND hold_expires_at > ?`,
            )
            .bind(by.ipHash ?? '', now.toISOString())
            .first<{ n: number }>();
      return r?.n ?? 0;
    },

    /**
     * Holds that ran out: the booking becomes `expired` and its days are released, together. Only bookings still
     * waiting for their first payment expire (the state machine's `hold_expired`).
     */
    async expireHolds(now: Date): Promise<number> {
      const iso = now.toISOString();
      const due = `status = 'pending_payment' AND hold_expires_at IS NOT NULL AND hold_expires_at <= ?1`;
      const [, res] = await db.batch([
        db
          .prepare(
            `UPDATE booking_days SET state = 'released' WHERE booking_id IN (SELECT id FROM bookings WHERE ${due})`,
          )
          .bind(iso),
        db.prepare(`UPDATE bookings SET status = 'expired', updated_at = ?1 WHERE ${due}`).bind(iso),
      ]);
      return res!.meta.changes ?? 0;
    },

    async insertQuoteRequest(q: {
      id: string;
      name: string;
      phone: string;
      email: string;
      eventType: string;
      dates: string[];
      location: string;
      notes: string;
      ipHash: string | null;
    }) {
      await db
        .prepare(
          `INSERT INTO quote_requests (id, name, phone, email, event_type, dates, location, notes, ip_hash)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          q.id,
          q.name,
          q.phone,
          q.email,
          q.eventType,
          JSON.stringify(q.dates),
          q.location,
          q.notes,
          q.ipHash,
        )
        .run();
    },
  };
}
export type BookingsRepository = ReturnType<typeof createBookingsRepository>;
