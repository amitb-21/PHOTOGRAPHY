import { describe, expect, it } from 'vitest';
import { addMonths, monthName, niceMax, shortINR } from './months';

describe('dashboard months and scale', () => {
  it('steps across a year boundary both ways', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2027-05', 12)).toBe('2028-05');
  });
  it('names a month', () => {
    expect(monthName('2027-01')).toBe('January 2027');
  });
  it('rounds the top of the chart up to a clean number', () => {
    expect(niceMax([0, 0])).toBe(1);
    expect(niceMax([2_340_000, 90])).toBe(2_500_000);
    expect(niceMax([5_000_000])).toBe(5_000_000);
    expect(niceMax([5_100_000])).toBe(10_000_000);
  });
  it('keeps axis labels short', () => {
    expect(shortINR(0)).toBe('₹0');
    expect(shortINR(1_50_000_00).length).toBeLessThanOrEqual(6);
  });
});
