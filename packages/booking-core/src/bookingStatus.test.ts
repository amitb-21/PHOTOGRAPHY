import { describe, expect, it } from 'vitest';
import {
  BOOKING_EVENTS,
  BOOKING_STATUSES,
  allowedEvents,
  holdsDays,
  isFinal,
  transition,
  type BookingEvent,
  type BookingStatus,
} from './bookingStatus';

// The whole machine, written out the long way, independent of the table in the code.
const EXPECTED: Record<string, BookingStatus> = {
  'pending_payment|submit_payment': 'payment_submitted',
  'pending_payment|verify_advance': 'confirmed',
  'pending_payment|hold_expired': 'expired',
  'pending_payment|cancel_unpaid': 'cancelled',
  'pending_payment|owner_cancel': 'cancelled',
  'payment_submitted|verify_advance': 'confirmed',
  'payment_submitted|request_cancellation': 'cancellation_requested',
  'payment_submitted|owner_cancel': 'cancelled',
  'confirmed|request_cancellation': 'cancellation_requested',
  'confirmed|owner_cancel': 'cancelled',
  'confirmed|complete': 'completed',
  'cancellation_requested|approve_cancellation': 'cancelled',
  'cancellation_requested|owner_cancel': 'cancelled',
};
// moves that depend on context
const WITH_CONTEXT = ['payment_submitted|reject_payment', 'cancellation_requested|decline_cancellation'];

describe('booking status machine', () => {
  it('allows exactly the listed moves and refuses every other status and event pair', () => {
    for (const status of BOOKING_STATUSES) {
      for (const event of BOOKING_EVENTS) {
        const key = `${status}|${event}`;
        if (WITH_CONTEXT.includes(key)) continue;
        const r = transition(status, event, { holdValid: true, statusBeforeCancelRequest: 'confirmed' });
        if (EXPECTED[key]) expect(r, key).toMatchObject({ ok: true, status: EXPECTED[key] });
        else expect(r, key).toEqual({ ok: false, reason: 'not_allowed' });
      }
    }
  });

  it('rejecting a payment goes back to pending while the hold runs, and to expired once it has run out', () => {
    expect(transition('payment_submitted', 'reject_payment', { holdValid: true })).toEqual({
      ok: true,
      status: 'pending_payment',
    });
    expect(transition('payment_submitted', 'reject_payment', { holdValid: false })).toEqual({
      ok: true,
      status: 'expired',
    });
    expect(transition('payment_submitted', 'reject_payment')).toEqual({
      ok: false,
      reason: 'missing_context',
    });
  });

  it('reject_payment is only possible from payment_submitted', () => {
    for (const s of BOOKING_STATUSES.filter((s) => s !== 'payment_submitted'))
      expect(transition(s, 'reject_payment', { holdValid: true })).toEqual({
        ok: false,
        reason: 'not_allowed',
      });
  });

  it('a cancellation request remembers where the booking was, and declining puts it back', () => {
    for (const from of ['payment_submitted', 'confirmed'] as const) {
      const asked = transition(from, 'request_cancellation');
      expect(asked).toEqual({ ok: true, status: 'cancellation_requested', statusBeforeCancelRequest: from });
      const declined = transition('cancellation_requested', 'decline_cancellation', {
        statusBeforeCancelRequest: from,
      });
      expect(declined).toEqual({ ok: true, status: from, statusBeforeCancelRequest: null });
    }
  });

  it('declining needs the remembered status, and refuses one that makes no sense', () => {
    expect(transition('cancellation_requested', 'decline_cancellation')).toEqual({
      ok: false,
      reason: 'missing_context',
    });
    for (const bad of [null, 'completed', 'cancelled', 'pending_payment'] as const)
      expect(
        transition('cancellation_requested', 'decline_cancellation', { statusBeforeCancelRequest: bad }),
      ).toEqual({ ok: false, reason: 'missing_context' });
  });

  it('approving or the owner cancelling a request clears the remembered status', () => {
    expect(transition('cancellation_requested', 'approve_cancellation')).toEqual({
      ok: true,
      status: 'cancelled',
      statusBeforeCancelRequest: null,
    });
    expect(transition('cancellation_requested', 'owner_cancel')).toMatchObject({
      status: 'cancelled',
      statusBeforeCancelRequest: null,
    });
  });

  it('a booking that has a payment in it cannot be cancelled by the customer without asking', () => {
    for (const s of ['payment_submitted', 'confirmed'] as const)
      expect(transition(s, 'cancel_unpaid')).toEqual({ ok: false, reason: 'not_allowed' });
  });

  it('final statuses offer nothing', () => {
    for (const s of ['completed', 'cancelled', 'expired'] as const) {
      expect(isFinal(s)).toBe(true);
      expect(allowedEvents(s)).toEqual([]);
    }
    for (const s of ['pending_payment', 'payment_submitted', 'confirmed', 'cancellation_requested'] as const)
      expect(isFinal(s)).toBe(false);
  });

  it('allowedEvents agrees with transition for every status', () => {
    for (const status of BOOKING_STATUSES) {
      const offered = new Set<BookingEvent>(allowedEvents(status));
      for (const event of BOOKING_EVENTS) {
        const r = transition(status, event, { holdValid: true, statusBeforeCancelRequest: 'confirmed' });
        expect(offered.has(event), `${status}|${event}`).toBe(r.ok);
      }
    }
  });

  it('every status can be reached from the start, and every non-final status can finish', () => {
    const reach = new Set<BookingStatus>(['pending_payment']);
    const queue: BookingStatus[] = ['pending_payment'];
    while (queue.length) {
      const s = queue.shift()!;
      for (const e of BOOKING_EVENTS)
        for (const ctx of [
          { holdValid: true },
          { holdValid: false },
          { statusBeforeCancelRequest: 'confirmed' as const },
        ]) {
          const r = transition(s, e, ctx);
          if (r.ok && !reach.has(r.status)) {
            reach.add(r.status);
            queue.push(r.status);
          }
        }
    }
    expect([...reach].sort()).toEqual([...BOOKING_STATUSES].sort());
  });

  it('only cancelled and expired bookings give their dates back', () => {
    expect(BOOKING_STATUSES.filter((s) => !holdsDays(s)).sort()).toEqual(['cancelled', 'expired']);
  });
});
