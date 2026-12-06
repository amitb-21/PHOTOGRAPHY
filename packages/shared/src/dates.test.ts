import { describe, expect, it } from 'vitest';
import { formatDay, isDay, todayIST } from './dates';

describe('IST dates', () => {
  it('todayIST crosses midnight at 18:30 UTC', () => {
    expect(todayIST(new Date('2026-12-06T18:29:59Z'))).toBe('2026-12-06');
    expect(todayIST(new Date('2026-12-06T18:30:00Z'))).toBe('2026-12-07');
  });
  it('todayIST is the IST day even when the UTC day is different (the toISOString trap)', () => {
    const now = new Date('2026-03-31T20:00:00Z'); // 01:30 on 1 April in IST
    expect(now.toISOString().slice(0, 10)).toBe('2026-03-31');
    expect(todayIST(now)).toBe('2026-04-01');
  });
  it('validates real calendar days only', () => {
    expect(isDay('2027-02-14')).toBe(true);
    expect(isDay('2027-02-30')).toBe(false);
    expect(isDay('2027-2-4')).toBe(false);
    expect(isDay('2028-02-29')).toBe(true);
    expect(isDay('2027-02-29')).toBe(false);
  });
  it('formats a day without timezone drift', () => {
    expect(formatDay('2027-02-14')).toBe('14 Feb 2027');
    expect(() => formatDay('nope')).toThrow(RangeError);
  });
});
