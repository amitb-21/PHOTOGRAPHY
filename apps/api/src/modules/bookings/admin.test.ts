import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  adminApi,
  book,
  count,
  day,
  ip,
  j,
  phoneNo,
  setupSettings,
  settings,
  shop,
  submitted,
  utr,
} from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';

let cookie = '';
let api: ReturnType<typeof adminApi>;
beforeAll(async () => {
  cookie = (await login('72.250.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
});
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const rowOf = <T = any>(sql: string, ...b: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...b)
    .first<T>();
let dayN = 0;
const nextDay = () => day(40 + ++dayN);
const publicView = async (code: string) => j(await call(`/api/bookings/${code}`, { ip: ip() }));

describe('the owner needs a session for everything', () => {
  it('answers 401 without one', async () => {
    for (const [m, p] of [
      ['GET', '/bookings'],
      ['GET', '/bookings/x'],
      ['GET', '/payments/queue'],
      ['POST', '/payments/x/verify'],
      ['POST', '/bookings/x/cash'],
      ['GET', '/quote-requests'],
      ['POST', '/bookings'],
    ] as const)
      expect((await call('/api/admin' + p, { method: m, json: m === 'POST' ? {} : undefined })).status).toBe(
        401,
      );
  });
});

describe('the verification queue', () => {
  it('lists waiting payments oldest first with how long each waited, and flags those over 24 h', async () => {
    const { pkg } = await shop(cookie);
    const fresh = await submitted(pkg, nextDay());
    const old = await submitted(pkg, nextDay());
    await env.DB.prepare('UPDATE payments SET created_at = ? WHERE id = ?')
      .bind(ago(30), old.paymentId)
      .run();
    await env.DB.prepare('UPDATE payments SET created_at = ? WHERE id = ?')
      .bind(ago(2), fresh.paymentId)
      .run();
    const items = (await j(await api('GET', '/payments/queue'))).items as any[];
    const a = items.find((i) => i.paymentId === old.paymentId);
    const b = items.find((i) => i.paymentId === fresh.paymentId);
    expect(a).toMatchObject({ stale: true, code: old.code, amount: 25_000_00, kind: 'advance' });
    expect(a.waitedMinutes).toBeGreaterThanOrEqual(30 * 60 - 1);
    expect(b).toMatchObject({ stale: false });
    expect(b.waitedMinutes).toBeLessThan(3 * 60);
    expect(items.indexOf(a)).toBeLessThan(items.indexOf(b));
  });

  it('a submitted booking is never expired, however long it waits, and leaves the queue once checked', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    await env.DB.prepare('UPDATE payments SET created_at = ? WHERE id = ?').bind(ago(100), s.paymentId).run();
    await env.DB.prepare('UPDATE bookings SET hold_expires_at = ? WHERE id = ?')
      .bind(ago(90), s.bookingId)
      .run();
    const { bookingsFromEnv } = await import('./compose');
    const { createDomainBus } = await import('../events');
    await bookingsFromEnv(env as never, createDomainBus()).expireHolds();
    expect((await rowOf('SELECT status FROM bookings WHERE id = ?', s.bookingId)).status).toBe(
      'payment_submitted',
    );
    const inQueue = async () =>
      ((await j(await api('GET', '/payments/queue'))).items as any[]).some(
        (i) => i.paymentId === s.paymentId,
      );
    expect(await inQueue()).toBe(true);
    expect((await api('POST', `/payments/${s.paymentId}/verify`)).status).toBe(200);
    expect(await inQueue()).toBe(false);
  });
});

describe('verifying a payment', () => {
  it('confirms the booking and its days and issues a numbered receipt', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    const res = await api('POST', `/payments/${s.paymentId}/verify`);
    expect(res.status).toBe(200);
    const out = await j(res);
    expect(out.receiptNumber).toMatch(/^AS\/\d\d-\d\d\/\d{4}$/);
    expect(out).toMatchObject({ documentType: 'receipt', bookingStatus: 'confirmed' });
    expect(await rowOf('SELECT status FROM payments WHERE id = ?', s.paymentId)).toMatchObject({
      status: 'verified',
    });
    expect((await rowOf('SELECT status FROM bookings WHERE id = ?', s.bookingId)).status).toBe('confirmed');
    expect(
      await count(
        "SELECT COUNT(*) AS n FROM booking_days WHERE booking_id = ? AND state = 'confirmed'",
        s.bookingId,
      ),
    ).toBe(1);
    const rc = (await rowOf('SELECT * FROM receipts WHERE payment_id = ?', s.paymentId))!;
    expect(rc).toMatchObject({
      number: out.receiptNumber,
      type: 'receipt',
      tax_amount: 0,
      taxable_amount: 25_000_00,
    });
    const snap = JSON.parse(rc.snapshot);
    expect(snap).toMatchObject({
      total: 100_000_00,
      paidToDate: 25_000_00,
      balance: 75_000_00,
      booking: { code: s.code },
    });
    expect(snap.studio.name).toBeTruthy();
    expect(await publicView(s.code)).toMatchObject({
      status: 'confirmed',
      paid: 25_000_00,
      paymentStatus: 'advance_paid',
    });
  });

  it('verifying twice, even at the same moment, gives one receipt and one 409', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    const res = await Promise.all([
      api('POST', `/payments/${s.paymentId}/verify`),
      api('POST', `/payments/${s.paymentId}/verify`),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await count('SELECT COUNT(*) AS n FROM receipts WHERE payment_id = ?', s.paymentId)).toBe(1);
    expect((await api('POST', `/payments/${s.paymentId}/verify`)).status).toBe(409);
  });

  it('receipt numbers follow one another: no repeats, no gaps, also when several are verified at once', async () => {
    const { pkg } = await shop(cookie, 6);
    const all = [];
    for (let i = 0; i < 4; i++) all.push(await submitted(pkg, nextDay()));
    const [first, ...rest] = all;
    const one = await j(await api('POST', `/payments/${first!.paymentId}/verify`));
    const many = await Promise.all(rest.map((s) => api('POST', `/payments/${s.paymentId}/verify`)));
    expect(many.map((r) => r.status)).toEqual([200, 200, 200]);
    const bodies = await Promise.all(many.map((r) => r.json()));
    const numbers = [one, ...bodies]
      .map((x: any) => Number(x.receiptNumber.split('/')[2]))
      .sort((a, b) => a - b);
    for (let i = 1; i < numbers.length; i++) expect(numbers[i]).toBe(numbers[i - 1]! + 1);
    const next = (await j(await api('GET', '/payment-settings'))).nextReceiptNumber as string;
    expect(Number(next.split('/')[2])).toBe(numbers[3]! + 1);
  });

  it('with a GSTIN set it is a tax invoice, with the GST split out of the amount', async () => {
    const { pkg } = await shop(cookie);
    await api('PUT', '/payment-settings', { ...settings, gstin: '27AAPFU0939F1ZV' });
    const s = await submitted(pkg, nextDay());
    const out = await j(await api('POST', `/payments/${s.paymentId}/verify`));
    await api('PUT', '/payment-settings', settings);
    expect(out.documentType).toBe('tax_invoice');
    const rc = (await rowOf('SELECT * FROM receipts WHERE payment_id = ?', s.paymentId))!;
    expect(rc.type).toBe('tax_invoice');
    expect(rc.taxable_amount + rc.tax_amount).toBe(25_000_00);
    expect(rc.tax_amount).toBe(Math.round((25_000_00 * 1800) / 11800));
    expect(JSON.parse(rc.snapshot).gstin).toBe('27AAPFU0939F1ZV');
  });

  it('a balance payment is verified too, and the booking stays confirmed', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    await api('POST', `/payments/${s.paymentId}/verify`);
    const bal = await j(
      await call(`/api/bookings/${s.code}/payments`, { method: 'POST', json: { utr: utr() }, ip: ip() }),
    );
    expect(bal.kind).toBe('balance');
    const out = await j(await api('POST', `/payments/${bal.paymentId}/verify`));
    expect(out.bookingStatus).toBe('confirmed');
    expect(await publicView(s.code)).toMatchObject({
      paid: 100_000_00,
      paymentStatus: 'fully_paid',
      next: { kind: 'none' },
    });
  });
});

