import { createEventBus } from './bus';

/** What the app announces. Phase 3 wires the listeners (email, receipt, site rebuild). */
export interface DomainEvents {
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
