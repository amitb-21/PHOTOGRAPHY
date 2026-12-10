/** The payments ledger (SPEC 7): every payment with the day it belongs to. The CSV is made in the browser. */

/** Verified money belongs to the day it arrived (the cash date, else the day it was checked); the rest to the day it was sent. India time. */
const ON = `CASE WHEN p.status = 'verified' THEN COALESCE(p.paid_on, date(p.verified_at, '+330 minutes'))
            ELSE date(p.created_at, '+330 minutes') END`;

export interface LedgerFilter {
  status?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

export interface LedgerRow {
  id: string;
  on: string;
  method: string;
  kind: string;
  amount: number;
  utr: string | null;
  status: string;
  receiptNumber: string | null;
  bookingId: string;
  code: string;
  customerName: string;
}

export async function ledger(db: D1Database, f: LedgerFilter) {
  const where: string[] = [];
  const args: string[] = [];
  if (f.status) {
    where.push('p.status = ?');
    args.push(f.status);
  }
  if (f.from) {
    where.push(`${ON} >= ?`);
    args.push(f.from);
  }
  if (f.to) {
    where.push(`${ON} <= ?`);
    args.push(f.to);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [items, sum] = await Promise.all([
    db
      .prepare(
        `SELECT p.id, ${ON} AS "on", p.method, p.kind, p.amount, p.utr, p.status, r.number AS receiptNumber,
                b.id AS bookingId, b.code, b.customer_name AS customerName
           FROM payments p JOIN bookings b ON b.id = p.booking_id LEFT JOIN receipts r ON r.payment_id = p.id
           ${w} ORDER BY "on" DESC, p.rowid DESC LIMIT ? OFFSET ?`,
      )
      .bind(...args, f.limit, f.offset)
      .all<LedgerRow>(),
    db
      .prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(p.amount), 0) AS amount FROM payments p ${w}`)
      .bind(...args)
      .first<{ total: number; amount: number }>(),
  ]);
  return { items: items.results, total: sum!.total, amount: sum!.amount };
}