describe('rejecting a payment', () => {
  it('needs a reason; while the hold runs the booking waits again and the customer can resubmit', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    expect((await api('POST', `/payments/${s.paymentId}/reject`, { reason: '' })).status).toBe(400);
    const res = await api('POST', `/payments/${s.paymentId}/reject`, { reason: 'Amount did not arrive' });
    expect(res.status).toBe(200);
    expect((await j(res)).bookingStatus).toBe('pending_payment');
    const view = await publicView(s.code);
    expect(view.payments[0]).toMatchObject({ status: 'rejected', rejectedReason: 'Amount did not arrive' });
    expect(view.next).toEqual({ kind: 'advance', amount: 25_000_00 });
    expect(
      (await call(`/api/bookings/${s.code}/payments`, { method: 'POST', json: { utr: utr() }, ip: ip() }))
        .status,
    ).toBe(201);
    expect(await count('SELECT COUNT(*) AS n FROM receipts WHERE payment_id = ?', s.paymentId)).toBe(0);
  });

  it('if the hold has run out the booking expires and its dates are released', async () => {
    const { pkg, tier } = await shop(cookie, 1);
    const d = nextDay();
    const s = await submitted(pkg, d);
    await env.DB.prepare('UPDATE bookings SET hold_expires_at = ? WHERE id = ?')
      .bind(ago(1), s.bookingId)
      .run();
    const res = await api('POST', `/payments/${s.paymentId}/reject`, { reason: 'Not received' });
    expect((await j(res)).bookingStatus).toBe('expired');
    expect(
      await count("SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ? AND state = 'released'", tier),
    ).toBe(1);
    expect((await book(pkg, [d])).status).toBe(201);
  });

  it('what was already verified cannot be rejected', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    await api('POST', `/payments/${s.paymentId}/verify`);
    expect((await api('POST', `/payments/${s.paymentId}/reject`, { reason: 'Changed my mind' })).status).toBe(
      409,
    );
  });
});

