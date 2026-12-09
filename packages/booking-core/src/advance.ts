/**
 * Advance amounts. The settings advance (default 25 percent) is the default; a package can override it; the owner
 * can override it on any single booking (percent or fixed). A custom advance is never below what is already paid
 * and never above the total.
 */
import { assertPaise, percentOf } from './money';
import type { Advance } from './pricing';

/** The advance for a total, in paise: percent of the total, or a fixed amount capped at the total. */
export function advanceAmount(advance: Advance, total: number): number {
  assertPaise(total);
  if (advance.mode === 'fixed') return Math.min(total, Math.max(0, advance.value));
  return percentOf(total, Math.min(100, Math.max(0, advance.value)));
}

export type CustomAdvance =
  | { ok: true; amount: number; advance: Advance }
  | { ok: false; reason: 'invalid' | 'below_paid' | 'above_total' };

/** Check a per-booking advance the owner typed. `paid` is the verified net amount already received. */
export function validateCustomAdvance(input: {
  advance: Advance;
  total: number;
  paid: number;
}): CustomAdvance {
  const { advance, total, paid } = input;
  assertPaise(total);
  assertPaise(paid);
  if (!Number.isInteger(advance.value) || advance.value <= 0) return { ok: false, reason: 'invalid' };
  if (advance.mode === 'percent') {
    if (advance.value > 100) return { ok: false, reason: 'invalid' };
  } else if (advance.mode !== 'fixed') return { ok: false, reason: 'invalid' };
  const amount = advance.mode === 'fixed' ? advance.value : percentOf(total, advance.value);
  if (amount > total) return { ok: false, reason: 'above_total' };
  if (amount < paid) return { ok: false, reason: 'below_paid' };
  if (amount <= 0) return { ok: false, reason: 'invalid' };
  return { ok: true, amount, advance };
}
