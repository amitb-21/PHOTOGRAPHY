import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { login } from '../../../test/helpers';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('74.253.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});

const detail = async (id: string) => j(await api('GET', `/bookings/${id}`));
const teamsOf = async (tier: string) =>
  (
    await env.DB.prepare('SELECT id FROM teams WHERE tier_id = ? ORDER BY name')
      .bind(tier)
      .all<{ id: string }>()
  ).results.map((x) => x.id);
const confirmed = async (pkg: string, date: string) => {
  const s = await submitted(pkg, date);
  expect((await api('POST', `/payments/${s.paymentId}/verify`)).status).toBe(200);
  return s.bookingId;
};

describe('teams on booked days', () => {
  it('fills the team when exactly one is free, and the owner can take it off', async () => {
    const { tier, pkg } = await shop(cookie, 1);
    const [only] = await teamsOf(tier);
    const id = await confirmed(pkg, day(70));
    const d = (await detail(id)).days[0];
    expect(d.teamId).toBe(only);
    expect(d.teams).toEqual([expect.objectContaining({ id: only, busy: false })]);

    expect((await api('PATCH', `/booking-days/${d.id}`, { teamId: null })).status).toBe(200);
    expect((await detail(id)).days[0].teamId).toBeNull();
  });

  it('leaves it empty with two free teams; once one is taken the other is filled in', async () => {
    const { tier, pkg } = await shop(cookie, 2);
    const [a, b] = await teamsOf(tier);
    const first = await confirmed(pkg, day(71));
    const d1 = (await detail(first)).days[0];
    expect(d1.teamId).toBeNull();
    expect((await api('PATCH', `/booking-days/${d1.id}`, { teamId: a })).status).toBe(200);

    const second = await confirmed(pkg, day(71));
    expect((await detail(second)).days[0].teamId).toBe(b);
  });

  it('never puts one team on two bookings of a date, nor a team of another tier', async () => {
    const { tier, pkg } = await shop(cookie, 2);
    const [a] = await teamsOf(tier);
    const other = await shop(cookie, 1);
    const [foreign] = await teamsOf(other.tier);
    const one = (await detail(await confirmed(pkg, day(72)))).days[0];
    const twoId = await confirmed(pkg, day(72));
    const two = (await detail(twoId)).days[0];

    const both = await Promise.all([
      api('PATCH', `/booking-days/${one.id}`, { teamId: a }),
      api('PATCH', `/booking-days/${two.id}`, { teamId: a }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await api('PATCH', `/booking-days/${two.id}`, { teamId: foreign })).status).toBe(400);
    expect((await api('PATCH', '/booking-days/nope', { teamId: a })).status).toBe(404);
  });

  it('refuses a team on a day that is only on hold, and frees the team when a booking is cancelled', async () => {
    const { tier, pkg } = await shop(cookie, 1);
    const [only] = await teamsOf(tier);
    const held = await submitted(pkg, day(73));
    const h = (await detail(held.bookingId)).days[0];
    expect((await api('PATCH', `/booking-days/${h.id}`, { teamId: only })).status).toBe(409);

    await api('POST', `/payments/${held.paymentId}/verify`);
    await api('POST', `/bookings/${held.bookingId}/cancel`, { refundAmount: 0 });
    const next = await confirmed(pkg, day(73));
    expect((await detail(next)).days[0].teamId).toBe(only);
  });
});
