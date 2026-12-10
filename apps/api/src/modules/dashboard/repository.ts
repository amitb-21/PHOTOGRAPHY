/** Read-only SQL for the dashboard. Nothing here writes. */
import { COUNTED_STATUSES } from '@studio/booking-core';

const COUNTED = COUNTED_STATUSES.map((s) => `'${s}'`).join(',');
/** The day the money arrived: the cash date the owner typed, otherwise the day it was checked, in India. */
const RECEIVED_ON = `COALESCE(p.paid_on, date(p.verified_at, '+330 minutes'))`;
const REFUNDED_ON = `CASE WHEN length(r.refunded_at) = 10 THEN r.refunded_at ELSE date(r.refunded_at, '+330 minutes') END`;

export interface MonthBooking {
  id: string;
  total: number;
  paid: number;
}

export function createDashboardRepository(db: D1Database) {
  const all = async <T>(sql: string, ...b: unknown[]) =>
    (
      await db
        .prepare(sql)
        .bind(...b)
        .all<T>()
    ).results;
  const one = async <T>(sql: string, ...b: unknown[]) => (await all<T>(sql, ...b))[0]!;
  // bookings whose first day falls in the range
  const inRange = `SELECT b.id FROM bookings b WHERE b.status IN (${COUNTED}) AND
    (SELECT MIN(date) FROM booking_days WHERE booking_id = b.id AND state != 'released') BETWEEN ?1 AND ?2`;

  return {
    bookingsStarting: (first: string, last: string) =>
      all<MonthBooking>(
        `SELECT b.id, COALESCE(b.final_total, b.estimate_total) AS total,
                (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE booking_id = b.id AND status = 'verified') AS paid
           FROM bookings b WHERE b.id IN (${inRange})`,
        first,
        last,
      ),
    teamsOfBookingsStarting: (first: string, last: string) =>
      all<{ bookingId: string; teamId: string | null }>(
        `SELECT booking_id AS bookingId, team_id AS teamId FROM booking_days
          WHERE state != 'released' AND booking_id IN (${inRange}) ORDER BY date`,
        first,
        last,
      ),
    /** Bookings with at least one day in the range, and how many such days there are. */
    eventsIn: (first: string, last: string) =>
      one<{ bookings: number; days: number }>(
        `SELECT COUNT(DISTINCT d.booking_id) AS bookings, COUNT(*) AS days FROM booking_days d
           JOIN bookings b ON b.id = d.booking_id
          WHERE b.status IN (${COUNTED}) AND d.state != 'released' AND d.date BETWEEN ? AND ?`,
        first,
        last,
      ),
    received: (first: string, last: string) =>
      one<{ n: number }>(
        `SELECT COALESCE(SUM(p.amount), 0) AS n FROM payments p WHERE p.status = 'verified' AND ${RECEIVED_ON} BETWEEN ? AND ?`,
        first,
        last,
      ),
    receivedByMonth: (first: string, last: string) =>
      all<{ month: string; n: number }>(
        `SELECT substr(${RECEIVED_ON}, 1, 7) AS month, SUM(p.amount) AS n FROM payments p
          WHERE p.status = 'verified' AND ${RECEIVED_ON} BETWEEN ? AND ? GROUP BY month`,
        first,
        last,
      ),
    refundedByMonth: (first: string, last: string) =>
      all<{ month: string; n: number }>(
        `SELECT substr(${REFUNDED_ON}, 1, 7) AS month, SUM(r.amount) AS n FROM refunds r
          WHERE r.status = 'refunded' AND ${REFUNDED_ON} BETWEEN ? AND ? GROUP BY month`,
        first,
        last,
      ),
    waiting: () =>
      one<{ count: number; amount: number }>(
        "SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount FROM payments WHERE status = 'submitted'",
      ),
    refundsOwed: () =>
      one<{ count: number; amount: number }>(
        "SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount FROM refunds WHERE status = 'pending'",
      ),
    requests: () =>
      one<{ cancellations: number; reschedules: number; quotes: number; enquiries: number }>(
        `SELECT (SELECT COUNT(*) FROM bookings WHERE status = 'cancellation_requested') AS cancellations,
                (SELECT COUNT(*) FROM reschedule_requests WHERE status = 'open') AS reschedules,
                (SELECT COUNT(*) FROM quote_requests WHERE status = 'new') AS quotes,
                (SELECT COUNT(*) FROM enquiries WHERE status = 'new') AS enquiries`,
      ),
    teams: () =>
      all<{ id: string; name: string; tierName: string }>(
        'SELECT t.id, t.name, x.name AS tierName FROM teams t JOIN tiers x ON x.id = t.tier_id ORDER BY x.name, t.name',
      ),
    /** Booked days in the range: confirmed ones, and holds that are still alive. */
    calendarDays: (first: string, last: string, nowIso: string) =>
      all<{
        date: string;
        bookingId: string;
        code: string;
        customerName: string;
        packageName: string;
        tierName: string;
        teamId: string | null;
        teamName: string | null;
        state: 'held' | 'confirmed';
      }>(
        `SELECT d.date, b.id AS bookingId, b.code, b.customer_name AS customerName, p.name AS packageName,
                x.name AS tierName, d.team_id AS teamId, t.name AS teamName, d.state
           FROM booking_days d JOIN bookings b ON b.id = d.booking_id JOIN packages p ON p.id = b.package_id
           JOIN tiers x ON x.id = d.tier_id LEFT JOIN teams t ON t.id = d.team_id
          WHERE d.date BETWEEN ?1 AND ?2 AND (d.state = 'confirmed'
                OR (d.state = 'held' AND (b.status = 'payment_submitted' OR b.hold_expires_at > ?3)))
          ORDER BY d.date, x.name, t.name, b.code`,
        first,
        last,
        nowIso,
      ),
    calendarBlocks: (first: string, last: string) =>
      all<{ date: string; tierName: string; maxBookings: number | null; reason: string }>(
        `SELECT k.date, x.name AS tierName, k.max_bookings AS maxBookings, k.reason
           FROM date_blocks k JOIN tiers x ON x.id = k.tier_id WHERE k.date BETWEEN ? AND ? ORDER BY k.date, x.name`,
        first,
        last,
      ),
    upcoming: (from: string, limit: number) =>
      all<{
        bookingId: string;
        code: string;
        customerName: string;
        packageName: string;
        date: string;
        teamName: string | null;
      }>(
        `SELECT b.id AS bookingId, b.code, b.customer_name AS customerName, p.name AS packageName, d.date,
                t.name AS teamName
           FROM booking_days d JOIN bookings b ON b.id = d.booking_id JOIN packages p ON p.id = b.package_id
           LEFT JOIN teams t ON t.id = d.team_id
          WHERE b.status IN (${COUNTED}) AND b.status != 'completed' AND d.state != 'released' AND d.date >= ?
          ORDER BY d.date, b.code LIMIT ?`,
        from,
        limit,
      ),
  };
}
export type DashboardRepository = ReturnType<typeof createDashboardRepository>;