describe('cash the owner received', () => {
  const live = async () => {
    const { pkg } = await shop(cookie);
    const b = await j(await book(pkg, [nextDay()], { method: 'cash' }));
    const id = (await rowOf<{ id: string }>('SELECT id FROM bookings WHERE code = ?', b.code))!.id;
    return { code: b.code as string, id };
  };
  const cash = (id: string, amount: number) =>
    api('POST', `/bookings/${id}/cash`, { amount, paidOn: day(0), note: 'At the studio' });

  it('the full advance confirms the booking and gives a receipt', async () => {
    const { id, code } = await live();
    const res = await cash(id, 25_000_00);
    expect(res.status).toBe(201);
    expect(await j(res)).toMatchObject({ bookingStatus: 'confirmed', documentType: 'receipt' });
    const p = (await rowOf('SELECT method, kind, status, paid_on FROM payments WHERE booking_id = ?', id))!;
    expect(p).toMatchObject({ method: 'cash', kind: 'advance', status: 'verified', paid_on: day(0) });
    expect((await publicView(code)).status).toBe('confirmed');
  });

  it('less than the advance is partly paid and the booking keeps waiting', async () => {
    const { id } = await live();
    const out = await j(await cash(id, 10_000_00));
    expect(out.bookingStatus).toBe('pending_payment');
    const d = await j(await api('GET', `/bookings/${id}`));
    expect(d).toMatchObject({
      paid: 10_000_00,
      paymentStatus: 'partly_paid',
      next: { kind: 'advance', amount: 15_000_00 },
    });
    expect((await j(await cash(id, 15_000_00))).bookingStatus).toBe('confirmed');
  });

  it('never more than what is still due, and only whole positive paise', async () => {
    const { id } = await live();
    const res = await cash(id, 100_000_01);
    expect(res.status).toBe(400);
    expect((await j(res)).error.code).toBe('BOOKINGS_AMOUNT_TOO_HIGH');
    expect((await cash(id, 0)).status).toBe(400);
    expect((await api('POST', `/bookings/${id}/cash`, { amount: 1000.5, paidOn: day(0) })).status).toBe(400);
  });

  it('is refused on an expired booking', async () => {
    const { id } = await live();
    await env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE id = ?").bind(id).run();
    expect((await cash(id, 1000_00)).status).toBe(409);
  });
});

