import { generateBookingCode } from '@studio/booking-core';
import { ApiError } from '../../lib/http';
import { BOOKINGS_SLOT_TAKEN } from './errors';
import type { BookingsRepository, PlannedBooking } from './repository';

/**
 * Writes a planned booking through the capacity guard (one D1 batch). Customers and the owner both come through
 * here, so the guard and the code rules are the same for both. A clash of random codes retries with a new one.
 */
export async function placeBooking(
  repo: BookingsRepository,
  plan: PlannedBooking,
  prefix: string,
  random: (n: number) => Uint8Array,
  now: Date,
  slotTakenMessage = 'Sorry, one of those dates was just taken. Please choose other dates.',
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    plan.code = generateBookingCode(prefix, random);
    const res = await repo.place(plan, now);
    if (res.ok) return;
    if (res.reason === 'slot_taken')
      throw new ApiError(409, BOOKINGS_SLOT_TAKEN, slotTakenMessage, {
        dates: await repo.fullDates(plan.tierId, plan.dates, now),
      });
  }
  throw new ApiError(500, 'COMMON_INTERNAL', 'Could not create a booking code. Please try again.');
}
