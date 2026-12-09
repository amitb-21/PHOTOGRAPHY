import { describe, expect, it } from 'vitest';
import { assertPaise, formatINR, percentOf, rupeesToPaise } from './money';

describe('money (integer paise)', () => {
  it('parses rupee strings without float error', () => {
    expect(rupeesToPaise('1,85,000')).toBe(18_500_000);
    expect(rupeesToPaise('₹ 99')).toBe(9_900);
    expect(rupeesToPaise('0.1')).toBe(10);
    expect(rupeesToPaise('1850.55')).toBe(185_055);
    expect(rupeesToPaise('19.99')).toBe(1_999); // 19.99 * 100 would be 1998.9999999999998 as a float
  });
  it('rejects junk', () => {
    expect(() => rupeesToPaise('abc')).toThrow(RangeError);
    expect(() => rupeesToPaise('1.234')).toThrow(RangeError);
    expect(() => rupeesToPaise('-5')).toThrow(RangeError);
  });
  it('formats Indian grouping; paise only when present', () => {
    expect(formatINR(18_500_000).replace(/\s/g, ' ')).toBe('₹1,85,000');
    expect(formatINR(4_625_050)).toBe('₹46,250.50');
  });
  it('percentOf rounds down to whole paise', () => {
    expect(percentOf(18_500_000, 25)).toBe(4_625_000);
    expect(percentOf(1_001, 25)).toBe(250);
  });
  it('refuses non-integers', () => {
    expect(() => assertPaise(10.5)).toThrow(RangeError);
    expect(() => formatINR(0.5)).toThrow(RangeError);
  });
});
