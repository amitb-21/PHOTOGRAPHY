import { createEventBus } from './bus';

/** What the app announces. Phase 3 wires the listeners (email, receipt, site rebuild). */
export interface DomainEvents {
  /** A customer or the owner made a booking (the dates are held). */
  'booking.created': { bookingId: string };
  /** A customer asked for a custom quote (nothing is held). */
  'quote.requested': { quoteRequestId: string };
  /** Someone sent the contact form: the owner is told. */
  'enquiry.received': { enquiryId: string };
  /** A customer said they paid (UTR, maybe a screenshot): the owner must check it. */
  'payment.submitted': { bookingId: string; paymentId: string };
  /** The owner rejected a payment: the customer is told why. */
  'payment.rejected': { bookingId: string; paymentId: string; reason: string };
  /** The owner changed the price of a booking at billing. */
  'booking.adjusted': { bookingId: string };
  /** `added`: how far the booking's total moved (paise; less than zero after fewer picks). */
  'gallery.submitted': {
    galleryId: string;
    bookingId: string;
    picked: number;
    extra: number;
    cost: number;
    added: number;
    /** Price of one extra photo. */
    price: number;
    /** Verified payments less refunds. */
    paid: number;
    /** False for a booking that is off: nothing is charged. */
    billed: boolean;
    /** The studio changed the gallery's numbers after the selection was sent. */
    byStudio: boolean;
  };
  /** The owner set a custom advance on one booking: the customer is told the new amount. */
  'booking.advance_changed': { bookingId: string };
  /** The customer asked to cancel a booking that has a payment in it. */
  'booking.cancel_requested': { bookingId: string };
  /** The owner said no to a cancellation request; the booking is as before. */
  'booking.cancel_declined': { bookingId: string };
  /** The owner marked a refund as paid (with its refund-note number). */
  'refund.paid': { bookingId: string; refundId: string };
  /** The customer asked for new dates; the owner is told. */
  'reschedule.requested': { bookingId: string; requestId: string };
  /** The owner said no to new dates; the customer is told the booking stays where it was. */
  'reschedule.declined': { bookingId: string };
  /** The owner moved the booking to other dates (`from` = what it had): the customer is told. */
  'booking.rescheduled': { bookingId: string; from: string[] };
  /** The owner asked for the balance: the customer is emailed the amount and the booking link. */
  'balance.reminder': { bookingId: string; balance: number };
  'booking.confirmed': { bookingId: string };
  'booking.cancelled': { bookingId: string };
  'payment.verified': { bookingId: string; paymentId: string };
  /** Something public changed: the site should rebuild. */
  'site.changed': { reason: string };
  /** A photo was deleted: anything that points at it (the about page photo) lets go of it. */
  'photo.deleted': { photoId: string };
}

export const createDomainBus = (onError?: (type: string, error: unknown) => void) =>
  createEventBus<DomainEvents>({ onError });
