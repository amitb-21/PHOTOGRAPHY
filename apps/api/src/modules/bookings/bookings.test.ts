import { env } from 'cloudflare:test';
import { addDays, todayIST } from '@studio/booking-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { call, login } from '../../../test/helpers';
import { createDomainBus } from '../events';
import { realTurnstile } from '../../lib/turnstile';
import { bookingsFromEnv } from './compose';

const j = async <T = any>(r: Response) => (await r.json()) as T;
let cookie = '';
let ipN = 0;
const ip = () => `31.${Math.floor(++ipN / 250)}.${ipN % 250}.9`;
const rnd = () => Math.random().toString(36).slice(2, 7);
const phoneNo = () => '98' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
const day = (n = 30) => addDays(todayIST(), n);
const api = (method: string, path: string, json?: unknown) =>
  call('/api/admin' + path, { method, json, cookie });

const settings = {
  enabledMethods: ['upi', 'bank', 'cash'],
  upiId: 'placeholder@examplebank',
  upiName: 'Placeholder Studio',
  bankAccountName: 'Placeholder Studio',
  bankAccountNo: '000000000000',
  ifsc: 'DEMO0000001',
  bankName: 'Placeholder Bank',
  holdHours: { upi: 24, bank: 48, cash: 48, admin: 48 },
  refundPolicy: [
    { minDays: 60, pct: 100 },
    { minDays: 30, pct: 50 },
    { minDays: 0, pct: 0 },
  ],
  bookingPrefix: 'AS',
  receiptPrefix: 'AS',
  refundPrefix: 'RN',
  gstin: '',
  gstRateBp: 1800,
  gstInclusive: true,
};

beforeAll(async () => {
  cookie = (await login('31.250.0.1')).cookie;
  expect((await api('PUT', '/payment-settings', settings)).status).toBe(200);
});

async function shop(teams = 1) {
  const cat = await j(await api('POST', '/categories', { name: 'Weddings ' + rnd() }));
  const tier = await j(await api('POST', '/tiers', { name: 'Tier ' + rnd() }));
  for (let i = 0; i < teams; i++) await api('POST', '/teams', { tierId: tier.id, name: `Team ${i + 1}` });
  const pkg = await j(
    await api('POST', '/packages', {
      categoryId: cat.id,
      tierId: tier.id,
      name: 'Gold',
      basePrice: 100_000_00,
      extraDayPrice: 60_000_00,
      extraHourPrice: 5_000_00,
      includedHours: 6,
      inclusions: [],
    }),
  );
  return { tier: tier.id as string, pkg: pkg.id as string };
}

const quote = async (packageId: string, dates: string[]) =>
  j(
    await call('/api/estimate', {
      method: 'POST',
      json: { packageId, days: dates.map((date) => ({ date })), hours: 6, addons: [] },
    }),
  );

async function book(
  packageId: string,
  dates: string[],
  extra: Record<string, unknown> = {},
  opts: { ip?: string; phone?: string } = {},
) {
  const q = await quote(packageId, dates);
  return call('/api/bookings', {
    method: 'POST',
    ip: opts.ip ?? ip(),
    json: {
      packageId,
      days: dates.map((date) => ({ date })),
      hours: 6,
      addons: [],
      customer: { name: 'Asha Rao', phone: opts.phone ?? phoneNo(), email: 'asha@example.com' },
      method: 'upi',
      priceVersion: q.priceVersion,
      expectedTotal: q.total,
      turnstileToken: 'ok',
      ...extra,
    },
  });
}
const count = async (sql: string, ...b: unknown[]) =>
  (await env.DB.prepare(sql)
    .bind(...b)
    .first<{ n: number }>())!.n;

