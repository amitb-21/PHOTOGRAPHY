/** What the gallery needs from bookings to charge for extra photos. */
import type { Env } from '../../env';
import { bookingMoney, canCharge, chargeStatements, type BookingMoney } from '../bookings';

export const billingFromEnv = (env: Env) => ({
  money: (bookingId: string) => bookingMoney(env.DB, bookingId),
  canCharge,
  charge: (m: BookingMoney, total: number, reason: string, now: Date) =>
    chargeStatements(env.DB, m, total, reason, now),
});
export type Billing = ReturnType<typeof billingFromEnv>;
