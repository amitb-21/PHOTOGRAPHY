/**
 * Capacity per tier per date (SPEC §4, DATA_MODEL.md): active teams in the tier, minus days already held or
 * confirmed. The owner can close a date, or set a lower limit for it ("at most 2 bookings that day").
 * "Held" counts only while the hold has not expired; callers pass already-filtered counts.
 */
export interface TierDay {
  activeTeams: number;
  taken: number;
  /** Owner's limit for this date: null = closed, a number = at most that many, undefined = no limit set. */
  limit?: number | null;
}

/** Bookings a date can take: the active teams, or the owner's lower limit for that date. */
export const dayCapacity = (activeTeams: number, limit?: number | null) =>
  limit === undefined ? activeTeams : limit === null ? 0 : Math.min(activeTeams, Math.max(0, limit));

export function freeSlots({ activeTeams, taken, limit }: TierDay): number {
  return Math.max(0, dayCapacity(activeTeams, limit) - taken);
}

export interface TierLoad {
  teams: number;
  taken: Map<string, number>;
  /** date -> owner's limit (null = closed). */
  limits: Map<string, number | null>;
}

export function availability(dates: string[], load: TierLoad): { date: string; free: number }[] {
  return dates.map((date) => ({
    date,
    free: freeSlots({
      activeTeams: load.teams,
      taken: load.taken.get(date) ?? 0,
      limit: load.limits.get(date),
    }),
  }));
}

/** Dates where `teams` active teams cannot cover the days already taken (used before a team is deactivated). */
export function shortfallDates(dates: string[], load: TierLoad): string[] {
  return dates.filter((d) => (load.taken.get(d) ?? 0) > dayCapacity(load.teams, load.limits.get(d)));
}
