import { figuresByTeam, financialYearMonths, monthRange, todayIST } from '@studio/booking-core';
import type { Clock } from '../../lib/clock';
import type { DashboardRepository } from './repository';

const UPCOMING = 8;

export function createDashboardService(deps: { repo: DashboardRepository; clock: Clock }) {
  const { repo, clock } = deps;
  return {
    async summary(month: string | undefined) {
      const today = todayIST(clock.now());
      const m = month ?? today.slice(0, 7);
      const { first, last } = monthRange(m);
      const [bookings, days, events, received, waiting, refundsOwed, requests, teams, upcoming] =
        await Promise.all([
          repo.bookingsStarting(first, last),
          repo.teamsOfBookingsStarting(first, last),
          repo.eventsIn(first, last),
          repo.received(first, last),
          repo.waiting(),
          repo.refundsOwed(),
          repo.requests(),
          repo.teams(),
          repo.upcoming(today, UPCOMING),
        ]);

      const teamIds = new Map<string, (string | null)[]>();
      for (const d of days)
        (teamIds.get(d.bookingId) ?? teamIds.set(d.bookingId, []).get(d.bookingId)!).push(d.teamId);
      const owing = bookings.map((b) => ({
        total: b.total,
        balance: Math.max(0, b.total - b.paid),
        teamIds: teamIds.get(b.id) ?? [],
      }));
      const byTeam = figuresByTeam(owing);

      return {
        month: m,
        events,
        bookingValue: owing.reduce((s, b) => s + b.total, 0),
        balanceDue: owing.reduce((s, b) => s + b.balance, 0),
        received: received.n,
        // these two are everything open now, whatever the month
        waiting,
        refundsOwed,
        requests,
        teams: [
          ...teams.flatMap((t) => {
            const f = byTeam.find((x) => x.teamId === t.id);
            return f ? [{ ...f, name: t.name, tierName: t.tierName }] : [];
          }),
          ...byTeam.filter((x) => x.teamId === null).map((f) => ({ ...f, name: null, tierName: null })),
        ],
        upcoming,
      };
    },

    async calendar(from: string, to: string) {
      const [days, blocks] = await Promise.all([
        repo.calendarDays(from, to, clock.now().toISOString()),
        repo.calendarBlocks(from, to),
      ]);
      return { from, to, days, blocks };
    },

    /** Only what the Home tab counts: asked on every screen change, so it stays small. */
    async waiting() {
      const [waiting, refundsOwed, requests] = await Promise.all([
        repo.waiting(),
        repo.refundsOwed(),
        repo.requests(),
      ]);
      return { waiting, refundsOwed, requests };
    },

    async revenue(year: number) {
      const months = financialYearMonths(year);
      const first = `${months[0]}-01`;
      const last = monthRange(months[11]!).last;
      const [received, refunded] = await Promise.all([
        repo.receivedByMonth(first, last),
        repo.refundedByMonth(first, last),
      ]);
      const at = (rows: { month: string; n: number }[], m: string) => rows.find((r) => r.month === m)?.n ?? 0;
      return {
        year,
        months: months.map((month) => ({
          month,
          received: at(received, month),
          refunded: at(refunded, month),
        })),
      };
    },
  };
}
