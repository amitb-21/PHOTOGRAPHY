import { describe, expect, it } from 'vitest';
import { applyAdjustment, type Adjustment, billRows } from './adjustments';

const quote = 10_000_00;
const run = (adjustment: Adjustment, p: { current?: number; paid?: number; reason?: string } = {}) =>
  applyAdjustment({
    quote,
    current: p.current ?? quote,
    paid: p.paid ?? 0,
    adjustment,
    reason: p.reason ?? 'Regular client',
  });

describe('billing adjustments', () => {
  it('a percent or fixed discount lowers the total and is shown as a discount', () => {
    expect(run({ kind: 'discount_percent', value: 10 })).toEqual({
      ok: true,
      total: 9_000_00,
      discount: 1_000_00,
      extra: 0,
      changed: -1_000_00,
    });
    expect(run({ kind: 'discount_fixed', amount: 2_500_00 })).toMatchObject({
      ok: true,
      total: 7_500_00,
      discount: 2_500_00,
    });
  });
  it('an extra charge raises the total; the quote itself is untouched', () => {
    expect(run({ kind: 'extra', amount: 3_000_00, label: 'Drone' })).toEqual({
      ok: true,
      total: 13_000_00,
      discount: 0,
      extra: 3_000_00,
      changed: 3_000_00,
    });
  });
  it('a different total replaces the current one', () => {
    expect(run({ kind: 'set_total', amount: 8_000_00 })).toMatchObject({
      ok: true,
      total: 8_000_00,
      discount: 2_000_00,
    });
    expect(run({ kind: 'set_total', amount: 12_000_00 })).toMatchObject({
      ok: true,
      total: 12_000_00,
      extra: 2_000_00,
    });
  });
  it('adjustments stack on the current total, with the discount measured against the quote', () => {
    const first = run({ kind: 'discount_fixed', amount: 1_000_00 });
    expect(first.ok && first.total).toBe(9_000_00);
    expect(run({ kind: 'discount_percent', value: 10 }, { current: 9_000_00 })).toMatchObject({
      ok: true,
      total: 8_100_00,
      discount: 1_900_00,
    });
  });
  it('needs a reason', () => {
    expect(run({ kind: 'discount_percent', value: 10 }, { reason: '  ' })).toEqual({
      ok: false,
      reason: 'reason_required',
    });
    expect(run({ kind: 'discount_percent', value: 10 }, { reason: 'ab' })).toEqual({
      ok: false,
      reason: 'reason_required',
    });
  });
  it('never takes the total below what is already paid', () => {
    expect(run({ kind: 'set_total', amount: 2_000_00 }, { paid: 2_500_00 })).toEqual({
      ok: false,
      reason: 'below_paid',
    });
    expect(run({ kind: 'discount_percent', value: 90 }, { paid: 2_500_00 })).toEqual({
      ok: false,
      reason: 'below_paid',
    });
    expect(run({ kind: 'set_total', amount: 2_500_00 }, { paid: 2_500_00 })).toMatchObject({ ok: true });
  });
  it('refuses a discount bigger than the total and amounts that are not positive whole paise', () => {
    expect(run({ kind: 'discount_fixed', amount: quote + 1 })).toEqual({
      ok: false,
      reason: 'discount_too_big',
    });
    for (const a of [
      { kind: 'discount_percent', value: 0 },
      { kind: 'discount_percent', value: 101 },
      { kind: 'discount_fixed', amount: 0 },
      { kind: 'extra', amount: 5, label: '' },
      { kind: 'extra', amount: -5, label: 'x' },
      { kind: 'set_total', amount: 0 },
    ] as Adjustment[])
      expect(run(a)).toEqual({ ok: false, reason: 'invalid_amount' });
  });
});

describe('the rows of a bill', () => {
  const R = 100;
  it('shows extra photos and a discount on their own lines, even when they cancel out', () => {
    expect(billRows(50_000 * R, 49_000 * R, 1_000 * R)).toEqual([
      { label: 'Quoted', amount: 50_000 * R },
      { label: 'Extra photos', amount: 1_000 * R },
      { label: 'Discount', amount: 2_000 * R },
    ]);
    expect(billRows(50_000 * R, 50_000 * R, 1_000 * R)).toHaveLength(3);
  });
  it('has no rows when nothing changed, and one reason when only one thing did', () => {
    expect(billRows(500, 500)).toEqual([]);
    expect(billRows(500, 600, 100).map((r) => r.label)).toEqual(['Quoted', 'Extra photos']);
    expect(billRows(500, 600).map((r) => r.label)).toEqual(['Quoted', 'Extra']);
  });
});
