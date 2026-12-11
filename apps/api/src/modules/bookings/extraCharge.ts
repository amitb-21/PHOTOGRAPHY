/**
 * The extra-photo charge of a gallery, as it touches the booking: what it needs to know, and the statements that move
 * the total. The statements go in the caller's batch, straight after the write that allows them.
 */
import { advanceAmount } from '@studio/booking-core';
import { nanoid } from 'nanoid';

export interface BookingMoney {
  bookingId: string;
  status: string;
  total: number;
  advanceDue: number;
  advanceMode: 'percent' | 'fixed';
  advanceValue: number;
  /** Verified payments less refunds. */
  paid: number;
}

export const bookingMoney = (db: D1Database, bookingId: string) =>
  db
    .prepare(
      `SELECT id AS bookingId, status, COALESCE(final_total, estimate_total) AS total, advance_due AS advanceDue,
              advance_mode AS advanceMode, advance_value AS advanceValue,
              (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE booking_id = ?1 AND status = 'verified')
              - (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE booking_id = ?1 AND status = 'refunded') AS paid
       FROM bookings WHERE id = ?1`,
    )
    .bind(bookingId)
    .first<BookingMoney>();

/** A booking that is off is not billed any more (the same bookings the owner cannot re-price). */
export const canCharge = (status: string) =>
  !['cancelled', 'expired', 'cancellation_requested'].includes(status);

/**
 * Sets the new total and logs it. Each statement runs only if the one before it changed a row (`changes()`), so the
 * charge can never be applied without the write that earned it, nor twice. The advance follows the total as it does
 * when the owner re-prices.
 */
export function chargeStatements(db: D1Database, m: BookingMoney, total: number, reason: string, now: Date) {
  const advanceDue = Math.min(
    total,
    Math.max(m.paid, advanceAmount({ mode: m.advanceMode, value: m.advanceValue }, total)),
  );
  return [
    db
      .prepare(
        'UPDATE bookings SET final_total = ?, advance_due = ?, updated_at = ? WHERE id = ? AND changes() = 1',
      )
      .bind(total, advanceDue, now.toISOString(), m.bookingId),
    db
      .prepare(
        `INSERT INTO booking_changes (id, booking_id, kind, admin_id, before, after, reason)
         SELECT ?, ?, 'price', NULL, ?, ?, ? WHERE changes() = 1`,
      )
      .bind(
        nanoid(),
        m.bookingId,
        JSON.stringify({ total: m.total, advanceDue: m.advanceDue }),
        JSON.stringify({ total, advanceDue }),
        reason,
      ),
  ];
}
