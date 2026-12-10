/** Read-only SQL for the emails: what to say and to whom. Nothing here writes. */
export interface BookingRow {
  id: string;
  code: string;
  status: string;
  source: string;
  customerName: string;
  customerEmail: string;
  packageName: string;
  total: number;
  advanceDue: number;
  holdExpiresAt: string | null;
  paymentMethod: string | null;
  cancelReason: string | null;
}

export function createNotificationsRepository(db: D1Database) {
  const one = <T>(sql: string, ...b: unknown[]) =>
    db
      .prepare(sql)
      .bind(...b)
      .first<T>();
  const all = async <T>(sql: string, ...b: unknown[]) =>
    (
      await db
        .prepare(sql)
        .bind(...b)
        .all<T>()
    ).results;
  return {
    booking: (id: string) =>
      one<BookingRow>(
        `SELECT b.id, b.code, b.status, b.source, b.customer_name AS customerName, b.customer_email AS customerEmail, p.name AS packageName,
                COALESCE(b.final_total, b.estimate_total) AS total, b.advance_due AS advanceDue,
                b.hold_expires_at AS holdExpiresAt, b.payment_method AS paymentMethod,
                b.cancel_reason AS cancelReason
           FROM bookings b JOIN customers c ON c.id = b.customer_id JOIN packages p ON p.id = b.package_id WHERE b.id = ?`,
        id,
      ),
    async days(bookingId: string) {
      return (
        await all<{ date: string }>(
          'SELECT date FROM booking_days WHERE booking_id = ? ORDER BY date',
          bookingId,
        )
      ).map((r) => r.date);
    },
    payment: (id: string) =>
      one<{ amount: number; kind: string; status: string; receiptNumber: string | null }>(
        `SELECT p.amount, p.kind, p.status, r.number AS receiptNumber FROM payments p
           LEFT JOIN receipts r ON r.payment_id = p.id WHERE p.id = ?`,
        id,
      ),
    /** The receipt for the payment that confirmed the booking (the first verified one). */
    async firstReceipt(bookingId: string) {
      return (
        (
          await one<{ n: string }>(
            `SELECT r.number AS n FROM receipts r JOIN payments p ON p.id = r.payment_id
              WHERE p.booking_id = ? ORDER BY r.rowid LIMIT 1`,
            bookingId,
          )
        )?.n ?? null
      );
    },
    refund: (id: string) =>
      one<{ amount: number; number: string | null; utr: string | null }>(
        'SELECT amount, number, utr FROM refunds WHERE id = ?',
        id,
      ),
    async pendingRefund(bookingId: string) {
      return (
        (
          await one<{ n: number }>(
            "SELECT COALESCE(SUM(amount),0) AS n FROM refunds WHERE booking_id = ? AND status = 'pending'",
            bookingId,
          )
        )?.n ?? 0
      );
    },
    quoteRequest: (id: string) =>
      one<{ name: string; eventType: string; location: string }>(
        'SELECT name, event_type AS eventType, location FROM quote_requests WHERE id = ?',
        id,
      ),
    enquiry: (id: string) =>
      one<{ name: string; eventType: string; date: string; venue: string }>(
        'SELECT name, event_type AS eventType, date, venue FROM enquiries WHERE id = ?',
        id,
      ),
    rescheduleRequest: (id: string) =>
      one<{ days: string; note: string }>(
        'SELECT proposed_days AS days, note FROM reschedule_requests WHERE id = ?',
        id,
      ),
    /** Who the studio is and where the owner's mail goes: the studio's email, else the admin sign-in addresses. */
    async studio() {
      const s = await one<{ name: string; email: string }>(
        'SELECT studio_name AS name, email FROM settings WHERE id = 1',
      );
      const admins = s?.email
        ? []
        : (await all<{ email: string }>('SELECT email FROM admin_users')).map((a) => a.email);
      return { name: s?.name ?? 'The studio', ownerEmails: s?.email ? [s.email] : admins };
    },
    stalePayments: (beforeIso: string) =>
      all<{ code: string; customerName: string; amount: number; createdAt: string }>(
        `SELECT b.code, b.customer_name AS customerName, p.amount, p.created_at AS createdAt
           FROM payments p JOIN bookings b ON b.id = p.booking_id JOIN customers c ON c.id = b.customer_id
          WHERE p.status = 'submitted' AND p.created_at < ? ORDER BY p.created_at`,
        beforeIso,
      ),
  };
}
export type NotificationsRepository = ReturnType<typeof createNotificationsRepository>;
