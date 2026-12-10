import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, book, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('75.2.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});

const idOf = async (code: string) =>
  (await env.DB.prepare('SELECT id FROM bookings WHERE code = ?').bind(code).first<{ id: string }>())!.id;
const cash = (id: string, amount: number, paidOn: string) =>
  api('POST', `/bookings/${id}/cash`, { amount, paidOn, note: '' });

describe('bookings list filters', () => {
  it('filters by payment status the way the booking page words it, and by event dates', async () => {
    const { pkg } = await shop(cookie, 5);
    const make = async (n: number) => idOf((await j(await book(pkg, [day(n)]))).code);
    const unpaid = await make(110);
    const partly = await make(111);
    const advance = await make(112);
    const full = await make(113);
    await cash(partly, 10_000_00, day(0));
    await cash(advance, 25_000_00, day(0));
    await cash(full, 100_000_00, day(0));

    const list = async (qs: string) =>
      (await j(await api('GET', `/bookings?limit=100&from=${day(110)}&to=${day(113)}${qs}`))).items as {
        id: string;
        paymentStatus: string;
      }[];
    expect((await list('')).map((b) => b.id).sort()).toEqual([unpaid, partly, advance, full].sort());
    for (const [status, id] of [
      ['unpaid', unpaid],
      ['partly_paid', partly],
      ['advance_paid', advance],
      ['fully_paid', full],
    ]) {
      const rows = await list(`&payment=${status}`);
      expect(rows.map((b) => b.id)).toEqual([id]);
      expect(rows[0]!.paymentStatus).toBe(status);
    }
    expect((await j(await api('GET', `/bookings?from=${day(114)}&to=${day(114)}`))).total).toBe(0);
    expect((await api('GET', '/bookings?from=notaday')).status).toBe(400);
  });
});

describe('payments ledger', () => {
  it('lists money by the day it arrived, with a total, and pages', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, day(115));
    await cash(await idOf((await j(await book(pkg, [day(116)]))).code), 5_000_00, '2018-06-10');
    await cash(await idOf((await j(await book(pkg, [day(117)]))).code), 7_000_00, '2018-06-12');

    const june = await j(await api('GET', '/payments?status=verified&from=2018-06-01&to=2018-06-30'));
    expect(june.total).toBe(2);
    expect(june.amount).toBe(12_000_00);
    expect(june.items.map((p: { on: string }) => p.on)).toEqual(['2018-06-12', '2018-06-10']);
    expect(june.items[0]).toMatchObject({ method: 'cash', receiptNumber: expect.any(String) });

    const page2 = await j(await api('GET', '/payments?from=2018-06-01&to=2018-06-30&limit=1&offset=1'));
    expect(page2.items).toHaveLength(1);
    expect(page2.total).toBe(2);

    const waiting = await j(await api('GET', '/payments?status=submitted&limit=200'));
    expect(waiting.items.map((p: { id: string }) => p.id)).toContain(s.paymentId);
    expect((await api('GET', '/payments?to=2018-13-01')).status).toBe(400);
    expect((await call('/api/admin/payments')).status).toBe(401);
  });
});
