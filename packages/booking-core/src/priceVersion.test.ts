import { describe, expect, it } from 'vitest';
import { checkQuote, nextPriceVersion } from './priceVersion';

describe('price version', () => {
  it('bumps by one', () => {
    expect(nextPriceVersion(1)).toBe(2);
    expect(nextPriceVersion(41)).toBe(42);
  });

  it('accepts a quote that matches the live price', () => {
    expect(
      checkQuote({ priceVersion: 3, expectedTotal: 9_500_000 }, { priceVersion: 3, total: 9_500_000 }),
    ).toEqual({
      ok: true,
    });
  });

  it('refuses a quote from an older version, even when the total happens to match', () => {
    expect(checkQuote({ priceVersion: 2, expectedTotal: 100 }, { priceVersion: 3, total: 100 })).toEqual({
      ok: false,
      reason: 'version_changed',
    });
  });

  it('refuses a total that differs on the same version', () => {
    expect(checkQuote({ priceVersion: 3, expectedTotal: 100 }, { priceVersion: 3, total: 101 })).toEqual({
      ok: false,
      reason: 'total_changed',
    });
  });

  it('a newer quote than the server knows is also refused', () => {
    expect(
      checkQuote({ priceVersion: 9, expectedTotal: 100 }, { priceVersion: 3, total: 100 }),
    ).toMatchObject({
      ok: false,
    });
  });
});
