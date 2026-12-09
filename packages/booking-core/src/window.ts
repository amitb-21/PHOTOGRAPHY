import { isDay } from './dates';

/** Day arithmetic on 'YYYY-MM-DD' strings (IST calendar days; no time zones involved). */
function parts(day: string): [number, number, number] {
  if (!isDay(day)) throw new RangeError(`Not a day: "${day}"`);
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return [y, m, d];
}
const fmt = (dt: Date) => dt.toISOString().slice(0, 10); // dt holds UTC midnight, so UTC fields are the calendar day

export function addDays(day: string, n: number): string {
  const [y, m, d] = parts(day);
  return fmt(new Date(Date.UTC(y, m - 1, d + n)));
}

/** Adds calendar months; a day that does not exist in the target month moves to its last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = parts(day);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return fmt(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))));
}

/** Every day from `from` to `to`, both included. */
export function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface BookingWindow {
  first: string;
  last: string;
}

/** Customers can book from `minLeadDays` ahead up to `maxHorizonMonths` ahead (SPEC §3). `today` is the IST day. */
export function bookingWindow(today: string, minLeadDays: number, maxHorizonMonths: number): BookingWindow {
  return { first: addDays(today, minLeadDays), last: addMonths(today, maxHorizonMonths) };
}

export const inWindow = (day: string, w: BookingWindow) => isDay(day) && day >= w.first && day <= w.last;
