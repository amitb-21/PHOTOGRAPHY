import { describe, expect, it } from 'vitest';
import { figuresByTeam, financialYearMonths, financialYearOf, monthRange, splitEvenly } from './dashboard';

describe('dashboard arithmetic', () => {
  it('splits money without losing a paisa', () => {
    expect(splitEvenly(100, 3)).toEqual([34, 33, 33]);
    expect(splitEvenly(0, 2)).toEqual([0, 0]);
    expect(splitEvenly(5_000_01, 2).reduce((a, b) => a + b)).toBe(5_000_01);
    expect(() => splitEvenly(10, 0)).toThrow(RangeError);
  });

  it('shares each booking across its days, with a row for days without a team', () => {
    const rows = figuresByTeam([
      { total: 300, balance: 90, teamIds: ['a', 'b', null] },
      { total: 100, balance: 0, teamIds: ['a'] },
      { total: 999, balance: 999, teamIds: [] },
    ]);
    expect(rows).toEqual([
      { teamId: 'a', days: 2, value: 200, balance: 30 },
      { teamId: 'b', days: 1, value: 100, balance: 30 },
      { teamId: null, days: 1, value: 100, balance: 30 },
    ]);
  });

  it('knows month lengths, leap years included', () => {
    expect(monthRange('2027-02')).toEqual({ first: '2027-02-01', last: '2027-02-28' });
    expect(monthRange('2028-02').last).toBe('2028-02-29');
    expect(() => monthRange('2027-13')).toThrow(RangeError);
  });

  it('runs the financial year April to March', () => {
    const months = financialYearMonths(2026);
    expect(months[0]).toBe('2026-04');
    expect(months[8]).toBe('2026-12');
    expect(months[9]).toBe('2027-01');
    expect(months[11]).toBe('2027-03');
    expect(financialYearOf('2027-03-31')).toBe(2026);
    expect(financialYearOf('2027-04-01')).toBe(2027);
  });
});