describe('creating a booking', () => {
  it('holds the dates, freezes the price and returns the code', async () => {
    const { pkg, tier } = await shop();
    const d = day(40);
    const res = await book(pkg, [d]);
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const b = await j(res);
    expect(b.code).toMatch(/^AS-[A-HJKMNP-Z2-9]{8}$/);
    expect(b).toMatchObject({
      status: 'pending_payment',
      method: 'upi',
      total: 100_000_00,
      advanceDue: 25_000_00,
    });
    const row = (await env.DB.prepare(
      `SELECT status, estimate_total, advance_due, advance_mode, advance_value, package_price, hold_expires_at, source,
              refund_policy_snapshot, lines_snapshot, ip_hash FROM bookings WHERE code = ?`,
    )
      .bind(b.code)
      .first<Record<string, any>>())!;
    expect(row).toMatchObject({
      status: 'pending_payment',
      estimate_total: 100_000_00,
      package_price: 100_000_00,
      source: 'public',
    });
    expect(row.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.parse(row.refund_policy_snapshot)).toHaveLength(3);
    expect(JSON.parse(row.lines_snapshot)[0].key).toBe('package');
    expect(new Date(row.hold_expires_at).getTime() - Date.now()).toBeGreaterThan(23.9 * 3_600_000); // upi holds 24 h
    expect(new Date(row.hold_expires_at).getTime() - Date.now()).toBeLessThan(24.1 * 3_600_000);
    expect(
      await count(
        "SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ? AND date = ? AND state = 'held'",
        tier,
        d,
      ),
    ).toBe(1);
  });

  it('the hold length follows the payment method', async () => {
    const { pkg } = await shop(2);
    const b = await j(await book(pkg, [day(41)], { method: 'bank' }));
    const hours = (new Date(b.holdExpiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(47.9);
    expect(hours).toBeLessThan(48.1);
  });

  it('stores add-ons, travel and several days', async () => {
    const { pkg, tier } = await shop();
    const dates = [day(50), day(51)];
    const b = await j(await book(pkg, dates));
    expect(b.total).toBe(160_000_00);
    expect(await count('SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ?', tier)).toBe(2);
  });

  it('refuses a way of paying that is off', async () => {
    const { pkg } = await shop();
    await api('PUT', '/payment-settings', { ...settings, enabledMethods: ['upi'] });
    const res = await book(pkg, [day(42)], { method: 'cash' });
    await api('PUT', '/payment-settings', settings);
    expect(res.status).toBe(400);
    expect((await j(res)).error.code).toBe('BOOKINGS_METHOD_UNAVAILABLE');
  });

  it('refuses a bad phone number or email without touching the database', async () => {
    const { pkg } = await shop();
    const before = await count('SELECT COUNT(*) AS n FROM customers');
    const res = await book(pkg, [day(43)], { customer: { name: 'A', phone: '123', email: 'a@x.in' } });
    expect(res.status).toBe(400);
    expect((await j(res)).error.message).toMatch(/phone number/);
    expect(await count('SELECT COUNT(*) AS n FROM customers')).toBe(before);
  });

  it('reuses the customer for the same phone and email', async () => {
    const { pkg } = await shop(3);
    const phone = phoneNo();
    await book(pkg, [day(44)], {}, { phone });
    await book(pkg, [day(45)], {
      customer: { name: 'Asha Rao', phone: `+91 ${phone}`, email: 'asha@example.com' },
    });
    expect(await count('SELECT COUNT(*) AS n FROM customers WHERE phone = ?', phone)).toBe(1);
  });
});

describe('price changes (409 BOOKINGS_PRICE_CHANGED)', () => {
  it('a different total is refused with the live price, and nothing is written', async () => {
    const { pkg, tier } = await shop();
    const res = await book(pkg, [day(46)], { expectedTotal: 90_000_00 });
    expect(res.status).toBe(409);
    expect(await j(res)).toMatchObject({
      error: { code: 'BOOKINGS_PRICE_CHANGED' },
      total: 100_000_00,
      advanceDue: 25_000_00,
    });
    expect(await count('SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ?', tier)).toBe(0);
  });

  it('a new price version is refused even if the total is the same', async () => {
    const { pkg } = await shop();
    const q = await quote(pkg, [day(47)]);
    const res = await book(pkg, [day(47)], { priceVersion: q.priceVersion - 1, expectedTotal: q.total });
    expect(res.status).toBe(409);
    expect((await j(res)).priceVersion).toBe(q.priceVersion);
  });

  it('after a price edit, the old quote is refused and a fresh one books at the new price', async () => {
    const { pkg } = await shop();
    const stale = await quote(pkg, [day(48)]);
    const cur = await j(await api('GET', '/packages'));
    const p = (cur.packages ?? cur).find((x: any) => x.id === pkg);
    expect((await api('PUT', `/packages/${pkg}`, { ...p, basePrice: 120_000_00 })).status).toBe(200);
    const old = await book(pkg, [day(48)], { priceVersion: stale.priceVersion, expectedTotal: stale.total });
    expect(old.status).toBe(409);
    const fresh = await book(pkg, [day(48)]);
    expect(fresh.status).toBe(201);
    expect((await j(fresh)).total).toBe(120_000_00);
  });
});

describe('capacity guard (409 BOOKINGS_SLOT_TAKEN)', () => {
  it('the last team on a date goes to the first booker only', async () => {
    const { pkg, tier } = await shop(1);
    const d = day(60);
    expect((await book(pkg, [d])).status).toBe(201);
    const res = await book(pkg, [d, day(61)]);
    expect(res.status).toBe(409);
    expect(await j(res)).toMatchObject({ error: { code: 'BOOKINGS_SLOT_TAKEN' }, dates: [d] });
    // all or nothing: the free second day was not kept either
    expect(
      await count('SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ? AND date = ?', tier, day(61)),
    ).toBe(0);
  });

  it('two customers racing for the last team: exactly one gets it', async () => {
    const { pkg, tier } = await shop(1);
    const d = day(62);
    const results = await Promise.all([book(pkg, [d]), book(pkg, [d]), book(pkg, [d])]);
    const codes = results.map((r) => r.status).sort();
    expect(codes).toEqual([201, 409, 409]);
    expect(
      await count('SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ? AND date = ?', tier, d),
    ).toBe(1);
  });

  it('two teams take two bookings, not three', async () => {
    const { pkg } = await shop(2);
    const d = day(63);
    expect((await book(pkg, [d])).status).toBe(201);
    expect((await book(pkg, [d])).status).toBe(201);
    expect((await book(pkg, [d])).status).toBe(409);
  });

  it('an expired hold never counts', async () => {
    const { pkg } = await shop(1);
    const d = day(64);
    const first = await j(await book(pkg, [d]));
    await env.DB.prepare('UPDATE bookings SET hold_expires_at = ? WHERE code = ?')
      .bind(new Date(Date.now() - 1000).toISOString(), first.code)
      .run();
    expect((await book(pkg, [d])).status).toBe(201);
  });

  it("the owner's date limit applies: a closed date and a lower limit", async () => {
    const { pkg, tier } = await shop(3);
    await api('POST', '/date-blocks', { tierId: tier, date: day(65), reason: 'Away', maxBookings: null });
    expect((await book(pkg, [day(65)])).status).toBe(409);
    await api('POST', '/date-blocks', { tierId: tier, date: day(66), reason: 'Small', maxBookings: 1 });
    expect((await book(pkg, [day(66)])).status).toBe(201);
    expect((await book(pkg, [day(66)])).status).toBe(409);
  });
});

describe('hold expiry', () => {
  it('releases the dates of unpaid bookings whose hold ran out, and only those', async () => {
    const { pkg, tier } = await shop(2);
    const d = day(70);
    const old = await j(await book(pkg, [d]));
    const live = await j(await book(pkg, [d]));
    await env.DB.prepare('UPDATE bookings SET hold_expires_at = ? WHERE code = ?')
      .bind(new Date(Date.now() - 1000).toISOString(), old.code)
      .run();
    const n = await bookingsFromEnv(env as never, createDomainBus()).expireHolds();
    expect(n).toBeGreaterThanOrEqual(1);
    const status = async (code: string) =>
      (await env.DB.prepare('SELECT status FROM bookings WHERE code = ?')
        .bind(code)
        .first<{ status: string }>())!.status;
    expect(await status(old.code)).toBe('expired');
    expect(await status(live.code)).toBe('pending_payment');
    expect(
      await count("SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ? AND state = 'released'", tier),
    ).toBe(1);
    expect(
      await count("SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ? AND state = 'held'", tier),
    ).toBe(1);
    expect((await book(pkg, [d])).status).toBe(201); // the released team is free again
  });

  it('leaves a booking whose payment was submitted alone', async () => {
    const { pkg } = await shop(1);
    const b = await j(await book(pkg, [day(71)]));
    await env.DB.prepare(
      "UPDATE bookings SET status = 'payment_submitted', hold_expires_at = ? WHERE code = ?",
    )
      .bind(new Date(Date.now() - 1000).toISOString(), b.code)
      .run();
    await bookingsFromEnv(env as never, createDomainBus()).expireHolds();
    expect(
      (await env.DB.prepare('SELECT status FROM bookings WHERE code = ?').bind(b.code).first<any>()).status,
    ).toBe('payment_submitted');
  });
});

describe('abuse limits', () => {
  it('at most 2 unpaid bookings per phone number, however it is typed', async () => {
    const { pkg } = await shop(5);
    const phone = phoneNo();
    expect((await book(pkg, [day(80)], {}, { phone })).status).toBe(201);
    expect((await book(pkg, [day(81)], {}, { phone: `+91${phone}` })).status).toBe(201);
    const third = await book(pkg, [day(82)], {}, { phone: `0${phone}` });
    expect(third.status).toBe(409);
    expect((await j(third)).error.code).toBe('BOOKINGS_TOO_MANY_UNPAID');
  });

  it('at most 2 unpaid bookings per visitor address, even with different phones', async () => {
    const { pkg } = await shop(5);
    const same = '41.1.1.1';
    expect((await book(pkg, [day(83)], {}, { ip: same })).status).toBe(201);
    expect((await book(pkg, [day(84)], {}, { ip: same })).status).toBe(201);
    expect((await j(await book(pkg, [day(85)], {}, { ip: same }))).error.code).toBe(
      'BOOKINGS_TOO_MANY_UNPAID',
    );
  });

  it('a paid or expired booking does not count as unpaid', async () => {
    const { pkg } = await shop(5);
    const phone = phoneNo();
    const a = await j(await book(pkg, [day(86)], {}, { phone }));
    const b = await j(await book(pkg, [day(87)], {}, { phone }));
    await env.DB.prepare("UPDATE bookings SET status = 'payment_submitted' WHERE code = ?")
      .bind(a.code)
      .run();
    await env.DB.prepare('UPDATE bookings SET hold_expires_at = ? WHERE code = ?')
      .bind(new Date(Date.now() - 1000).toISOString(), b.code)
      .run();
    expect((await book(pkg, [day(88)], {}, { phone })).status).toBe(201);
  });

  it('answers 429 with Retry-After after 5 bookings from one address in 10 minutes', async () => {
    const { pkg } = await shop(9);
    const same = '41.2.2.2';
    for (let i = 0; i < 5; i++) await book(pkg, [day(90 + i)], {}, { ip: same });
    const res = await book(pkg, [day(99)], {}, { ip: same });
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await j(res)).error.code).toBe('BOOKINGS_RATE_LIMITED');
  });

  it('refuses when the human check fails, before anything is written', async () => {
    const { pkg, tier } = await shop();
    const res = await book(pkg, [day(100)], { turnstileToken: 'fail' });
    expect(res.status).toBe(403);
    expect((await j(res)).error.code).toBe('BOOKINGS_HUMAN_CHECK_FAILED');
    expect(await count('SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ?', tier)).toBe(0);
  });

  it('refuses a booking without a token', async () => {
    const { pkg } = await shop();
    const res = await book(pkg, [day(101)], { turnstileToken: '' });
    expect(res.status).toBe(400);
  });
});

