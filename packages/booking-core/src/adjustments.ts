/**
 * Billing adjustments (owner request 2026-12-09, DECISIONS.md Phase 3 #2). At billing the owner can change a
 * booking's price by hand: a discount (percent or fixed), an extra charge, or a different total. The customer's
 * quote (estimate total) is never overwritten; the adjusted total is kept next to it, and every change is logged.
 * Rules: a reason is required; the total never goes below what is already paid; GST is worked out on the
 * adjusted total (the payment amounts already follow it).
 */
import { assertPaise, percentOf } from './money';

export type Adjustment =
  | { kind: 'discount_percent'; value: number }
  | { kind: 'discount_fixed'; amount: number }
  | { kind: 'extra'; amount: number; label: string }
  | { kind: 'set_total'; amount: number };

export type AdjustmentError = 'reason_required' | 'invalid_amount' | 'discount_too_big' | 'below_paid';

export type AdjustmentResult =
  | { ok: true; total: number; discount: number; extra: number; changed: number }
  | { ok: false; reason: AdjustmentError };

/** Apply one adjustment to the current total. `quote` is the customer's original total. */
export function applyAdjustment(input: {
  quote: number;
  current: number;
  paid: number;
  adjustment: Adjustment;
  reason: string;
}): AdjustmentResult {
  const { quote, current, paid, adjustment, reason } = input;
  [quote, current, paid].forEach(assertPaise);
  if (reason.trim().length < 3) return { ok: false, reason: 'reason_required' };

  let total: number;
  switch (adjustment.kind) {
    case 'discount_percent':
      if (!Number.isInteger(adjustment.value) || adjustment.value < 1 || adjustment.value > 100)
        return { ok: false, reason: 'invalid_amount' };
      total = current - percentOf(current, adjustment.value);
      break;
    case 'discount_fixed':
      if (!Number.isSafeInteger(adjustment.amount) || adjustment.amount <= 0)
        return { ok: false, reason: 'invalid_amount' };
      if (adjustment.amount > current) return { ok: false, reason: 'discount_too_big' };
      total = current - adjustment.amount;
      break;
    case 'extra':
      if (
        !Number.isSafeInteger(adjustment.amount) ||
        adjustment.amount <= 0 ||
        adjustment.label.trim() === ''
      )
        return { ok: false, reason: 'invalid_amount' };
      total = current + adjustment.amount;
      break;
    case 'set_total':
      if (!Number.isSafeInteger(adjustment.amount) || adjustment.amount <= 0)
        return { ok: false, reason: 'invalid_amount' };
      total = adjustment.amount;
      break;
  }
  if (total < paid) return { ok: false, reason: 'below_paid' };
  return {
    ok: true,
    total,
    discount: Math.max(0, quote - total),
    extra: Math.max(0, total - quote),
    changed: total - current,
  };
}

export type BillRow = { label: 'Quoted' | 'Extra photos' | 'Discount' | 'Extra'; amount: number };

/**
 * The rows between the quoted price and the booking total: extra photos on their own, then whatever else changed.
 * None when the total is the quote and no photos were added. `extraPhotos` is already inside `total`.
 */
export function billRows(quote: number, total: number, extraPhotos = 0): BillRow[] {
  const other = total - quote - extraPhotos;
  if (!extraPhotos && !other) return [];
  const rows: BillRow[] = [{ label: 'Quoted', amount: quote }];
  if (extraPhotos) rows.push({ label: 'Extra photos', amount: extraPhotos });
  if (other) rows.push({ label: other < 0 ? 'Discount' : 'Extra', amount: Math.abs(other) });
  return rows;
}
