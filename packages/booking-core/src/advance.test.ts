import { describe, expect, it } from 'vitest';
import { advanceAmount, validateCustomAdvance } from './advance';

const total = 9_500_000; // ₹95,000

describe('advance amount', () => {
  it('percent of the total, rounded down; fixed is capped at the total', () => {
    expect(advanceAmount({ mode: 'percent', value: 25 }, total)).toBe(2_375_000);
    expect(advanceAmount({ mode: 'percent', value: 33 }, 1_000_01)).toBe(33_000);
    expect(advanceAmount({ mode: 'fixed', value: 5_000_000 }, total)).toBe(5_000_000);
    expect(advanceAmount({ mode: 'fixed', value: 99_999_999 }, total)).toBe(total);
  });
});

describe('custom advance on one booking', () => {
  it('accepts a percent or a fixed amount between what is paid and the total', () => {
    expect(validateCustomAdvance({ advance: { mode: 'percent', value: 40 }, total, paid: 0 })).toMatchObject({
      ok: true,
      amount: 3_800_000,
    });
    expect(
      validateCustomAdvance({ advance: { mode: 'fixed', value: 1_000_000 }, total, paid: 0 }),
    ).toMatchObject({ ok: true, amount: 1_000_000 });
    expect(validateCustomAdvance({ advance: { mode: 'percent', value: 100 }, total, paid: 0 })).toMatchObject(
      { ok: true, amount: total },
    );
  });

  it('is never below what is already paid', () => {
    const paid = 2_375_000;
    expect(validateCustomAdvance({ advance: { mode: 'percent', value: 10 }, total, paid })).toEqual({
      ok: false,
      reason: 'below_paid',
    });
    expect(validateCustomAdvance({ advance: { mode: 'fixed', value: paid - 1 }, total, paid })).toEqual({
      ok: false,
      reason: 'below_paid',
    });
    expect(validateCustomAdvance({ advance: { mode: 'fixed', value: paid }, total, paid })).toMatchObject({
      ok: true,
    });
  });

  it('is never above the total', () => {
    expect(validateCustomAdvance({ advance: { mode: 'fixed', value: total + 1 }, total, paid: 0 })).toEqual({
      ok: false,
      reason: 'above_total',
    });
    expect(validateCustomAdvance({ advance: { mode: 'fixed', value: total }, total, paid: 0 })).toMatchObject(
      { ok: true },
    );
  });

  it('refuses nonsense', () => {
    for (const advance of [
      { mode: 'percent', value: 0 },
      { mode: 'percent', value: 101 },
      { mode: 'percent', value: 12.5 },
      { mode: 'fixed', value: -5 },
      { mode: 'weekly', value: 5 },
    ] as const)
      expect(validateCustomAdvance({ advance: advance as never, total, paid: 0 })).toEqual({
        ok: false,
        reason: 'invalid',
      });
  });
});
