import { describe, expect, it } from 'vitest';
import { availability, dayCapacity, freeSlots, shortfallDates } from './capacity';

describe('capacity', () => {
  it('free = active teams minus taken days, never below zero', () => {
    expect(freeSlots({ activeTeams: 2, taken: 0 })).toBe(2);
    expect(freeSlots({ activeTeams: 2, taken: 1 })).toBe(1);
    expect(freeSlots({ activeTeams: 2, taken: 5 })).toBe(0);
    expect(freeSlots({ activeTeams: 0, taken: 0 })).toBe(0);
  });

  it('an owner limit lowers a day and can never raise it above the teams', () => {
    expect(dayCapacity(3, 1)).toBe(1);
    expect(dayCapacity(3, 9)).toBe(3);
    expect(dayCapacity(3, null)).toBe(0);
    expect(dayCapacity(3, undefined)).toBe(3);
    expect(freeSlots({ activeTeams: 3, taken: 1, limit: 2 })).toBe(1);
    expect(freeSlots({ activeTeams: 3, taken: 0, limit: null })).toBe(0);
  });

  it('builds the date list for the calendar', () => {
    const rows = availability(['2027-03-01', '2027-03-02', '2027-03-03'], {
      teams: 2,
      taken: new Map([['2027-03-01', 2]]),
      limits: new Map<string, number | null>([['2027-03-03', null]]),
    });
    expect(rows).toEqual([
      { date: '2027-03-01', free: 0 },
      { date: '2027-03-02', free: 2 },
      { date: '2027-03-03', free: 0 },
    ]);
  });

  it('lists the dates a smaller team count could not cover', () => {
    const load = {
      teams: 1,
      taken: new Map([
        ['2027-03-01', 2],
        ['2027-03-02', 1],
        ['2027-03-04', 3],
      ]),
      limits: new Map<string, number | null>([['2027-03-04', null]]),
    };
    expect(shortfallDates(['2027-03-01', '2027-03-02', '2027-03-04'], load)).toEqual([
      '2027-03-01',
      '2027-03-04',
    ]);
  });
});
