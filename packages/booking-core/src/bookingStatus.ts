/**
 * Booking statuses as an explicit state machine (docs/DATA_MODEL.md → Statuses). One transition table, one pure
 * function. The server applies it and stores the result; the browser only displays the status.
 * Payment status is separate (derived from payments), so it is not here.
 */

export const BOOKING_STATUSES = [
  'pending_payment',
  'payment_submitted',
  'confirmed',
  'completed',
  'cancellation_requested',
  'cancelled',
  'expired',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_EVENTS = [
  'submit_payment', // customer sent the advance payment details
  'verify_advance', // owner verified the advance (also cash entered by the owner)
  'reject_payment', // owner rejected the submitted payment
  'hold_expired', // the slot hold ran out before any payment was submitted
  'cancel_unpaid', // customer cancels before paying anything
  'request_cancellation', // customer asks to cancel a booking with a payment in it
  'approve_cancellation',
  'decline_cancellation',
  'owner_cancel', // owner cancels directly
  'complete', // the day after the last event day, or by hand
] as const;
export type BookingEvent = (typeof BOOKING_EVENTS)[number];

export interface TransitionContext {
  /** reject_payment: is the hold still running? Yes: back to pending_payment. No: expired. */
  holdValid?: boolean;
  /** decline_cancellation: the status the booking had when cancellation was requested. */
  statusBeforeCancelRequest?: BookingStatus | null;
}

export type TransitionResult =
  | {
      ok: true;
      status: BookingStatus;
      /** Store this when it is not undefined: set on request_cancellation, cleared (null) when it is resolved. */
      statusBeforeCancelRequest?: BookingStatus | null;
    }
  | { ok: false; reason: 'not_allowed' | 'missing_context' };

type Rule = BookingStatus | ((ctx: TransitionContext) => TransitionResult);

/** from -> event -> where it goes. Anything not listed is not allowed. */
const TABLE: Partial<Record<BookingStatus, Partial<Record<BookingEvent, Rule>>>> = {
  pending_payment: {
    submit_payment: 'payment_submitted',
    verify_advance: 'confirmed',
    hold_expired: 'expired',
    cancel_unpaid: 'cancelled',
    owner_cancel: 'cancelled',
  },
  payment_submitted: {
    verify_advance: 'confirmed',
    reject_payment: (ctx) =>
      ctx.holdValid === undefined
        ? { ok: false, reason: 'missing_context' }
        : { ok: true, status: ctx.holdValid ? 'pending_payment' : 'expired' },
    request_cancellation: requestCancellation('payment_submitted'),
    owner_cancel: 'cancelled',
  },
  confirmed: {
    request_cancellation: requestCancellation('confirmed'),
    owner_cancel: 'cancelled',
    complete: 'completed',
  },
  cancellation_requested: {
    approve_cancellation: () => ({ ok: true, status: 'cancelled', statusBeforeCancelRequest: null }),
    decline_cancellation: (ctx) =>
      ctx.statusBeforeCancelRequest === 'payment_submitted' || ctx.statusBeforeCancelRequest === 'confirmed'
        ? { ok: true, status: ctx.statusBeforeCancelRequest, statusBeforeCancelRequest: null }
        : { ok: false, reason: 'missing_context' },
    owner_cancel: () => ({ ok: true, status: 'cancelled', statusBeforeCancelRequest: null }),
  },
};

function requestCancellation(from: BookingStatus): Rule {
  return () => ({ ok: true, status: 'cancellation_requested', statusBeforeCancelRequest: from });
}

export function transition(
  status: BookingStatus,
  event: BookingEvent,
  context: TransitionContext = {},
): TransitionResult {
  const rule = TABLE[status]?.[event];
  if (!rule) return { ok: false, reason: 'not_allowed' };
  return typeof rule === 'function' ? rule(context) : { ok: true, status: rule };
}

/** What can happen next: the buttons the owner or customer is offered. */
export const allowedEvents = (status: BookingStatus): BookingEvent[] =>
  Object.keys(TABLE[status] ?? {}) as BookingEvent[];

export const isFinal = (status: BookingStatus) => allowedEvents(status).length === 0;

/** Does a booking in this status keep its dates (held or confirmed) in the capacity count? */
export const holdsDays = (status: BookingStatus) => status !== 'cancelled' && status !== 'expired';
