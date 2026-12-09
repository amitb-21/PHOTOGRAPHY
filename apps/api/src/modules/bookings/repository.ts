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

export type PlaceResult = { ok: true } | { ok: false; reason: 'slot_taken' | 'code_taken' };

/** One date is full when the days taken reach the teams, or the owner's limit for that date if lower. */
const FULL = `(SELECT COUNT(*) FROM booking_days d JOIN bookings b ON b.id = d.booking_id
                WHERE d.tier_id = ?1 AND d.date = ?2
                  AND (d.state = 'confirmed' OR (d.state = 'held' AND b.hold_expires_at > ?3)))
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
      if (p.customer.isNew)
        stmts.push(
          db
            .prepare('INSERT INTO customers (id, name, phone, email) VALUES (?,?,?,?)')
            .bind(p.customer.id, p.customer.name, p.customer.phone, p.customer.email),
        );
      stmts.push(
        db
          .prepare(
            `INSERT INTO bookings (id, code, customer_id, package_id, package_price, price_version, status, estimate_total,
               advance_due, payment_method, hold_expires_at, refund_policy_snapshot, source, quote_request_id, advance_mode,
               advance_value, lines_snapshot, ip_hash, notes)
             VALUES (?,?,?,?,?,?, 'pending_payment', ?,?,?,?,?,?,?,?,?,?,?,?)`,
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

    customerByContact: (phone: string, email: string) =>
      db
        .prepare('SELECT id FROM customers WHERE phone = ? AND email = ? LIMIT 1')
        .bind(phone, email)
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