describe('billing adjustments', () => {
  const confirmed = async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    await api('POST', `/payments/${s.paymentId}/verify`);
    return s;
  };
  const adj = (id: string, adjustment: unknown, reason = 'Repeat client discount') =>
    api('POST', `/bookings/${id}/adjustments`, { adjustment, reason });
  const changes = async (id: string) => (await j(await api('GET', `/bookings/${id}`))).changes as any[];

  it('a percent discount keeps the quote, lowers the total, and is logged with who and why', async () => {
    const s = await confirmed();
    const res = await adj(s.bookingId, { kind: 'discount_percent', value: 10 });
    expect(res.status).toBe(200);
    expect(await j(res)).toMatchObject({ total: 90_000_00 });
    const d = await j(await api('GET', `/bookings/${s.bookingId}`));
    expect(d).toMatchObject({ quoteTotal: 100_000_00, total: 90_000_00, adjustment: -10_000_00 });
    expect(d.changes).toHaveLength(1);
    expect(d.changes[0]).toMatchObject({ kind: 'price', reason: 'Repeat client discount' });
    expect(d.changes[0].adminEmail).toContain('@');
    expect(d.changes[0].before.total).toBe(100_000_00);
    expect(d.advanceDue).toBeGreaterThanOrEqual(25_000_00); // never below what is paid
    const view = await publicView(s.code);
    expect(view.total).toBe(90_000_00);
    expect(view.next.amount).toBe(90_000_00 - 25_000_00);
  });

  it('a fixed discount, an extra charge and a new total all work, each logged', async () => {
    const s = await confirmed();
    expect((await j(await adj(s.bookingId, { kind: 'discount_fixed', amount: 5_000_00 }))).total).toBe(
      95_000_00,
    );
    expect((await j(await adj(s.bookingId, { kind: 'extra', amount: 8_000_00, label: 'Drone' }))).total).toBe(
      103_000_00,
    );
    expect((await j(await adj(s.bookingId, { kind: 'set_total', amount: 99_000_00 }))).total).toBe(99_000_00);
    expect((await changes(s.bookingId)).filter((c) => c.kind === 'price')).toHaveLength(3);
  });

  it('needs a reason, and never goes below what is paid or discounts more than the total', async () => {
    const s = await confirmed();
    expect((await adj(s.bookingId, { kind: 'discount_percent', value: 10 }, 'x')).status).toBe(400);
    const below = await adj(s.bookingId, { kind: 'set_total', amount: 20_000_00 });
    expect(below.status).toBe(400);
    expect((await j(below)).error.code).toBe('BOOKINGS_ADJUSTMENT_INVALID');
    expect((await adj(s.bookingId, { kind: 'discount_fixed', amount: 200_000_00 })).status).toBe(400);
    expect((await adj(s.bookingId, { kind: 'discount_percent', value: 0 })).status).toBe(400);
    expect(await changes(s.bookingId)).toHaveLength(0);
  });

  it('the receipt after an adjustment shows the quote, the adjustment and the new balance', async () => {
    const s = await confirmed();
    await adj(s.bookingId, { kind: 'discount_fixed', amount: 10_000_00 });
    const bal = await j(
      await call(`/api/bookings/${s.code}/payments`, { method: 'POST', json: { utr: utr() }, ip: ip() }),
    );
    expect(bal.amount).toBe(65_000_00);
    await api('POST', `/payments/${bal.paymentId}/verify`);
    const snap = JSON.parse(
      (await rowOf('SELECT snapshot FROM receipts WHERE payment_id = ?', bal.paymentId))!.snapshot,
    );
    expect(snap).toMatchObject({
      quoteTotal: 100_000_00,
      total: 90_000_00,
      adjustment: -10_000_00,
      paidToDate: 90_000_00,
      balance: 0,
    });
  });
});

