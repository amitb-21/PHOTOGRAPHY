/**
 * Receipt and refund-note numbers (DATA_MODEL.md → Receipt and refund-note numbering): one continuous series per
 * financial year (1 April to 31 March, IST), format PREFIX/YY-YY/NNNN, at most 16 characters.
 * The counter lives in settings; the server allocates a number in the same batch that verifies the payment.
 */
import { isDay } from './dates';

export const MAX_NUMBER_LENGTH = 16;

/** "26-27" for any day from 1 April 2026 to 31 March 2027. */
export function financialYear(day: string): string {
  if (!isDay(day)) throw new RangeError(`Not a day: "${day}"`);
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  const yy = (n: number) => String(n % 100).padStart(2, '0');
  return `${yy(start)}-${yy(start + 1)}`;
}

export const isValidPrefix = (prefix: string) => /^[A-Z0-9]{1,3}$/.test(prefix);

export function formatReceiptNumber(prefix: string, fy: string, n: number): string {
  if (!isValidPrefix(prefix))
    throw new RangeError(`Prefix must be 1 to 3 capital letters or digits: "${prefix}"`);
  if (!/^\d{2}-\d{2}$/.test(fy)) throw new RangeError(`Not a financial year: "${fy}"`);
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`Receipt number must be 1 or more: ${n}`);
  const text = `${prefix}/${fy}/${String(n).padStart(4, '0')}`;
  if (text.length > MAX_NUMBER_LENGTH)
    throw new RangeError(`Number is longer than ${MAX_NUMBER_LENGTH} characters: ${text}`);
  return text;
}

export interface Counter {
  /** The financial year the counter belongs to; null before the first number. */
  fy: string | null;
  /** The number the next document gets. */
  next: number;
}

/** Take the next number. A new financial year starts again at 1. Returns the new counter to store. */
export function allocateNumber(counter: Counter, today: string): { n: number; fy: string; counter: Counter } {
  const fy = financialYear(today);
  const n = counter.fy === fy ? counter.next : 1;
  return { n, fy, counter: { fy, next: n + 1 } };
}