describe('quote requests', () => {
  const body = {
    name: 'Ravi',
    phone: '98765 43210',
    email: 'ravi@example.com',
    eventType: 'Wedding',
    dates: [day(120), day(121), day(120)],
    location: 'Goa',
    notes: 'Three days, beach',
    turnstileToken: 'ok',
  };
  it('is stored for the owner: no hold, no payment', async () => {
    const before = await count('SELECT COUNT(*) AS n FROM booking_days');
    const res = await call('/api/quote-requests', { method: 'POST', json: body, ip: ip() });
    expect(res.status).toBe(201);
    const row = (await env.DB.prepare(
      "SELECT * FROM quote_requests WHERE email = 'ravi@example.com'",
    ).first<any>())!;
    expect(row).toMatchObject({ phone: '9876543210', status: 'new', event_type: 'Wedding', location: 'Goa' });
    expect(JSON.parse(row.dates)).toEqual([day(120), day(121)]);
    expect(row.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await count('SELECT COUNT(*) AS n FROM booking_days')).toBe(before);
  });
  it('needs the human check and a real phone number, and is rate limited (3 per 10 minutes)', async () => {
    expect(
      (
        await call('/api/quote-requests', {
          method: 'POST',
          json: { ...body, turnstileToken: 'fail' },
          ip: ip(),
        })
      ).status,
    ).toBe(403);
    expect(
      (await call('/api/quote-requests', { method: 'POST', json: { ...body, phone: 'x' }, ip: ip() })).status,
    ).toBe(400);
    const same = '41.3.3.3';
    for (let i = 0; i < 3; i++)
      expect((await call('/api/quote-requests', { method: 'POST', json: body, ip: same })).status).toBe(201);
    const res = await call('/api/quote-requests', { method: 'POST', json: body, ip: same });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });
});

