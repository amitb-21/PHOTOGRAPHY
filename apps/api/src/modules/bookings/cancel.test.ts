import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, book, day, ip, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('73.250.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});
let dayN = 0;
const near = () => day(40 + ++dayN); // 30–60 days: 50 %
const far = () => day(150 + ++dayN); // over 60 days: 100 %
const rowOf = <T = any>(sql: string, ...b: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...b)
    .first<T>();
const view = async (code: string) => j(await call(`/api/bookings/${code}`, { ip: ip() }));
/** The phone the customer gave when booking (stored in its normal form). */
const phoneOf = async (code: string) =>
  (await rowOf<{ phone: string }>(
    'SELECT c.phone FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE b.code = ?',
    code,
  ))!.phone;
const cancelAsk = async (code: string, reason = 'Plans changed', phone?: string) =>
  call(`/api/bookings/${code}/cancel`, {
    method: 'POST',
    json: { reason, phone: phone ?? (await phoneOf(code)) },
    ip: ip(),
  });
/** A confirmed booking: submitted, then marked received by the owner (25 000 paid of 1 00 000). */
async function confirmed(pkg: string, date: string) {
  const s = await submitted(pkg, date);
  expect((await api('POST', `/payments/${s.paymentId}/verify`)).status).toBe(200);
  return s;
}
const dayStates = async (id: string) =>
  (
    await env.DB.prepare('SELECT state FROM booking_days WHERE booking_id = ?')
      .bind(id)
      .all<{ state: string }>()
  ).results.map((r) => r.state);

describe('the customer cancels', () => {
  it('before paying: cancelled at once and the date is free for the next customer', async () => {
    const { pkg } = await shop(cookie, 1);
    const date = near();
    const b = await j(await book(pkg, [date]));
    expect((await book(pkg, [date])).status).toBe(409); // the only team is held
    const res = await cancelAsk(b.code);
    expect(res.status).toBe(200);
    expect(await j(res)).toEqual({ status: 'cancelled' });
    expect((await view(b.code)).status).toBe('cancelled');
    expect((await book(pkg, [date])).status).toBe(201);
    expect((await cancelAsk(b.code)).status).toBe(409); // already cancelled
  });

  it('needs a reason', async () => {
    const { pkg } = await shop(cookie);
    const b = await j(await book(pkg, [near()]));
    expect((await cancelAsk(b.code, 'x')).status).toBe(400);
  });

  it('with a payment in: a request, the date stays held, the page shows what the policy would give back', async () => {
    const { pkg } = await shop(cookie, 1);
    const date = near();
    const s = await confirmed(pkg, date);
    const before = await view(s.code);
    expect(before.canCancel).toBe(true);
    expect(before.refundPreview).toMatchObject({ pct: 50, amount: 12_500_00 });
    expect(await j(await cancelAsk(s.code, 'Family emergency'))).toEqual({
      status: 'cancellation_requested',
    });
    const after = await view(s.code);
    expect(after).toMatchObject({ status: 'cancellation_requested', canCancel: false });
    expect(after.cancellation.reason).toBe('Family emergency');
    expect(await dayStates(s.bookingId)).toEqual(['confirmed']);
    expect(await rowOf('SELECT COUNT(*) AS n FROM refunds WHERE booking_id = ?', s.bookingId)).toEqual({
      n: 0,
    });
    expect((await book(pkg, [date])).status).toBe(409);
  });

  it('refund tier follows the days left, from the tiers frozen on the booking', async () => {
    const { pkg } = await shop(cookie);
    const s = await confirmed(pkg, far());
    expect((await view(s.code)).refundPreview).toMatchObject({ pct: 100, amount: 25_000_00 });
    // the owner edits the policy later: this booking keeps its own tiers
    await api('PUT', '/payment-settings', {
      ...(await j(await api('GET', '/payment-settings'))),
      refundPolicy: [{ minDays: 0, pct: 0 }],
    });
    expect((await view(s.code)).refundPreview).toMatchObject({ pct: 100 });
    await setupSettings(cookie); // put the shared settings back for the other tests
  });
});

describe('the owner decides a cancellation', () => {
  it('approve with the suggestion: cancelled, days released, a pending refund; then paid with a numbered note', async () => {
    const { pkg } = await shop(cookie, 1);
    const date = near();
    const s = await confirmed(pkg, date);
    await cancelAsk(s.code);
    const q = await j(await api('GET', '/cancellation-requests'));
    const item = q.items.find((i: any) => i.code === s.code);
    expect(item.suggestion).toMatchObject({
      pct: 50,
      amount: 12_500_00,
      paid: 25_000_00,
      refundable: 25_000_00,
    });
    const res = await api('POST', `/bookings/${s.bookingId}/cancel`, {});
    expect(await j(res)).toMatchObject({ status: 'cancelled', refund: 12_500_00, suggested: 12_500_00 });
    expect(await dayStates(s.bookingId)).toEqual(['released']);
    expect((await book(pkg, [date])).status).toBe(201); // free at once
    const refunds = await j(await api('GET', '/refunds?status=pending'));
    const r = refunds.items.find((x: any) => x.code === s.code);
    expect(r).toMatchObject({
      amount: 12_500_00,
      suggestedAmount: 12_500_00,
      status: 'pending',
      number: null,
    });

    const paid = await api('POST', `/refunds/${r.id}/paid`, {
      method: 'upi',
      utr: '123456789012',
      paidOn: day(0),
      note: '',
    });
    expect(paid.status).toBe(200);
    expect((await j(paid)).number).toMatch(/^RN\/\d\d-\d\d\/\d{4}$/);
    expect(
      (await api('POST', `/refunds/${r.id}/paid`, { method: 'upi', utr: '1', paidOn: day(0) })).status,
    ).toBe(409);
    expect((await view(s.code)).refunds[0]).toMatchObject({
      status: 'refunded',
      number: expect.stringMatching(/^RN\//),
    });
  });

  it('refund notes are consecutive, in their own series', async () => {
    const { pkg } = await shop(cookie, 3);
    const nums: number[] = [];
    for (let i = 0; i < 2; i++) {
      const s = await confirmed(pkg, near());
      await api('POST', `/bookings/${s.bookingId}/cancel`, { refundAmount: 1_000_00 });
      const r = (await j(await api('GET', '/refunds?status=pending'))).items.find(
        (x: any) => x.code === s.code,
      );
      const n = (
        await j(await api('POST', `/refunds/${r.id}/paid`, { method: 'bank', utr: 'U' + i, paidOn: day(0) }))
      ).number;
      nums.push(Number(n.split('/')[2]));
    }
    expect(nums[1]).toBe(nums[0]! + 1);
  });

  it('change the amount, within what was paid; 0 makes no refund record; too much is refused', async () => {
    const { pkg } = await shop(cookie, 3);
    const a = await confirmed(pkg, near());
    expect((await api('POST', `/bookings/${a.bookingId}/cancel`, { refundAmount: 25_000_01 })).status).toBe(
      400,
    );
    expect((await view(a.code)).status).toBe('confirmed'); // nothing changed
    expect(
      await j(await api('POST', `/bookings/${a.bookingId}/cancel`, { refundAmount: 20_000_00 })),
    ).toMatchObject({ refund: 20_000_00, suggested: 12_500_00 });
    expect(
      await rowOf('SELECT amount, suggested_amount AS s FROM refunds WHERE booking_id = ?', a.bookingId),
    ).toEqual({ amount: 20_000_00, s: 12_500_00 });
    const b = await confirmed(pkg, near());
    await api('POST', `/bookings/${b.bookingId}/cancel`, { refundAmount: 0 });
    expect(await rowOf('SELECT COUNT(*) AS n FROM refunds WHERE booking_id = ?', b.bookingId)).toEqual({
      n: 0,
    });
  });

  it('decline puts the booking back as it was', async () => {
    const { pkg } = await shop(cookie);
    const s = await confirmed(pkg, near());
    await cancelAsk(s.code);
    expect(await j(await api('POST', `/bookings/${s.bookingId}/cancel/decline`, {}))).toEqual({
      status: 'confirmed',
    });
    expect(await view(s.code)).toMatchObject({ status: 'confirmed', canCancel: true, cancellation: null });
    expect((await api('POST', `/bookings/${s.bookingId}/cancel/decline`, {})).status).toBe(409);
  });

  it('cancelling directly works on a confirmed booking, and is refused while a payment waits to be checked', async () => {
    const { pkg } = await shop(cookie);
    const w = await submitted(pkg, near());
    expect((await api('POST', `/bookings/${w.bookingId}/cancel`, {})).status).toBe(409);
    expect((await view(w.code)).status).toBe('payment_submitted');
    await api('POST', `/payments/${w.paymentId}/verify`);
    expect(
      await j(
        await api('POST', `/bookings/${w.bookingId}/cancel`, { reason: 'Agreed on a call', refundAmount: 0 }),
      ),
    ).toMatchObject({ status: 'cancelled' });
    expect((await api('POST', `/bookings/${w.bookingId}/cancel`, {})).status).toBe(409); // already cancelled
  });

  it('refunds already promised are not refunded twice', async () => {
    const { pkg } = await shop(cookie);
    const s = await confirmed(pkg, near());
    await api('POST', `/bookings/${s.bookingId}/cancel`, { refundAmount: 25_000_00 });
    // the booking is cancelled, so a second approval is refused, and the refund total stays at what was paid
    expect((await api('POST', `/bookings/${s.bookingId}/cancel`, { refundAmount: 1_00 })).status).toBe(409);
    expect(await rowOf('SELECT SUM(amount) AS n FROM refunds WHERE booking_id = ?', s.bookingId)).toEqual({
      n: 25_000_00,
    });
  });

  it('the owner needs a session', async () => {
    for (const [m, p] of [
      ['GET', '/cancellation-requests'],
      ['GET', '/refunds'],
      ['GET', '/reschedule-requests'],
    ])
      expect((await call(`/api/admin${p}`, { method: m })).status).toBe(401);
  });
});

describe('the customer asks for new dates', () => {
  const ask = async (code: string, days: { date: string }[], note = '', phone?: string) =>
    call(`/api/bookings/${code}/reschedule-requests`, {
      method: 'POST',
      json: { days, note, phone: phone ?? (await phoneOf(code)) },
      ip: ip(),
    });

  it('is stored, once; the owner sees it and can decline; nothing moves', async () => {
    const { pkg } = await shop(cookie);
    const date = near();
    const s = await confirmed(pkg, date);
    const want = day(120 + ++dayN);
    expect((await ask(s.code, [{ date: want }], 'Venue changed')).status).toBe(201);
    expect((await ask(s.code, [{ date: want }])).status).toBe(409); // one open request
    expect((await view(s.code)).reschedule).toMatchObject({ days: [{ date: want }] });
    expect(await dayStates(s.bookingId)).toEqual(['confirmed']);
    const list = await j(await api('GET', '/reschedule-requests'));
    const q = list.items.find((i: any) => i.code === s.code);
    expect(q).toMatchObject({ note: 'Venue changed', days: [{ date: want }], firstDate: date });
    expect((await api('POST', `/reschedule-requests/${q.id}/decline`, {})).status).toBe(200);
    expect((await api('POST', `/reschedule-requests/${q.id}/decline`, {})).status).toBe(409);
    expect((await ask(s.code, [{ date: want }])).status).toBe(201); // may ask again
  });

  it('only for a paid booking, and only for dates that can be booked', async () => {
    const { pkg } = await shop(cookie);
    const b = await j(await book(pkg, [near()]));
    expect((await ask(b.code, [{ date: day(100) }])).status).toBe(409); // not paid yet
    const s = await confirmed(pkg, near());
    expect((await ask(s.code, [{ date: day(2000) }])).status).toBe(400);
    expect((await ask(s.code, [])).status).toBe(400);
  });
});

describe('a forwarded link is not enough: the phone number is the second key', () => {
  it('accepts the number in any common form, and refuses a wrong or missing one with a generic 403', async () => {
    const { pkg } = await shop(cookie);
    const b = await j(await book(pkg, [near()]));
    const phone = await phoneOf(b.code);
    const wrong = await cancelAsk(b.code, 'Plans changed', '9000000000');
    expect(wrong.status).toBe(403);
    const body = await j(wrong);
    expect(JSON.stringify(body)).not.toContain(phone.slice(-4)); // says nothing about the real number
    expect(
      (
        await call(`/api/bookings/${b.code}/cancel`, {
          method: 'POST',
          json: { reason: 'Plans changed' },
          ip: ip(),
        })
      ).status,
    ).toBe(400);
    expect((await view(b.code)).status).toBe('pending_payment'); // nothing changed
    expect(
      (await cancelAsk(b.code, 'Plans changed', '+91 ' + phone.slice(-10).replace(/(\d{5})(\d{5})/, '$1 $2')))
        .status,
    ).toBe(200);
  });

  it('the same for new dates', async () => {
    const { pkg } = await shop(cookie);
    const s = await confirmed(pkg, near());
    const r = await call(`/api/bookings/${s.code}/reschedule-requests`, {
      method: 'POST',
      ip: ip(),
      json: { days: [{ date: day(120) }], phone: '9000000001' },
    });
    expect(r.status).toBe(403);
  });

  it('five wrong tries lock that action on that booking for an hour, even for the right number; other actions and bookings are unaffected', async () => {
    const { pkg } = await shop(cookie, 3);
    const s = await confirmed(pkg, near());
    const other = await j(await book(pkg, [near()]));
    for (let i = 0; i < 5; i++)
      expect((await cancelAsk(s.code, 'Plans changed', '900000000' + i)).status).toBe(403);
    const locked = await cancelAsk(s.code); // the right number now
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get('Retry-After'))).toBeGreaterThan(3000);
    expect((await view(s.code)).status).toBe('confirmed');
    const date = day(130 + ++dayN);
    expect(
      (
        await call(`/api/bookings/${s.code}/reschedule-requests`, {
          method: 'POST',
          ip: ip(),
          json: { days: [{ date }], phone: await phoneOf(s.code) },
        })
      ).status,
    ).toBe(201);
    expect((await cancelAsk(other.code)).status).toBe(200);
  });

  it('a payment still being checked blocks the customer, in words, and the page says so', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, near());
    const v = await view(s.code);
    expect(v).toMatchObject({
      canCancel: false,
      cancelBlocked: expect.stringMatching(/still being checked/),
    });
    const res = await cancelAsk(s.code);
    expect(res.status).toBe(409);
    expect((await j(res)).error.message).toMatch(/still being checked/);
    await api('POST', `/payments/${s.paymentId}/verify`);
    expect((await view(s.code)).canCancel).toBe(true);
  });
});

