/**
 * Refund policy (SPEC §6a, DATA_MODEL.md → Refund suggestion). Tiers say: "when the first event day is at least
 * `minDays` away, refund `pct` percent of what was paid". The tiers are copied onto each booking when it is made,
 * so later edits never change an existing booking.
 */
import { assertPaise } from './money';
import { daysBetween } from './dates';

export interface RefundTier {
  minDays: number;
  pct: number;
}

/** Why a tier list is not acceptable, or null when it is fine. */
export function validateRefundTiers(tiers: RefundTier[]): string | null {
  if (tiers.length === 0) return 'Add at least one refund tier';
  for (const t of tiers) {
    if (!Number.isInteger(t.minDays) || t.minDays < 0) return 'Days must be whole numbers, 0 or more';
    if (!Number.isInteger(t.pct) || t.pct < 0 || t.pct > 100)
      return 'Percentages must be whole numbers from 0 to 100';
  }
  const days = tiers.map((t) => t.minDays);
  if (new Set(days).size !== days.length) return 'Two tiers have the same number of days';
  if (!days.includes(0)) return 'Add a tier for 0 days, so every case has a refund percentage';
  const sorted = [...tiers].sort((a, b) => b.minDays - a.minDays);
  for (let i = 1; i < sorted.length; i++)
    if (sorted[i]!.pct > sorted[i - 1]!.pct)
      return 'A later cancellation cannot get a bigger refund than an earlier one';
  return null;
}

export interface RefundSuggestion {
  /** Days from today (IST) to the first event day. */
  days: number;
  pct: number;
  /** Paise, rounded down. */
  amount: number;
}

/** The tier with the largest `minDays` that is not above the days left; no tier fits an event that has passed. */
export function suggestRefund(input: {
  firstEventDay: string;
  today: string;
  verifiedPaid: number;
  tiers: RefundTier[];
}): RefundSuggestion {
  assertPaise(input.verifiedPaid);
  const days = daysBetween(input.today, input.firstEventDay);
  const tier = [...input.tiers].sort((a, b) => b.minDays - a.minDays).find((t) => t.minDays <= days);
  const pct = tier?.pct ?? 0;
  return { days, pct, amount: Math.floor((input.verifiedPaid * pct) / 100) };
}

/** Parse the JSON stored on a booking or in settings; anything unusable gives no refund at all. */
export function parseRefundTiers(json: string | null): RefundTier[] {
  try {
    const value = JSON.parse(json ?? '[]') as RefundTier[];
    return Array.isArray(value) && validateRefundTiers(value) === null ? value : [];
  } catch {
    return [];
  }
}
