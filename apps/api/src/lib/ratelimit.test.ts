import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { call } from '../../test/helpers';
import { housekeeping } from '../cron';
import wrangler from '../../wrangler.toml?raw';
import type { Env } from '../env';
import { hashIp } from './iphash';
import {
  LIMITS,
  WINDOWS,
  attemptGuard,
  bindingName,
  limiterFor,
  windowLimiter,
  writeLimiter,
  type LimitGroup,
} from './ratelimit';

const groups = Object.keys(LIMITS) as LimitGroup[];
const fake = (success: boolean) => {
  const keys: string[] = [];
  const binding = { limit: async ({ key }: { key: string }) => (keys.push(key), { success }) };
  return { keys, binding: binding as RateLimit };
};

/** The `[[env.production.ratelimits]]` blocks as wrangler.toml declares them. */
const declared = wrangler
  .split('[[env.production.ratelimits]]')
  .slice(1)
  .map((block) => ({
    name: /name = "([^"]+)"/.exec(block)?.[1],
    namespace: /namespace_id = "(\d+)"/.exec(block)?.[1],
    limit: Number(/limit = (\d+)/.exec(block)?.[1]),
    period: Number(/period = (\d+)/.exec(block)?.[1]),
  }));

afterEach(() => vi.restoreAllMocks());

describe('rate limiting', () => {
  it('wrangler.toml declares, for production, the binding every group needs', () => {
    for (const group of groups)
      expect(declared.find((d) => d.name === bindingName(group))).toMatchObject({
        limit: LIMITS[group],
        period: 60,
      });
    expect(new Set(declared.map((d) => d.namespace)).size).toBe(declared.length);
  });

  it('in production every group counts through its binding, keyed by group and address', async () => {
    for (const group of groups) {
      const { keys, binding } = fake(false);
      const env = { ENV: 'production', [bindingName(group)]: binding } as unknown as Env;
      expect(await limiterFor(env, group).hit('1.2.3.4')).toEqual({ ok: false, retryAfter: 60 });
      expect(keys).toEqual([`${group}:1.2.3.4`]);
    }
  });

  it('in production a missing binding is an error, never the in-memory limiter', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(limiterFor({ ENV: 'production' } as Env, 'booking').hit('x')).rejects.toMatchObject({
      status: 500,
      code: 'COMMON_MISCONFIGURED',
    });
  });

  it('local development counts in memory and ignores any binding', async () => {
    const { keys, binding } = fake(false);
    const env = { ENV: 'development', LIMIT_3: binding } as unknown as Env;
    const limiter = limiterFor(env, 'enquiry');
    for (let i = 0; i < 3; i++) expect((await limiter.hit('mem')).ok).toBe(true);
    expect((await limiter.hit('mem')).ok).toBe(false);
    expect(keys).toEqual([]);
  });
});