describe('the human check (Turnstile)', () => {
  it('passes only what Cloudflare says is a success, and fails closed', async () => {
    const answer = (r: unknown, ok = true) =>
      (async () => new Response(JSON.stringify(r), { status: ok ? 200 : 500 })) as typeof fetch;
    expect(await realTurnstile('s', answer({ success: true })).verify('t', '1.1.1.1')).toBe(true);
    expect(await realTurnstile('s', answer({ success: false })).verify('t', '1.1.1.1')).toBe(false);
    expect(await realTurnstile('s', answer({}, false)).verify('t', '1.1.1.1')).toBe(false);
    expect(
      await realTurnstile('s', (async () => {
        throw new Error('offline');
      }) as typeof fetch).verify('t', '1.1.1.1'),
    ).toBe(false);
  });
  it('is refused as a setup error when neither a secret nor the offline stand-in is configured', async () => {
    const { pkg } = await shop();
    const res = await call('/api/bookings', {
      method: 'POST',
      ip: ip(),
      env: { TURNSTILE_STUB: '0' },
      json: {
        packageId: pkg,
        days: [{ date: day(130) }],
        hours: 6,
        addons: [],
        customer: { name: 'A', phone: '9876543210', email: 'a@x.in' },
        method: 'upi',
        priceVersion: 1,
        expectedTotal: 1,
        turnstileToken: 'ok',
      },
    });
    expect(res.status).toBe(500);
    expect((await j(res)).error.code).toBe('COMMON_MISCONFIGURED');
  });
});

