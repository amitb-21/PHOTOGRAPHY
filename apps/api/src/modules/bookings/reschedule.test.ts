import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { adminApi, book, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { login } from '../../../test/helpers';
import { outbox } from '../../lib/email';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('74.254.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});

const detail = async (id: string) => j(await api('GET', `/bookings/${id}`));
const dates = async (id: string) => (await detail(id)).days.map((d: { date: string }) => d.date);
const move = (id: string, to: string[], extra: Record<string, unknown> = {}) =>
  api('POST', `/bookings/${id}/reschedule`, { days: to.map((date) => ({ date })), ...extra });
const confirmed = async (pkg: string, date: string) => {
  const s = await submitted(pkg, date);
  expect((await api('POST', `/payments/${s.paymentId}/verify`)).status).toBe(200);
  return s;
};

describe('the owner moves a booking', () => {
  it('releases the old date, keeps the money, logs both dates and emails the customer', async () => {
    const { pkg } = await shop(cookie, 1);
    const { bookingId } = await confirmed(pkg, day(80));
    const before = await detail(bookingId);
    const mails = outbox.length;

    expect((await move(bookingId, [day(81)], { reason: 'Hall changed' })).status).toBe(200);

    const after = await detail(bookingId);
    expect(await dates(bookingId)).toEqual([day(81)]);
    expect(after.days[0]).toMatchObject({ state: 'confirmed', hours: before.days[0].hours });
    expect(after.days[0].teamId).toBeTruthy(); // the only team, filled in again
    expect(after.total).toBe(before.total);
    expect(after.payments).toHaveLength(before.payments.length);
    expect(after.changes.at(-1)).toMatchObject({
      kind: 'dates',
      before: { dates: [day(80)] },
      after: { dates: [day(81)] },
      reason: 'Hall changed',
    });
    // the old date is free again
    expect((await book(pkg, [day(80)])).status).toBe(201);
    await vi.waitFor(() =>
      expect(outbox.slice(mails).some((m) => m.subject.startsWith('Your new dates'))).toBe(true),
    );
  });

  it('refuses a full or closed date and changes nothing', async () => {
    const { tier, pkg } = await shop(cookie, 1);
    const { bookingId } = await confirmed(pkg, day(83));
    await confirmed(pkg, day(84));
    await api('POST', '/date-blocks', { tierId: tier, date: day(85), reason: '', maxBookings: null });

    for (const to of [day(84), day(85)]) {
      const res = await move(bookingId, [to]);
      expect(res.status).toBe(409);
      expect((await j(res)).error.code).toBe('BOOKINGS_SLOT_TAKEN');
    }
    expect(await dates(bookingId)).toEqual([day(83)]);
    expect((await detail(bookingId)).changes.filter((c: { kind: string }) => c.kind === 'dates')).toEqual([]);
    expect((await book(pkg, [day(83)])).status).toBe(409); // still ours
  });

  it('two moves to the last free date: one wins, the other stays where it was', async () => {
    const { pkg } = await shop(cookie, 1);
    const a = await confirmed(pkg, day(86));
    const b = await confirmed(pkg, day(87));
    const res = await Promise.all([move(a.bookingId, [day(88)]), move(b.bookingId, [day(88)])]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    const both = [await dates(a.bookingId), await dates(b.bookingId)].flat().sort();
    expect(both).toContain(day(88));
    expect(both.filter((d) => d === day(88))).toHaveLength(1);
    expect(both).toHaveLength(2);
  });

  it('moves several days at once, keeping one of them, and wants the same number of days', async () => {
    const { pkg } = await shop(cookie, 1);
    const made = await j(await book(pkg, [day(90), day(91)]));
    const id = (await env.DB.prepare('SELECT id FROM bookings WHERE code = ?')
      .bind(made.code)
      .first<{ id: string }>())!.id;
    expect((await move(id, [day(92)])).status).toBe(400);
    expect((await move(id, [day(92), day(92)])).status).toBe(400);
    expect((await move(id, [day(90), day(91)])).status).toBe(400);
    expect((await move(id, [day(-3), day(91)])).status).toBe(400);
    expect((await move(id, [day(91), day(92)])).status).toBe(200);
    expect(await dates(id)).toEqual([day(91), day(92)]);
    expect((await detail(id)).days[0].state).toBe('held');
  });

  it('refund percentage follows the NEW first date after a move (tiers stay frozen)', async () => {
    const { pkg } = await shop(cookie, 2);
    // 30 to 59 days ahead: half back; 60 days or more: all back (25,000 was paid)
    const stays = await confirmed(pkg, day(40));
    const moved = await confirmed(pkg, day(40));
    expect((await move(moved.bookingId, [day(95)])).status).toBe(200);

    const cancel = async (id: string) => j(await api('POST', `/bookings/${id}/cancel`, { refundAmount: 0 }));
    expect((await cancel(stays.bookingId)).suggested).toBe(12_500_00);
    expect((await cancel(moved.bookingId)).suggested).toBe(25_000_00);
  });

  it('answers the customer request it came from, once; a cancelled booking cannot move', async () => {
    const { pkg } = await shop(cookie, 1);
    const { bookingId } = await confirmed(pkg, day(97));
    await env.DB.prepare(
      "INSERT INTO reschedule_requests (id, booking_id, proposed_days) VALUES ('rq1', ?, ?)",
    )
      .bind(bookingId, JSON.stringify([{ date: day(98), label: '' }]))
      .run();
    expect((await move(bookingId, [day(98)], { requestId: 'rq1' })).status).toBe(200);
    expect((await detail(bookingId)).reschedules[0].status).toBe('accepted');
    expect((await move(bookingId, [day(99)], { requestId: 'rq1' })).status).toBe(409);

    await api('POST', `/bookings/${bookingId}/cancel`, { refundAmount: 0 });
    expect((await move(bookingId, [day(99)])).status).toBe(409);
  });
});