describe('a custom advance on one booking', () => {
  it('is validated, applied at once, shown to the customer and logged with who and why', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    const put = (b: unknown) => api('PUT', `/bookings/${s.bookingId}/advance`, b);
    expect((await put({ mode: 'fixed', value: 40_000_00, reason: '' })).status).toBe(400);
    expect((await put({ mode: 'fixed', value: 200_000_00, reason: 'Big job' })).status).toBe(400);
    expect((await put({ mode: 'percent', value: 101, reason: 'Big job' })).status).toBe(400);
    const res = await put({ mode: 'fixed', value: 40_000_00, reason: 'Large event, more upfront' });
    expect(res.status).toBe(200);
    expect(await j(res)).toMatchObject({ advanceDue: 40_000_00 });
    expect((await publicView(s.code)).advanceDue).toBe(40_000_00);
    const d = await j(await api('GET', `/bookings/${s.bookingId}`));
    expect(d.advance).toEqual({ mode: 'fixed', value: 40_000_00 });
    expect(d.changes[0]).toMatchObject({ kind: 'advance', reason: 'Large event, more upfront' });
    expect(d.changes[0].adminEmail).toContain('@');
    expect(d.changes[0].before.advanceDue).toBe(25_000_00);
  });

  it('never below what is already paid', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    await api('POST', `/payments/${s.paymentId}/verify`);
    const res = await api('PUT', `/bookings/${s.bookingId}/advance`, {
      mode: 'fixed',
      value: 10_000_00,
      reason: 'Lower it',
    });
    expect(res.status).toBe(400);
    expect((await j(res)).error.message).toMatch(/already been paid/);
    const more = await api('PUT', `/bookings/${s.bookingId}/advance`, {
      mode: 'percent',
      value: 50,
      reason: 'More now',
    });
    expect(more.status).toBe(200);
  });
});

describe('the list and the detail', () => {
  it('lists by status and searches by code, name or phone', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    expect((await j(await api('GET', '/bookings?limit=100'))).total).toBeGreaterThan(0);
    const byCode = await j(await api('GET', `/bookings?q=${s.code}`));
    expect(byCode.items).toHaveLength(1);
    expect(byCode.items[0]).toMatchObject({
      code: s.code,
      status: 'payment_submitted',
      packageName: 'Gold',
      total: 100_000_00,
    });
    const items = (await j(await api('GET', '/bookings?status=payment_submitted'))).items as any[];
    expect(items.every((i) => i.status === 'payment_submitted')).toBe(true);
    expect((await j(await api('GET', '/bookings?q=%25'))).total).toBe(0);
  });

  it('the detail shows what the owner needs, with the full phone and email; unknown ids are 404', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    const d = await j(await api('GET', `/bookings/${s.bookingId}`));
    expect(d.customer.phone).toMatch(/^\d{10}$/);
    expect(d.customer.email).toBe('asha@example.com');
    expect(d.payments[0]).toMatchObject({
      status: 'submitted',
      kind: 'advance',
      waitedMinutes: expect.any(Number),
    });
    expect(d.allowedEvents).toContain('verify_advance');
    expect((await api('GET', '/bookings/nope')).status).toBe(404);
  });
});