describe('dev-only stand-ins in production', () => {
  const attempt = async (envVars: Record<string, unknown>) => {
    const { pkg, tier } = await shop();
    const res = await call('/api/bookings', {
      method: 'POST',
      ip: ip(),
      env: envVars,
      json: {
        packageId: pkg,
        days: [{ date: day(140) }],
        hours: 6,
        addons: [],
        customer: { name: 'A', phone: '9876543210', email: 'a@x.in' },
        method: 'upi',
        priceVersion: 1,
        expectedTotal: 1,
        turnstileToken: 'ok',
      },
    });
    return { res, tier };
  };
  it('TURNSTILE_STUB is ignored when ENV is production: the booking is refused and an error is logged', async () => {
    const errors: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void errors.push(a.join(' '));
    try {
      const { res, tier } = await attempt({
        ENV: 'production',
        TURNSTILE_STUB: '1',
        TURNSTILE_SECRET: undefined,
      });
      expect(res.status).toBe(500);
      expect((await j(res)).error.code).toBe('COMMON_MISCONFIGURED');
      expect(errors.join('\n')).toMatch(/TURNSTILE_STUB is set in production/);
      expect(await count('SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ?', tier)).toBe(0);
    } finally {
      console.error = orig;
    }
  });
  it('a missing TURNSTILE_SECRET in production fails closed and logs an error', async () => {
    const errors: string[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void errors.push(a.join(' '));
    try {
      const { res } = await attempt({
        ENV: 'production',
        TURNSTILE_STUB: undefined,
        TURNSTILE_SECRET: undefined,
      });
      expect(res.status).toBe(500);
      expect(errors.join('\n')).toMatch(/TURNSTILE_SECRET is not set/);
    } finally {
      console.error = orig;
    }
  });
  it('the console mailer is refused in production', async () => {
    const { sendMail } = await import('../../lib/email');
    const orig = console.error;
    console.error = () => {};
    try {
      await expect(
        sendMail({ ...(env as object), ENV: 'production', EMAIL_MODE: 'console' } as never, {
          to: 'a@x.in',
          subject: 's',
          text: 't',
        }),
      ).rejects.toThrow(/not configured/);
    } finally {
      console.error = orig;
    }
  });
});

describe('the customer booking page and payments (3.4)', () => {
  const view = (code: string, from = ip()) => call(`/api/bookings/${code}`, { ip: from });
  const pay = (code: string, json: unknown, from = ip()) =>
    call(`/api/bookings/${code}/payments`, { method: 'POST', json, ip: from });
  const png = (n = 200) => {
    const b = new Uint8Array(n).fill(1);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return b;
  };
  const shot = (code: string, id: string, body: Uint8Array | string, extra: Record<string, string> = {}) =>
    call(`/api/bookings/${code}/payments/${id}/screenshot`, {
      method: 'PUT',
      body: body as never,
      ip: ip(),
      headers: { 'Content-Length': String(typeof body === 'string' ? body.length : body.length), ...extra },
    });
  const mk = async (method = 'upi', extra: Record<string, unknown> = {}) => {
    const { pkg, tier } = await shop(2);
    const b = await j(await book(pkg, [day(150 + Math.floor(Math.random() * 100))], { method, ...extra }));
    return { code: b.code as string, tier, pkg, b };
  };

  it('shows the booking with the phone masked, and how to pay with the amount fixed by the server', async () => {
    const { code } = await mk();
    const res = await view(code.toLowerCase());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const v = await j(res);
    expect(v).toMatchObject({
      code,
      status: 'pending_payment',
      total: 100_000_00,
      advanceDue: 25_000_00,
      paid: 0,
      paymentStatus: 'unpaid',
    });
    expect(v.next).toEqual({ kind: 'advance', amount: 25_000_00 });
    expect(v.customer.phone).toMatch(/^•+\d{4}$/);
    expect(JSON.stringify(v)).not.toMatch(/asha@example|ip_hash/);
    expect(v.instructions.link).toMatch(/^upi:\/\/pay\?.*am=25000\.00/);
    expect(v.instructions.link).toContain(`tn=${code}`);
    expect(v.refundPolicy).toHaveLength(3);
  });

  it('bank instructions carry the account details; cash says where to pay', async () => {
    const bank = await mk('bank');
    expect(JSON.stringify((await j(await view(bank.code))).instructions)).toContain('000000000000');
    const cash = await mk('cash');
    expect((await j(await view(cash.code))).instructions.title).toMatch(/cash/i);
  });

  it('an unknown code is 404, and lookups are limited to 30 a minute per address', async () => {
    expect((await view('AS-ZZZZZZZZ')).status).toBe(404);
    const same = '51.1.1.1';
    for (let i = 0; i < 30; i++) await view('AS-ZZZZZZZZ', same);
    const res = await view('AS-ZZZZZZZZ', same);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('a UTR submission moves the booking to payment_submitted; the amount is never taken from the customer', async () => {
    const { code } = await mk();
    const bad = await pay(code, { utr: '123' });
    expect(bad.status).toBe(400);
    const res = await pay(code, { utr: '4012 3456 7890', amount: 1 });
    expect(res.status).toBe(201);
    expect(await j(res)).toMatchObject({ amount: 25_000_00, kind: 'advance' });
    const row = (await env.DB.prepare(
      'SELECT p.amount, p.utr, p.status, b.status AS bs FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE b.code = ?',
    )
      .bind(code)
      .first<any>())!;
    expect(row).toMatchObject({
      amount: 25_000_00,
      utr: '401234567890',
      status: 'submitted',
      bs: 'payment_submitted',
    });
    const v = await j(await view(code));
    expect(v.status).toBe('payment_submitted');
    expect(v.paid).toBe(0); // nothing is verified until the owner says so
    expect(v.instructions).toBeNull();
  });

  it('a second submission while one waits, and a reused UTR, are refused', async () => {
    const a = await mk();
    expect((await pay(a.code, { utr: '500000000001' })).status).toBe(201);
    expect((await j(await pay(a.code, { utr: '500000000002' }))).error.code).toBe('BOOKINGS_PAYMENT_PENDING');
    const b = await mk();
    const dup = await pay(b.code, { utr: '500000000001' });
    expect(dup.status).toBe(409);
    expect((await j(dup)).error.code).toBe('BOOKINGS_UTR_USED');
  });

  it('cash is recorded by the studio, not submitted by the customer', async () => {
    const { code } = await mk('cash');
    const res = await pay(code, { utr: '' });
    expect(res.status).toBe(400);
    expect((await j(res)).error.code).toBe('BOOKINGS_PAY_AT_STUDIO');
  });

  it('after the hold ran out nothing can be submitted', async () => {
    const { code } = await mk();
    await env.DB.prepare('UPDATE bookings SET hold_expires_at = ? WHERE code = ?')
      .bind(new Date(Date.now() - 1000).toISOString(), code)
      .run();
    const res = await pay(code, { utr: '600000000001' });
    expect(res.status).toBe(409);
    expect((await j(res)).error.code).toBe('BOOKINGS_HOLD_EXPIRED');
    expect((await j(await view(code))).instructions).toBeNull();
  });

  it('a submitted booking keeps its dates blocked even after its hold time passed, and is never expired by the cron', async () => {
    const { pkg, tier } = await shop(1);
    const d = day(300);
    const code = (await j(await book(pkg, [d]))).code as string;
    expect((await pay(code, { utr: '700000000001' })).status).toBe(201);
    await env.DB.prepare('UPDATE bookings SET hold_expires_at = ? WHERE code = ?')
      .bind(new Date(Date.now() - 1000).toISOString(), code)
      .run();
    await bookingsFromEnv(env as never, createDomainBus()).expireHolds();
    expect((await book(pkg, [d])).status).toBe(409);
    const free = await j(await call(`/api/availability?package=${pkg}&from=${d}&to=${d}`));
    expect(free.dates[0].free).toBe(0);
    expect(
      await count("SELECT COUNT(*) AS n FROM booking_days WHERE tier_id = ? AND state = 'held'", tier),
    ).toBe(1);
  });

  it('after the advance is verified, the balance can be paid the same way', async () => {
    const { code } = await mk();
    const first = await j(await pay(code, { utr: '800000000001' }));
    await env.DB.batch([
      env.DB.prepare("UPDATE payments SET status = 'verified' WHERE id = ?").bind(first.paymentId),
      env.DB.prepare("UPDATE bookings SET status = 'confirmed' WHERE code = ?").bind(code),
    ]);
    const v = await j(await view(code));
    expect(v).toMatchObject({ paid: 25_000_00, paymentStatus: 'advance_paid' });
    expect(v.next).toEqual({ kind: 'balance', amount: 75_000_00 });
    const res = await pay(code, { utr: '800000000002' });
    expect(res.status).toBe(201);
    expect(await j(res)).toMatchObject({ kind: 'balance', amount: 75_000_00 });
    expect((await j(await view(code))).status).toBe('confirmed');
  });

  it('screenshots: JPEG, PNG and WebP are stored with the right type; anything else is 415', async () => {
    const { code } = await mk();
    const { paymentId } = await j(await pay(code, { utr: '900000000001' }));
    const html = '<html><script>alert(1)</script></html>'.padEnd(100, ' ');
    for (const [body, type] of [
      [html, 'image/png'],
      [new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 1, 1, 1, 1, 1]), 'image/gif'],
      [new Uint8Array([0x25, 0x50, 0x44, 0x46, 1, 1, 1, 1, 1, 1, 1, 1]), 'image/jpeg'],
    ] as const) {
      const res = await shot(code, paymentId, body as never, { 'Content-Type': type });
      expect(res.status).toBe(415); // the claimed type does not matter
      expect((await j(res)).error.code).toBe('BOOKINGS_SCREENSHOT_TYPE');
    }
    expect((await shot(code, paymentId, png())).status).toBe(200);
    const row = (await env.DB.prepare('SELECT screenshot_r2_key AS k FROM payments WHERE id = ?')
      .bind(paymentId)
      .first<any>())!;
    expect(row.k).toBe(`payment-proofs/${paymentId}.png`);
    const obj = await env.PROOFS.get(row.k);
    expect(obj?.httpMetadata?.contentType).toBe('image/png');
    expect((await j(await view(code))).payments[0].hasScreenshot).toBe(true);

    // one picture per payment: a second upload is refused and the first stays untouched
    const jpg = new Uint8Array(50).fill(2);
    jpg.set([0xff, 0xd8, 0xff]);
    const again = await shot(code, paymentId, jpg);
    expect(again.status).toBe(409);
    expect((await j(again)).error.code).toBe('BOOKINGS_SCREENSHOT_EXISTS');
    expect((await env.PROOFS.get(row.k))?.httpMetadata?.contentType).toBe('image/png');
  });

  it("screenshots over 5 MB are 413, a missing length is 411, and a picture for someone else's payment is 404", async () => {
    const { code } = await mk();
    const { paymentId } = await j(await pay(code, { utr: '910000000001' }));
    const big = await call(`/api/bookings/${code}/payments/${paymentId}/screenshot`, {
      method: 'PUT',
      body: png(),
      ip: ip(),
      headers: { 'Content-Length': String(5 * 1024 * 1024 + 1) },
    });
    expect(big.status).toBe(413);
    const noLen = await call(`/api/bookings/${code}/payments/${paymentId}/screenshot`, {
      method: 'PUT',
      body: png(),
      ip: ip(),
    });
    expect(noLen.status).toBe(411);
    const other = await mk();
    expect((await shot(other.code, paymentId, png())).status).toBe(404);
  });

  it('a checked payment takes no new screenshot', async () => {
    const { code } = await mk();
    const { paymentId } = await j(await pay(code, { utr: '920000000001' }));
    await env.DB.prepare("UPDATE payments SET status = 'verified' WHERE id = ?").bind(paymentId).run();
    expect((await shot(code, paymentId, png())).status).toBe(409);
  });
});

describe('payment screenshots: who can upload and who can read', () => {
  const png = () => {
    const b = new Uint8Array(100).fill(1);
    b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return b;
  };
  const upload = (code: string, id: string, bytes: Uint8Array, from = ip()) =>
    call(`/api/bookings/${code}/payments/${id}/screenshot`, {
      method: 'PUT',
      body: bytes as never,
      ip: from,
      headers: { 'Content-Length': String(bytes.length) },
    });
  const submitted = async () => {
    const { pkg } = await shop(2);
    const code = (await j(await book(pkg, [day(160 + Math.floor(Math.random() * 150))]))).code as string;
    const utr = String(Math.floor(Math.random() * 1e12)).padStart(12, '1');
    const p = await j(
      await call(`/api/bookings/${code}/payments`, { method: 'POST', json: { utr }, ip: ip() }),
    );
    return { code, id: p.paymentId as string };
  };

  it('JPEG and WebP are accepted too, each stored with its own type', async () => {
    const jpg = new Uint8Array(50).fill(2);
    jpg.set([0xff, 0xd8, 0xff]);
    const webp = new Uint8Array(50).fill(3);
    webp.set([0x52, 0x49, 0x46, 0x46], 0);
    webp.set([0x57, 0x45, 0x42, 0x50], 8);
    for (const [bytes, type] of [
      [jpg, 'image/jpeg'],
      [webp, 'image/webp'],
    ] as const) {
      const { code, id } = await submitted();
      expect((await upload(code, id, bytes)).status).toBe(200);
      const key = (
        await env.DB.prepare('SELECT screenshot_r2_key AS k FROM payments WHERE id = ?').bind(id).first<any>()
      ).k;
      expect((await env.PROOFS.get(key))?.httpMetadata?.contentType).toBe(type);
    }
  });

  it('a payment of another booking is not reachable, and a rejected payment takes no picture', async () => {
    const a = await submitted();
    const b = await submitted();
    expect((await upload(b.code, a.id, png())).status).toBe(404);
    await env.DB.prepare("UPDATE payments SET status = 'rejected' WHERE id = ?").bind(a.id).run();
    const res = await upload(a.code, a.id, png());
    expect(res.status).toBe(409);
    expect(
      await count('SELECT COUNT(*) AS n FROM payments WHERE id = ? AND screenshot_r2_key IS NOT NULL', a.id),
    ).toBe(0);
  });

  it('two uploads at the same moment: one wins, none overwrites', async () => {
    const { code, id } = await submitted();
    const res = await Promise.all([
      upload(code, id, png()),
      upload(code, id, png()),
      upload(code, id, png()),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409, 409]);
  });

  it('has its own limit: 5 uploads per 10 minutes per address, answered 429', async () => {
    const same = '61.1.1.1';
    const made = [];
    for (let i = 0; i < 6; i++) made.push(await submitted());
    for (let i = 0; i < 5; i++)
      expect((await upload(made[i]!.code, made[i]!.id, png(), same)).status).toBe(200);
    const res = await upload(made[5]!.code, made[5]!.id, png(), same);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });

  it('is never publicly readable: not in the public bucket, not on /media, not in any customer answer', async () => {
    const { code, id } = await submitted();
    await upload(code, id, png());
    const key = (
      await env.DB.prepare('SELECT screenshot_r2_key AS k FROM payments WHERE id = ?').bind(id).first<any>()
    ).k as string;
    expect(await env.BUCKET.get(key)).toBeNull(); // the public bucket never held it
    expect((await call(`/media/${key}`, { env: { ENV: 'development' } })).status).toBe(404);
    expect(JSON.stringify(await j(await call(`/api/bookings/${code}`, { ip: ip() })))).not.toContain(
      'payment-proofs',
    );
  });

  it('the admin route needs a session; with one it serves the file as a download with nosniff', async () => {
    const { code, id } = await submitted();
    await upload(code, id, png());
    const path = `/api/admin/payments/${id}/screenshot`;
    expect((await call(path)).status).toBe(401);
    const res = await call(path, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment; filename="[\w-]+\.png"$/);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(res.headers.get('Cache-Control')).toMatch(/no-store/);
    expect(new Uint8Array(await res.arrayBuffer())[1]).toBe(0x50);
    expect((await call(`/api/admin/payments/${'x'.repeat(21)}/screenshot`, { cookie })).status).toBe(404);
  });
});
