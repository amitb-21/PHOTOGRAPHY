import { describe, expect, it } from 'vitest';
import { addDays, addMonths, bookingWindow, dayRange, inWindow } from './window';

describe('booking window', () => {
  it('starts min-lead days ahead and ends max-horizon months ahead', () => {
    const w = bookingWindow('2026-12-09', 7, 18);
    expect(w).toEqual({ first: '2026-12-16', last: '2028-06-09' });
    expect(inWindow('2026-12-15', w)).toBe(false);
    expect(inWindow('2026-12-16', w)).toBe(true);
    expect(inWindow('2028-06-09', w)).toBe(true);
    expect(inWindow('2028-06-10', w)).toBe(false);
    expect(inWindow('not-a-day', w)).toBe(false);
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('clamps month ends instead of spilling over', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-08-31', 6)).toBe('2028-02-29');
    expect(addMonths('2026-12-09', 18)).toBe('2028-06-09');
  });

  it('lists every day of a range, ends included', () => {
    expect(dayRange('2027-02-27', '2027-03-02')).toEqual([
      '2027-02-27',
      '2027-02-28',
      '2027-03-01',
      '2027-03-02',
    ]);
    expect(dayRange('2027-03-02', '2027-03-01')).toEqual([]);
  });
});