describe('longer windows, counted in D1', () => {
  const secret = 'test-only-secret-for-windows-0123456789';
  const clock = (start = 1_900_000_000_000) => {
    let t = start;
    return { now: () => t, pass: (seconds: number) => void (t += seconds * 1000), at: () => t };
  };
  const rows = async (like: string) =>
    (await env.DB.prepare('SELECT key FROM rate_windows WHERE key LIKE ?').bind(like).all<{ key: string }>())
      .results;

  it('keeps the agreed windows', () => {
    expect(WINDOWS).toEqual({
      booking: { limit: 5, seconds: 600 },
      quote: { limit: 3, seconds: 600 },
      enquiry: { limit: 3, seconds: 60 },
      pay: { limit: 10, seconds: 600 },
      screenshot: { limit: 5, seconds: 600 },
    });
  });

  it('holds for the whole window and opens again after it', async () => {
    const c = clock();
    const limiter = windowLimiter(env.DB, 'w1', WINDOWS.booking, secret, c.now);
    for (let i = 0; i < 5; i++) expect(await limiter.hit('9.9.9.1')).toEqual({ ok: true });
    expect(await limiter.hit('9.9.9.1')).toEqual({ ok: false, retryAfter: 600 });
    c.pass(120); // past the burst limit's minute: still refused
    expect(await limiter.hit('9.9.9.1')).toEqual({ ok: false, retryAfter: 480 });
    expect((await limiter.hit('9.9.9.2')).ok).toBe(true); // another address
    c.pass(480);
    expect(await limiter.hit('9.9.9.1')).toEqual({ ok: true });
  });

  it('stores the address only as its HMAC', async () => {
    await windowLimiter(env.DB, 'w2', WINDOWS.quote, secret).hit('9.9.9.3');
    expect(await rows('w2:%')).toEqual([{ key: `w2:${await hashIp(secret, '9.9.9.3')}` }]);
  });

  it('a burst refused by the minute limit costs no database write', async () => {
    const refusing = { ENV: 'production', DB: env.DB, IP_HASH_SECRET: secret, LIMIT_5: fake(false).binding };
    const before = (await rows('booking:%')).length;
    expect((await writeLimiter(refusing as unknown as Env, 'booking').hit('9.9.9.4')).ok).toBe(false);
    expect((await rows('booking:%')).length).toBe(before);
  });

  it.each([
    ['/api/bookings', 'booking', 'BOOKINGS_RATE_LIMITED'],
    ['/api/quote-requests', 'quote', 'BOOKINGS_RATE_LIMITED'],
    ['/api/enquiries', 'enquiry', 'ENQUIRIES_RATE_LIMITED'],
  ] as const)('%s refuses once its window is used up', async (path, group, code) => {
    const ip = `9.8.7.${WINDOWS[group].limit}${group.length}`;
    // as if the window had been filled earlier: the minute limit alone would let this through
    await env.DB.prepare('INSERT INTO rate_windows (key, window_start, count) VALUES (?, ?, ?)')
      .bind(`${group}:${await hashIp(env.IP_HASH_SECRET, ip)}`, Date.now() - 5_000, WINDOWS[group].limit)
      .run();
    const bodies = {
      booking: {
        packageId: 'x'.repeat(21),
        days: [{ date: '2030-01-01' }],
        hours: 6,
        addons: [],
        customer: { name: 'A', phone: '9876543210', email: 'a@x.in' },
        method: 'upi',
        priceVersion: 1,
        expectedTotal: 1,
        turnstileToken: 'ok',
      },
      quote: {
        name: 'A',
        phone: '9876543210',
        email: 'a@x.in',
        eventType: 'Wedding',
        dates: ['2030-01-01'],
        location: 'Puri',
        notes: '',
        turnstileToken: 'ok',
      },
      enquiry: { name: 'A', phone: '9876543210', eventType: 'Wedding', turnstileToken: 'ok' },
    };
    const res = await call(path, { method: 'POST', json: bodies[group], ip });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(code);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('5 wrong phone numbers in an hour lock the action for an hour', async () => {
    const c = clock();
    const guard = attemptGuard(env.DB, c.now);
    for (let i = 0; i < 4; i++) await guard.fail('b1:cancel');
    expect(await guard.lockedFor('b1:cancel')).toBe(0);
    await guard.fail('b1:cancel');
    expect(await guard.lockedFor('b1:cancel')).toBe(3600);
    expect(await guard.lockedFor('b1:reschedule')).toBe(0);
    c.pass(3599);
    expect(await guard.lockedFor('b1:cancel')).toBe(1);
    c.pass(2);
    expect(await guard.lockedFor('b1:cancel')).toBe(0);
    await guard.fail('b1:cancel'); // a new hour starts from one, not from five
    expect(await guard.lockedFor('b1:cancel')).toBe(0);
  });

  it('wrong tries spread over more than an hour do not add up', async () => {
    const c = clock();
    const guard = attemptGuard(env.DB, c.now);
    for (let i = 0; i < 4; i++) await guard.fail('b2:cancel');
    c.pass(3601);
    await guard.fail('b2:cancel');
    expect(await guard.lockedFor('b2:cancel')).toBe(0);
  });

  it('the hourly job drops old counters and keeps running locks', async () => {
    const now = Date.now();
    const add = (key: string, start: number, until: number | null) =>
      env.DB.prepare('INSERT INTO rate_windows (key, window_start, count, locked_until) VALUES (?,?,1,?)')
        .bind(key, start, until)
        .run();
    await add('old:a', now - 2 * 3600_000, null);
    await add('old:locked', now - 2 * 3600_000, now + 60_000);
    await add('old:fresh', now - 60_000, null);
    await housekeeping(env, new Date(now));
    expect((await rows('old:%')).map((r) => r.key).sort()).toEqual(['old:fresh', 'old:locked']);
  });
});
