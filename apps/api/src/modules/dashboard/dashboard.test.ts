import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, book, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('74.252.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});

const summary = async (month?: string) => j(await api('GET', `/summary${month ? `?month=${month}` : ''}`));
/** A month far enough ahead that no other test books in it. */
const monthAhead = day(430).slice(0, 7);
const dayIn = (n: number) => `${monthAhead}-${String(n).padStart(2, '0')}`;
const bookingId = async (code: string) =>
  (await env.DB.prepare('SELECT id FROM bookings WHERE code = ?').bind(code).first<{ id: string }>())!.id;

describe('dashboard figures', () => {
  it('counts confirmed business in the month of the first event, and money in the month it arrived', async () => {
    const { pkg } = await shop(cookie);
    const thisMonth = day(0).slice(0, 7);
    const before = await summary(monthAhead);
    const nowBefore = await summary(thisMonth);

    // confirmed: 1,00,000 over two days, 25,000 advance checked
    const s = await submitted(pkg, dayIn(10));
    await api('POST', `/payments/${s.paymentId}/verify`);
    // only held: must not count as business
    await book(pkg, [dayIn(11)]);

    const m = await summary(monthAhead);
    expect(m.events).toEqual({ bookings: before.events.bookings + 1, days: before.events.days + 1 });
    expect(m.bookingValue - before.bookingValue).toBe(100_000_00);
    expect(m.balanceDue - before.balanceDue).toBe(75_000_00);
    expect(m.received).toBe(before.received); // nothing arrived in that month
    expect((await summary(thisMonth)).received - nowBefore.received).toBe(25_000_00);

    const unassigned = m.teams.find((t: { teamId: string | null }) => t.teamId === null);
    expect(unassigned).toMatchObject({ days: 1, value: 100_000_00, balance: 75_000_00 });
    expect(m.upcoming.every((u: { date: string }) => u.date >= day(0))).toBe(true);
  });

  it('shows what is waiting for the owner, and refunds still owed', async () => {
    const { pkg } = await shop(cookie);
    const before = await summary();
    const s = await submitted(pkg, day(60));
    const waiting = await summary();
    const badge = await j(await api('GET', '/waiting'));
    expect(badge).toEqual({
      waiting: waiting.waiting,
      refundsOwed: waiting.refundsOwed,
      requests: waiting.requests,
    });
    expect(waiting.waiting.count).toBe(before.waiting.count + 1);
    expect(waiting.waiting.amount - before.waiting.amount).toBe(25_000_00);

    await api('POST', `/payments/${s.paymentId}/verify`);
    await api('POST', `/bookings/${s.bookingId}/cancel`, { refundAmount: 10_000_00 });
    const after = await summary();
    expect(after.waiting).toEqual(before.waiting);
    expect(after.refundsOwed.amount - before.refundsOwed.amount).toBe(10_000_00);
    expect(after.refundsOwed.count).toBe(before.refundsOwed.count + 1);
  });

  it('the calendar shows confirmed days, live holds and closed dates', async () => {
    const { tier, pkg } = await shop(cookie);
    const date = day(75);
    const s = await submitted(pkg, day(75));
    await api('POST', `/payments/${s.paymentId}/verify`);
    await book(pkg, [date]); // second team, on hold
    await api('POST', '/date-blocks', {
      tierId: tier,
      date: day(76),
      reason: 'Studio shut',
      maxBookings: null,
    });

    const cal = await j(await api('GET', `/calendar?from=${date}&to=${day(76)}`));
    expect(cal.days.map((d: { state: string }) => d.state).sort()).toEqual(['confirmed', 'held']);
    expect(cal.blocks).toEqual([
      expect.objectContaining({ date: day(76), reason: 'Studio shut', maxBookings: null }),
    ]);
    await env.DB.prepare(
      "UPDATE bookings SET hold_expires_at = '2000-01-01T00:00:00.000Z' WHERE status != 'confirmed'",
    ).run();
    const later = await j(await api('GET', `/calendar?from=${date}&to=${date}`));
    expect(later.days).toHaveLength(1);
    expect((await api('GET', `/calendar?from=${date}&to=${day(200)}`)).status).toBe(400);
  });

  it('revenue runs April to March, with money by the date it arrived', async () => {
    const { pkg } = await shop(cookie);
    const res = await j<{ code: string }>(await book(pkg, [day(62)]));
    const id = await bookingId(res.code);
    const rev = async (y: number) => j(await api('GET', `/revenue?year=${y}`));
    const before = await rev(2019);
    await api('POST', `/bookings/${id}/cash`, { amount: 25_000_00, paidOn: '2019-04-01', note: '' });
    await api('POST', `/bookings/${id}/cash`, { amount: 5_000_00, paidOn: '2020-03-31', note: '' });
    const after = await rev(2019);
    expect(after.months).toHaveLength(12);
    expect(after.months[0].month).toBe('2019-04');
    expect(after.months[0].received - before.months[0].received).toBe(25_000_00);
    expect(after.months[11]).toMatchObject({ month: '2020-03', received: 5_000_00 });
  });

  it('refuses a malformed month or year, and anyone not signed in', async () => {
    expect((await api('GET', '/summary?month=2027-13')).status).toBe(400);
    expect((await api('GET', '/revenue?year=abc')).status).toBe(400);
    expect((await call('/api/admin/summary')).status).toBe(401);
  });
});
