/**
 * `confirmed` becomes `completed` the day after the last event day (India time), by the daily job, or when the owner
 * says so (DATA_MODEL.md). Payments are independent: a completed booking can still owe, and pay, its balance.
 */
import { todayIST } from '@studio/booking-core';

const SET = "UPDATE bookings SET status = 'completed', updated_at = ?1 WHERE status = 'confirmed'";
const LAST_DAY =
  "(SELECT MAX(date) FROM booking_days d WHERE d.booking_id = bookings.id AND d.state != 'released')";

/** Every confirmed booking whose last day is before today. Returns how many were marked. */
export async function completePast(db: D1Database, now: Date) {
  const res = await db.prepare(`${SET} AND ${LAST_DAY} < ?2`).bind(now.toISOString(), todayIST(now)).run();
  return res.meta.changes ?? 0;
}

/**
 * The owner's own button: from the last event day on (DECISIONS #31). 'early' before that day,
 * 'not_confirmed' for any other status.
 */
export async function completeOne(db: D1Database, bookingId: string, now: Date) {
  const res = await db
    .prepare(`${SET} AND id = ?2 AND ${LAST_DAY} <= ?3`)
    .bind(now.toISOString(), bookingId, todayIST(now))
    .run();
  if ((res.meta.changes ?? 0) === 1) return 'done';
  const row = await db
    .prepare('SELECT status FROM bookings WHERE id = ?')
    .bind(bookingId)
    .first<{ status: string }>();
  return row?.status === 'confirmed' ? 'early' : 'not_confirmed';
}
