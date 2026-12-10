/** Pure arithmetic behind the owner's dashboard (DECISIONS #21-#23). Money is integer paise. */

/** Bookings that count as business: confirmed, done, or confirmed and asking to cancel. Holds do not count. */
export const COUNTED_STATUSES = ['confirmed', 'completed', 'cancellation_requested'] as const;

/** An amount split into `parts` whole paise that add up to it exactly; the first parts get the leftover paise. */
export function splitEvenly(amount: number, parts: number): number[] {
  if (!Number.isInteger(parts) || parts < 1) throw new RangeError('parts must be a positive integer');
  const base = Math.floor(amount / parts);
  const extra = amount - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

export interface TeamFigures {
  /** null = no team assigned yet. */
  teamId: string | null;
  days: number;
  value: number;
  balance: number;
}

export function figuresByTeam(
  bookings: { total: number; balance: number; teamIds: (string | null)[] }[],
): TeamFigures[] {
  const out = new Map<string | null, TeamFigures>();
  for (const b of bookings) {
    if (!b.teamIds.length) continue;
    const values = splitEvenly(b.total, b.teamIds.length);
    const balances = splitEvenly(b.balance, b.teamIds.length);
    b.teamIds.forEach((teamId, i) => {
      const t = out.get(teamId) ?? { teamId, days: 0, value: 0, balance: 0 };
      t.days += 1;
      t.value += values[i]!;
      t.balance += balances[i]!;
      out.set(teamId, t);
    });
  }
  return [...out.values()];
}

/** First and last day of a month given as YYYY-MM. */
export function monthRange(month: string): { first: string; last: string } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) throw new RangeError(`Not a month: "${month}"`);
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, '0')}` };
}

/** The twelve months of the financial year that starts in April of `year`. */
export const financialYearMonths = (year: number): string[] =>
  Array.from({ length: 12 }, (_, i) => {
    const m = ((i + 3) % 12) + 1;
    return `${m >= 4 ? year : year + 1}-${String(m).padStart(2, '0')}`;
  });

/** The April year of the financial year a day falls in. */
export const financialYearOf = (day: string): number =>
  Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0);
