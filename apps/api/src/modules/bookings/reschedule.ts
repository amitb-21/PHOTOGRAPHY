/**
 * Moving a booking to other dates (SPEC 6b, DECISIONS #25). ONE batch: the old days go, each new day passes the
 * same capacity guard as a new booking, and if any is full or closed the whole batch rolls back, old days intact.
 * Money does not change here: price, payments and the frozen refund tiers stay on the booking.
 */
import { todayIST, formatDay } from '@studio/booking-core';
import { nanoid } from 'nanoid';
import type { Clock } from '../../lib/clock';
import { ApiError } from '../../lib/http';
import type { DomainEvents, EventBus } from '../events';
import { FULL } from './repository';
import { fillOnlyFreeTeam } from './teamDays';

const MOVABLE = ['pending_payment', 'payment_submitted', 'confirmed'];
const GUARD = 'INSERT INTO capacity_guard (ok) SELECT 0 WHERE';

interface DayRow {
  date: string;
  hours: number;
  tierId: string;
  eventLabels: string;
  teamId: string | null;
}

export function createReschedule(deps: { db: D1Database; clock: Clock; events: EventBus<DomainEvents> }) {
  const { db, clock, events } = deps;
  const daysOf = async (bookingId: string) =>
    (
      await db
        .prepare(
          `SELECT date, hours, tier_id AS tierId, event_labels AS eventLabels, team_id AS teamId
             FROM booking_days WHERE booking_id = ? AND state != 'released' ORDER BY date`,
        )
        .bind(bookingId)
        .all<DayRow>()
    ).results;

  return async function reschedule(
    bookingId: string,
    body: { days: { date: string }[]; reason: string; requestId?: string },
    adminId: string,
  ) {
    const now = clock.now();
    const iso = now.toISOString();
    const b = await db
      .prepare('SELECT status, hold_expires_at AS holdExpiresAt FROM bookings WHERE id = ?')
      .bind(bookingId)
      .first<{ status: string; holdExpiresAt: string | null }>();
    if (!b) throw new ApiError(404, 'COMMON_NOT_FOUND', 'Booking not found.');
    const holdOver = b.status === 'pending_payment' && !!b.holdExpiresAt && b.holdExpiresAt <= iso;
    if (!MOVABLE.includes(b.status) || holdOver)
      throw new ApiError(
        409,
        'BOOKINGS_WRONG_STATE',
        holdOver ? 'The hold has run out; make a new booking.' : 'This booking cannot be moved any more.',
      );

    const old = await daysOf(bookingId);
    const from = old.map((d) => d.date);
    const to = [...new Set(body.days.map((d) => d.date))].sort();
    if (to.length !== old.length)
      throw new ApiError(
        400,
        'COMMON_BAD_REQUEST',
        `Choose ${old.length} different ${old.length === 1 ? 'date' : 'dates'}: a move keeps the number of days.`,
      );
    if (to.join() === from.join())
      throw new ApiError(400, 'COMMON_BAD_REQUEST', 'Those are the dates the booking already has.');
    const today = todayIST(now);
    if (to.some((d) => !from.includes(d) && d < today))
      throw new ApiError(400, 'COMMON_BAD_REQUEST', 'A booking cannot be moved into the past.');
    if (body.requestId) {
      const open = await db
        .prepare(
          "SELECT 1 AS ok FROM reschedule_requests WHERE id = ? AND booking_id = ? AND status = 'open'",
        )
        .bind(body.requestId, bookingId)
        .first();
      if (!open) throw new ApiError(409, 'BOOKINGS_ALREADY_ANSWERED', 'This request was already answered.');
    }

    const state = b.status === 'confirmed' ? 'confirmed' : 'held';
    const stmts = [
      // nothing changed under our feet since it was read
      db
        .prepare(`${GUARD} NOT EXISTS (SELECT 1 FROM bookings WHERE id = ? AND status = ?)`)
        .bind(bookingId, b.status),
      db
        .prepare(
          `${GUARD} (SELECT group_concat(date) FROM
             (SELECT date FROM booking_days WHERE booking_id = ? AND state != 'released' ORDER BY date)) IS NOT ?`,
        )
        .bind(bookingId, from.join()),
      // our own days go first, so they never count against the new ones
      db.prepare('DELETE FROM booking_days WHERE booking_id = ?').bind(bookingId),
    ];
    to.forEach((date, i) => {
      // the i-th day keeps the i-th day's hours and labels; a date that stays keeps its team too
      const like = old[i]!;
      const kept = old.find((d) => d.date === date);
      stmts.push(
        db.prepare(`${GUARD} ${FULL}`).bind(like.tierId, date, iso),
        db
          .prepare(
            `INSERT INTO booking_days (id, booking_id, date, hours, tier_id, state, event_labels, team_id)
             VALUES (?,?,?,?,?,?,?,?)`,
          )
          .bind(
            nanoid(),
            bookingId,
            date,
            like.hours,
            like.tierId,
            state,
            like.eventLabels,
            kept?.teamId ?? null,
          ),
      );
    });
    stmts.push(
      fillOnlyFreeTeam(db, bookingId),
      db
        .prepare(
          `UPDATE reschedule_requests SET status = CASE WHEN id = ? THEN 'accepted' ELSE 'declined' END, decided_at = ?
            WHERE booking_id = ? AND status = 'open'`,
        )
        .bind(body.requestId ?? '', iso, bookingId),
      db
        .prepare(
          'INSERT INTO booking_changes (id, booking_id, kind, admin_id, before, after, reason) VALUES (?,?,?,?,?,?,?)',
        )
        .bind(
          nanoid(),
          bookingId,
          'dates',
          adminId,
          JSON.stringify({ dates: from }),
          JSON.stringify({ dates: to }),
          body.reason,
        ),
      db.prepare('UPDATE bookings SET updated_at = ? WHERE id = ?').bind(iso, bookingId),
    );

    try {
      await db.batch(stmts);
    } catch (err) {
      const msg = String((err as Error)?.message ?? err) + String((err as { cause?: unknown })?.cause ?? '');
      if (!/capacity_guard/i.test(msg)) throw err;
      for (const date of to.filter((d) => !from.includes(d))) {
        const full = await db.prepare(`SELECT 1 AS ok WHERE ${FULL}`).bind(old[0]!.tierId, date, iso).first();
        if (full)
          throw new ApiError(
            409,
            'BOOKINGS_SLOT_TAKEN',
            `${formatDay(date)} is full or closed. Nothing was changed.`,
          );
      }
      throw new ApiError(409, 'BOOKINGS_WRONG_STATE', 'The booking changed meanwhile. Look again and retry.');
    }
    await events.emit('booking.rescheduled', { bookingId, from });
    return { days: to };
  };
}
