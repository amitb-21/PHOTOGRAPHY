import { addDays, todayIST } from '@studio/booking-core';
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, book, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';
import { DAILY_CRON, runScheduled } from '../../cron';
import { completePast } from './completion';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('75.3.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});

const status = async (id: string) =>
  (await env.DB.prepare('SELECT status FROM bookings WHERE id = ?').bind(id).first<{ status: string }>())!
    .status;
const confirmed = async (pkg: string, date: string) => {
  const s = await submitted(pkg, date);
  await api('POST', `/payments/${s.paymentId}/verify`);
  return s.bookingId;
};
/** Noon in India on a given day. */
const noonOn = (d: string) => new Date(`${d}T06:30:00Z`);

describe('completed bookings', () => {
  it('marks a confirmed booking the day after its last event day, not on the day', async () => {
    const { pkg } = await shop(cookie);
    const one = await confirmed(pkg, day(120));
    const two = await confirmed(pkg, day(123));
    const made = await j(await book(pkg, [day(120)])); // only held

    await completePast(env.DB, noonOn(day(120)));
    expect(await status(one)).toBe('confirmed');
    // one minute past midnight in India is already the next day
    await completePast(env.DB, new Date(`${day(120)}T18:31:00Z`));
    expect(await status(one)).toBe('completed');
    expect(await status(two)).toBe('confirmed');
    const held = await env.DB.prepare('SELECT status FROM bookings WHERE code = ?')
      .bind(made.code)
      .first<{ status: string }>();
    expect(held!.status).not.toBe('completed');
  });

  it('the daily job does it', async () => {
    const { pkg } = await shop(cookie);
    const id = await confirmed(pkg, day(125));
    // the booking's day is moved into the past, as if time had gone by
    await env.DB.prepare('UPDATE booking_days SET date = ? WHERE booking_id = ?')
      .bind(addDays(todayIST(), -1), id)
      .run();
    await runScheduled(DAILY_CRON, env);
    expect(await status(id)).toBe('completed');
  });

  const moveDay = (id: string, from: string, to: string) =>
    env.DB.prepare('UPDATE booking_days SET date = ? WHERE booking_id = ? AND date = ?')
      .bind(to, id, from)
      .run();

  it('the owner cannot mark it completed before the last event day', async () => {
    const { pkg } = await shop(cookie);
    const id = await confirmed(pkg, day(140));
    const early = await api('POST', `/bookings/${id}/complete`);
    expect(early.status).toBe(409);
    expect((await j(early)).error.code).toBe('BOOKINGS_TOO_EARLY');
    // tomorrow is still too early; today (India) is the first day it is allowed
    await moveDay(id, day(140), addDays(todayIST(), 1));
    expect((await api('POST', `/bookings/${id}/complete`)).status).toBe(409);
    expect(await status(id)).toBe('confirmed');
    await moveDay(id, addDays(todayIST(), 1), todayIST());
    expect((await api('POST', `/bookings/${id}/complete`)).status).toBe(200);
    expect(await status(id)).toBe('completed');
  });

  it('the owner can mark a confirmed booking completed, and only that', async () => {
    const { pkg } = await shop(cookie);
    const id = await confirmed(pkg, day(127));
    await moveDay(id, day(127), addDays(todayIST(), -1));
    expect((await api('POST', `/bookings/${id}/complete`)).status).toBe(200);
    expect(await status(id)).toBe('completed');
    expect((await api('POST', `/bookings/${id}/complete`)).status).toBe(409);
    const held = await submitted(pkg, day(128));
    expect((await api('POST', `/bookings/${held.bookingId}/complete`)).status).toBe(409);
    expect((await api('POST', '/bookings/nope/complete')).status).toBe(404);
    expect((await call(`/api/admin/bookings/${id}/complete`, { method: 'POST' })).status).toBe(401);
  });
});
