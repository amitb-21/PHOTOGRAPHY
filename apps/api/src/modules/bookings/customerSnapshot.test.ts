/** Name and email belong to the booking, frozen at creation like its price (DECISIONS #19). */
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, book, day, j, phoneNo, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';
import { outbox } from '../../lib/email';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('74.251.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});
let dayN = 0;
const near = () => day(200 + ++dayN);

const get = async (path: string, ip: string) => j(await call(path, { ip }));

describe('one phone, two bookings under different names', () => {
  it('each booking keeps its own name and email everywhere; the customer row holds the latest', async () => {
    const { pkg } = await shop(cookie);
    const phone = phoneNo();
    const make = async (name: string, email: string) => {
      const res = await book(pkg, [near()], { customer: { name, phone, email } });
      expect(res.status).toBe(201);
      return (await j<{ code: string }>(res)).code;
    };
    const first = await make('Asha Rao', 'asha.first@example.com');
    const second = await make('Bina Das', 'bina.second@example.com');

    const rows = await env.DB.prepare('SELECT name, email FROM customers WHERE phone = ?').bind(phone).all();
    expect(rows.results).toEqual([{ name: 'Bina Das', email: 'bina.second@example.com' }]);

    // paid and checked after the second booking changed the customer row
    const from = outbox.length;
    for (const [i, [code, name, email]] of [
      [first, 'Asha Rao', 'asha.first@example.com'],
      [second, 'Bina Das', 'bina.second@example.com'],
    ].entries()) {
      const bookingId = (await env.DB.prepare('SELECT id FROM bookings WHERE code = ?')
        .bind(code)
        .first<{ id: string }>())!.id;
      await api('POST', `/bookings/${bookingId}/cash`, { amount: 25_000_00, paidOn: day(0), note: '' });

      const docs = await get(`/api/bookings/${code}/documents`, `74.251.1.${i + 1}`);
      expect(docs.receipts[0].booking.customerName).toBe(name);
      const view = await get(`/api/bookings/${code}`, `74.251.2.${i + 1}`);
      expect(view.customer.name).toBe(name);
      const detail = await j(await api('GET', `/bookings/${bookingId}`));
      expect(detail.customer).toMatchObject({ name, email });
      const mine = outbox.slice(from).filter((m) => m.to === email);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((m) => m.text.startsWith(`Hello ${name},`))).toBe(true);
    }

    // the admin search finds a booking by the name it was made under
    const found = await j(await api('GET', '/bookings?q=Asha%20Rao'));
    expect(JSON.stringify(found)).toContain(first);
    expect(JSON.stringify(found)).not.toContain(second);
  });

  it('a refund note shows the name of its own booking', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, near());
    await api('POST', `/payments/${s.paymentId}/verify`);
    const { phone } = (await env.DB.prepare(
      'SELECT c.phone FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE b.id = ?',
    )
      .bind(s.bookingId)
      .first<{ phone: string }>())!;
    // the same person books again under another name
    await book(pkg, [near()], { customer: { name: 'Someone Else', phone, email: 'else@example.com' } });

    await api('POST', `/bookings/${s.bookingId}/cancel`, { reason: 'Plans changed', refundAmount: 1000_00 });
    const refundId = (await env.DB.prepare('SELECT id FROM refunds WHERE booking_id = ?')
      .bind(s.bookingId)
      .first<{ id: string }>())!.id;
    await api('POST', `/refunds/${refundId}/paid`, { method: 'upi', utr: '123456789012', paidOn: day(0) });

    const docs = await get(`/api/bookings/${s.code}/documents`, '74.251.3.1');
    expect(docs.refundNotes[0].customerName).toBe('Asha Rao');
  });
});