describe('receipt and refund-note data for the PDFs', () => {
  it('the customer and the owner get the stored receipt, and the refund note once paid', async () => {
    const { pkg } = await shop(cookie);
    const s = await confirmed(pkg, near());
    const docs = await j(await call(`/api/bookings/${s.code}/documents`, { ip: ip() }));
    expect(docs.receipts).toHaveLength(1);
    expect(docs.receipts[0]).toMatchObject({
      number: expect.stringMatching(/^AS\//),
      total: 100_000_00,
      paidToDate: 25_000_00,
      balance: 75_000_00,
      booking: { code: s.code },
    });
    expect(docs.refundNotes).toEqual([]);
    await api('POST', `/bookings/${s.bookingId}/cancel`, { refundAmount: 5_000_00 });
    const r = (await j(await api('GET', '/refunds?status=pending'))).items.find(
      (x: any) => x.code === s.code,
    );
    expect((await j(await call(`/api/bookings/${s.code}/documents`, { ip: ip() }))).refundNotes).toEqual([]); // not paid yet
    await api('POST', `/refunds/${r.id}/paid`, { method: 'upi', utr: 'UTR1', paidOn: day(0) });
    const after = await j(await api('GET', `/bookings/${s.bookingId}/documents`));
    expect(after.refundNotes[0]).toMatchObject({
      amount: 5_000_00,
      code: s.code,
      studio: { name: expect.any(String) },
    });
    expect((await call(`/api/admin/bookings/${s.bookingId}/documents`)).status).toBe(401);
    expect((await call('/api/bookings/AS-NOPE2345/documents', { ip: ip() })).status).toBe(404);
  });
});
