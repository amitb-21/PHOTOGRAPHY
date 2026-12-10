/**
 * What the browser needs to draw receipt and refund-note PDFs (nothing is drawn on the server: 10 ms CPU).
 * A receipt is the snapshot stored when it was issued, so it never changes afterwards.
 */
export interface Studio {
  name: string;
  address: string;
  phone: string;
  email: string;
}

export async function documentsFor(db: D1Database, bookingId: string, studio: () => Promise<Studio>) {
  const [receipts, refunds] = await Promise.all([
    db
      .prepare(
        `SELECT p.id AS paymentId, r.snapshot FROM receipts r JOIN payments p ON p.id = r.payment_id
          WHERE p.booking_id = ? ORDER BY r.rowid`,
      )
      .bind(bookingId)
      .all<{ paymentId: string; snapshot: string }>(),
    db
      .prepare(
        `SELECT f.id AS refundId, f.number, f.amount, f.method, f.utr, f.refunded_at AS paidOn, b.code,
                b.customer_name AS customerName, p.name AS packageName
           FROM refunds f JOIN bookings b ON b.id = f.booking_id JOIN customers c ON c.id = b.customer_id
           JOIN packages p ON p.id = b.package_id
          WHERE f.booking_id = ? AND f.status = 'refunded' ORDER BY f.rowid`,
      )
      .bind(bookingId)
      .all<{
        refundId: string;
        number: string;
        amount: number;
        method: string;
        utr: string | null;
        paidOn: string;
        code: string;
        customerName: string;
        packageName: string;
      }>(),
  ]);
  const studioNow = refunds.results.length ? await studio() : null;
  return {
    receipts: receipts.results.map((r) => ({ paymentId: r.paymentId, ...JSON.parse(r.snapshot) })),
    refundNotes: refunds.results.map((r) => ({ ...r, studio: studioNow! })),
  };
}