describe('quote requests and bookings made by the owner', () => {
  const quote = async () => {
    const res = await call('/api/quote-requests', {
      method: 'POST',
      ip: ip(),
      json: {
        name: 'Ravi',
        phone: phoneNo(),
        email: 'ravi@example.com',
        eventType: 'Wedding',
        dates: [],
        location: 'Goa',
        notes: '',
        turnstileToken: 'ok',
      },
    });
    expect(res.status).toBe(201);
    const items = (await j(await api('GET', '/quote-requests?status=new'))).items as any[];
    return items[0];
  };
  const make = (pkg: string, dates: string[], extra: Record<string, unknown> = {}) =>
    api('POST', '/bookings', {
      packageId: pkg,
      days: dates.map((date) => ({ date })),
      hours: 6,
      addons: [],
      customer: { name: 'Ravi', phone: phoneNo(), email: 'ravi@example.com' },
      method: 'upi',
      ...extra,
    });

  it('lists requests, newest first, and can decline one once', async () => {
    const q = await quote();
    expect(q).toMatchObject({ name: 'Ravi', status: 'new', eventType: 'Wedding' });
    expect((await api('POST', `/quote-requests/${q.id}/decline`)).status).toBe(200);
    expect((await api('POST', `/quote-requests/${q.id}/decline`)).status).toBe(409);
    const declined = (await j(await api('GET', '/quote-requests?status=declined'))).items as any[];
    expect(declined.some((i) => i.id === q.id)).toBe(true);
  });

  it('a booking from a request: custom total and advance, held for the admin hold hours, request marked booked', async () => {
    const q = await quote();
    const { pkg } = await shop(cookie);
    const res = await make(pkg, [nextDay()], {
      quoteRequestId: q.id,
      customTotal: 80_000_00,
      advance: { mode: 'percent', value: 50 },
      notes: 'Agreed by phone',
    });
    expect(res.status).toBe(201);
    const out = await j(res);
    expect(out).toMatchObject({ total: 80_000_00, advanceDue: 40_000_00 });
    expect(out.code).toMatch(/^AS-/);
    const hours = (new Date(out.holdExpiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThan(48.1);
    const b = (await rowOf('SELECT * FROM bookings WHERE id = ?', out.id))!;
    expect(b).toMatchObject({
      source: 'admin',
      estimate_total: 80_000_00,
      advance_due: 40_000_00,
      advance_mode: 'percent',
      advance_value: 50,
      status: 'pending_payment',
      ip_hash: null,
    });
    const lines = JSON.parse(b.lines_snapshot) as { amount: number }[];
    expect(lines.reduce((s, l) => s + l.amount, 0)).toBe(80_000_00);
    expect(await rowOf('SELECT status, booking_id FROM quote_requests WHERE id = ?', q.id)).toMatchObject({
      status: 'booked',
      booking_id: out.id,
    });
    expect((await make(pkg, [nextDay()], { quoteRequestId: q.id })).status).toBe(409); // already handled
    expect(await publicView(out.code)).toMatchObject({
      total: 80_000_00,
      advanceDue: 40_000_00,
      status: 'pending_payment',
    });
  });

  it('from scratch: no 2-unpaid limit for the owner', async () => {
    const { pkg } = await shop(cookie, 6);
    const phone = phoneNo();
    for (let i = 0; i < 3; i++) {
      const res = await make(pkg, [nextDay()], {
        customer: { name: 'Walk-in', phone, email: 'w@example.com' },
      });
      expect(res.status).toBe(201);
    }
    expect(
      await count(
        "SELECT COUNT(*) AS n FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE c.phone = ? AND b.status = 'pending_payment'",
        phone,
      ),
    ).toBe(3);
  });

  it('goes through the same capacity guard: a full date is 409 and nothing is written', async () => {
    const { pkg, tier } = await shop(cookie, 1);
    const d = nextDay();
    expect((await make(pkg, [d])).status).toBe(201);
    const res = await make(pkg, [d, nextDay()]);
    expect(res.status).toBe(409);
    expect(await j(res)).toMatchObject({ error: { code: 'BOOKINGS_SLOT_TAKEN' }, dates: [d] });
    expect(await count('SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ?', tier)).toBe(1);
    expect((await book(pkg, [d])).status).toBe(409); // a customer cannot take that date either
  });

  it('refuses an advance above the total, an unknown request and a method that is off', async () => {
    const { pkg } = await shop(cookie);
    const big = await make(pkg, [nextDay()], {
      customTotal: 10_000_00,
      advance: { mode: 'fixed', value: 20_000_00 },
    });
    expect(big.status).toBe(400);
    expect((await make(pkg, [nextDay()], { quoteRequestId: 'x'.repeat(21) })).status).toBe(404);
    await api('PUT', '/payment-settings', { ...settings, enabledMethods: ['upi'] });
    const res = await make(pkg, [nextDay()], { method: 'cash' });
    await api('PUT', '/payment-settings', settings);
    expect(res.status).toBe(400);
  });

  it('then goes through the same payment flow: submit, verify, receipt', async () => {
    const { pkg } = await shop(cookie);
    const out = await j(await make(pkg, [nextDay()], { customTotal: 60_000_00 }));
    const sub = await j(
      await call(`/api/bookings/${out.code}/payments`, { method: 'POST', json: { utr: utr() }, ip: ip() }),
    );
    expect(sub.amount).toBe(15_000_00);
    const v = await j(await api('POST', `/payments/${sub.paymentId}/verify`));
    expect(v.bookingStatus).toBe('confirmed');
    expect(v.receiptNumber).toMatch(/^AS\//);
  });
});

describe('receipt numbers across the financial year (Clock port, isolated counter)', () => {
  it('31 March and 1 April (IST): the second receipt starts the new year at 0001', async () => {
    const saved = (await rowOf('SELECT receipt_fy AS fy, next_receipt_no AS n FROM settings WHERE id = 1'))!;
    await env.DB.prepare('UPDATE settings SET receipt_fy = NULL, next_receipt_no = 1 WHERE id = 1').run();
    try {
      const { pkg } = await shop(cookie, 3);
      const a = await submitted(pkg, nextDay());
      const b = await submitted(pkg, nextDay());
      const c = await submitted(pkg, nextDay());
      const adminId = (await rowOf<{ id: string }>('SELECT id FROM admin_users LIMIT 1'))!.id;
      const { bookingsAdminFromEnv } = await import('./compose');
      const { createDomainBus } = await import('../events');
      const { fixedClock } = await import('../../lib/clock');
      const at = (iso: string) =>
        bookingsAdminFromEnv(env as never, createDomainBus(), fixedClock(new Date(iso)));
      // 31 March 2031, 10:00 IST: the last day of FY 30-31
      const first = await at('2031-03-31T04:30:00Z').verifyPayment(a.paymentId, adminId);
      const second = await at('2031-03-31T10:00:00Z').verifyPayment(b.paymentId, adminId); // 15:30 IST, still 31 March
      // 1 April 2031, 00:01 IST is still 31 March in UTC: the year is decided in IST
      const third = await at('2031-03-31T18:31:00Z').verifyPayment(c.paymentId, adminId);
      expect(first.receiptNumber).toBe('AS/30-31/0001');
      expect(second.receiptNumber).toBe('AS/30-31/0002');
      expect(third.receiptNumber).toBe('AS/31-32/0001');
      expect(await rowOf('SELECT receipt_fy AS fy, next_receipt_no AS n FROM settings WHERE id = 1')).toEqual(
        { fy: '31-32', n: 2 },
      );
    } finally {
      await env.DB.prepare('UPDATE settings SET receipt_fy = ?, next_receipt_no = ? WHERE id = 1')
        .bind(saved.fy, saved.n)
        .run();
    }
  });
});

describe('the advance after a price change', () => {
  const adj = (id: string, adjustment: unknown, reason = 'Price change') =>
    api('POST', `/bookings/${id}/adjustments`, { adjustment, reason });
  const detail = async (id: string) => j(await api('GET', `/bookings/${id}`));

  it('a percent advance is worked out again on the new total, and both changes are logged', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    const res = await j(await adj(s.bookingId, { kind: 'discount_percent', value: 20 }, 'Loyal client'));
    expect(res).toMatchObject({ total: 80_000_00, advanceDue: 20_000_00 });
    const d = await detail(s.bookingId);
    expect(d.advanceDue).toBe(20_000_00);
    expect(d.changes.map((c: any) => c.kind).sort()).toEqual(['advance', 'price']);
    const log = d.changes.find((c: any) => c.kind === 'advance');
    expect(log).toMatchObject({
      before: { advanceDue: 25_000_00 },
      after: { advanceDue: 20_000_00 },
      adminEmail: expect.stringContaining('@'),
    });
    expect(log.reason).toMatch(/25% of the new total.*Loyal client/);
    expect((await publicView(s.code)).advanceDue).toBe(20_000_00);
  });

  it('a custom fixed advance stays fixed: capped at a lower total, back to the set amount when the total rises', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    expect(
      (
        await api('PUT', `/bookings/${s.bookingId}/advance`, {
          mode: 'fixed',
          value: 40_000_00,
          reason: 'Big job',
        })
      ).status,
    ).toBe(200);
    expect(await j(await adj(s.bookingId, { kind: 'set_total', amount: 30_000_00 }))).toMatchObject({
      advanceDue: 30_000_00,
    });
    let d = await detail(s.bookingId);
    expect(d.advance).toEqual({ mode: 'fixed', value: 40_000_00 }); // the owner's choice is kept
    expect(
      d.changes.find((c: any) => c.kind === 'advance' && /capped at the new total/.test(c.reason)),
    ).toBeTruthy();
    expect(await j(await adj(s.bookingId, { kind: 'set_total', amount: 120_000_00 }))).toMatchObject({
      advanceDue: 40_000_00,
    });
    d = await detail(s.bookingId);
    expect(d.advanceDue).toBe(40_000_00);
  });

  it('never below what is already paid, and no advance row when the advance did not change', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    await api('POST', `/payments/${s.paymentId}/verify`); // paid 25 000, advance 25%
    const res = await j(await adj(s.bookingId, { kind: 'discount_fixed', amount: 10_000_00 })); // total 90 000: 25% = 22 500 < paid
    expect(res).toMatchObject({ total: 90_000_00, advanceDue: 25_000_00 });
    const kinds = (await detail(s.bookingId)).changes.map((c: any) => c.kind);
    expect(kinds).toEqual(['price']); // the advance did not change, so only the price is logged
    // and the total itself cannot drop below what is paid
    expect((await adj(s.bookingId, { kind: 'set_total', amount: 20_000_00 })).status).toBe(400);
  });

  it('a percent advance with money paid: capped below at what is paid, and the lowering is logged', async () => {
    const { pkg } = await shop(cookie);
    const s = await submitted(pkg, nextDay());
    await api('POST', `/payments/${s.paymentId}/verify`); // paid 25 000 (default 25%)
    await api('PUT', `/bookings/${s.bookingId}/advance`, {
      mode: 'percent',
      value: 60,
      reason: 'Ask for more',
    }); // 60 000
    const res = await j(await adj(s.bookingId, { kind: 'set_total', amount: 40_000_00 })); // 60% = 24 000 < paid 25 000
    expect(res.advanceDue).toBe(25_000_00);
    const log = (await detail(s.bookingId)).changes.filter((c: any) => c.kind === 'advance');
    expect(log).toHaveLength(2);
    expect(log[1].after.advanceDue).toBe(25_000_00);
  });
});
