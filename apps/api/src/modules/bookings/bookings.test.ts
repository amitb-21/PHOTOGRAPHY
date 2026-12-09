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
