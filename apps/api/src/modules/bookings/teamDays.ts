/** Which team shoots which booked day (DECISIONS #20). A team shoots at most one booking on a date. */

/** Is this team already on another confirmed day of that date? `day` is the row being given the team. */
const BUSY = (team: string, day: string) =>
  `EXISTS (SELECT 1 FROM booking_days o WHERE o.team_id = ${team} AND o.date = ${day}.date AND o.state = 'confirmed' AND o.id != ${day}.id)`;

const FREE = `SELECT t.id FROM teams t WHERE t.tier_id = booking_days.tier_id AND t.active = 1 AND NOT ${BUSY('t.id', 'booking_days')}`;

/** Fills the team on a booking's confirmed days where exactly one team of the tier is free. */
export const fillOnlyFreeTeam = (db: D1Database, bookingId: string) =>
  db
    .prepare(
      `UPDATE booking_days SET team_id = (${FREE})
        WHERE booking_id = ? AND state = 'confirmed' AND team_id IS NULL AND (SELECT COUNT(*) FROM (${FREE})) = 1`,
    )
    .bind(bookingId);

export interface TeamDay {
  id: string;
  date: string;
  hours: number;
  state: string;
  teamId: string | null;
  teamName: string | null;
  teams: { id: string; name: string; busy: boolean }[];
}

export async function daysWithTeams(db: D1Database, bookingId: string): Promise<TeamDay[]> {
  const [days, options] = await Promise.all([
    db
      .prepare(
        `SELECT d.id, d.date, d.hours, d.state, d.team_id AS teamId, t.name AS teamName
           FROM booking_days d LEFT JOIN teams t ON t.id = d.team_id WHERE d.booking_id = ? ORDER BY d.date`,
      )
      .bind(bookingId)
      .all<Omit<TeamDay, 'teams'>>(),
    db
      .prepare(
        `SELECT d.id AS dayId, t.id, t.name, ${BUSY('t.id', 'd')} AS busy
           FROM booking_days d JOIN teams t ON t.tier_id = d.tier_id AND t.active = 1
          WHERE d.booking_id = ? ORDER BY t.name`,
      )
      .bind(bookingId)
      .all<{ dayId: string; id: string; name: string; busy: number }>(),
  ]);
  return days.results.map((d) => ({
    ...d,
    teams: options.results
      .filter((o) => o.dayId === d.id)
      .map((o) => ({ id: o.id, name: o.name, busy: !!o.busy })),
  }));
}

export type AssignResult = 'ok' | 'not_found' | 'not_confirmed' | 'wrong_team' | 'busy';

/** One conditional UPDATE, so two clicks cannot put a team on two bookings of the same date. */
export async function assignTeam(
  db: D1Database,
  dayId: string,
  teamId: string | null,
): Promise<AssignResult> {
  const res = await db
    .prepare(
      `UPDATE booking_days SET team_id = ?1 WHERE id = ?2 AND state = 'confirmed' AND (?1 IS NULL OR (
         EXISTS (SELECT 1 FROM teams t WHERE t.id = ?1 AND t.active = 1 AND t.tier_id = booking_days.tier_id)
         AND NOT ${BUSY('?1', 'booking_days')}))`,
    )
    .bind(teamId, dayId)
    .run();
  if (res.meta.changes) return 'ok';
  const day = await db
    .prepare('SELECT state, tier_id AS tierId FROM booking_days WHERE id = ?')
    .bind(dayId)
    .first<{ state: string; tierId: string }>();
  if (!day) return 'not_found';
  if (day.state !== 'confirmed') return 'not_confirmed';
  const team = await db
    .prepare('SELECT 1 AS ok FROM teams WHERE id = ? AND active = 1 AND tier_id = ?')
    .bind(teamId, day.tierId)
    .first();
  return team ? 'busy' : 'wrong_team';
}
