import { beforeAll, describe, expect, it, vi } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted, utr } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';
import { outbox } from '../../lib/email';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('74.255.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});

const remind = (id: string) => api('POST', `/bookings/${id}/balance-reminder`);

describe('asking for the balance', () => {
  it('emails the amount still due with the booking link, only when there is something to ask for', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, day(100));
    expect((await remind(s.bookingId)).status).toBe(409); // nothing confirmed yet
    await api('POST', `/payments/${s.paymentId}/verify`);

    const mails = outbox.length;
    const res = await remind(s.bookingId);
    expect(res.status).toBe(200);
    expect((await j(res)).balance).toBe(75_000_00);
    await vi.waitFor(() => {
      const m = outbox.slice(mails).find((x) => x.subject.startsWith('Balance for your booking'));
      expect(m?.text).toContain('75,000');
      expect(m?.text).toContain(`/booking/?c=${s.code}`);
    });

    await api('POST', `/bookings/${s.bookingId}/cash`, { amount: 75_000_00, paidOn: day(0), note: '' });
    expect((await remind(s.bookingId)).status).toBe(409);
    expect((await remind('nope')).status).toBe(404);
    expect(
      (await call(`/api/admin/bookings/${s.bookingId}/balance-reminder`, { method: 'POST' })).status,
    ).toBe(401);
  });

  it('a completed booking can still pay its balance, and stays completed', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, day(101));
    await api('POST', `/payments/${s.paymentId}/verify`);
    const { env } = await import('cloudflare:test');
    await env.DB.prepare("UPDATE bookings SET status = 'completed' WHERE id = ?").bind(s.bookingId).run();

    expect((await remind(s.bookingId)).status).toBe(200);
    const paid = await call(`/api/bookings/${s.code}/payments`, {
      method: 'POST',
      json: { utr: utr() },
      ip: '74.255.1.1',
    });
    expect(paid.status).toBe(201);
    expect((await remind(s.bookingId)).status).toBe(409); // waiting to be checked
    const { paymentId } = await j(paid);
    expect((await api('POST', `/payments/${paymentId}/verify`)).status).toBe(200);
    expect((await j(await api('GET', `/bookings/${s.bookingId}`))).status).toBe('completed');
  });
});
