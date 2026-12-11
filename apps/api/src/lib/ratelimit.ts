import { isDev, type Env } from '../env';
import { ApiError } from './http';
import { hashIp } from './iphash';

/**
 * Per-endpoint limiter. Production uses the Workers Rate Limiting binding (needs verifying on the owner's account);
 * local development and tests use a fixed-window in-memory one with the same interface. D1 is written only for the
 * few longer windows further down (ARCHITECTURE rule 7).
 */
export interface Limiter {
  /** true if allowed; otherwise how many seconds to wait. */
  hit(key: string): Promise<{ ok: true } | { ok: false; retryAfter: number }>;
}

export function memoryLimiter(limit: number, windowSec: number, now: () => number = Date.now): Limiter {
  const buckets = new Map<string, { start: number; count: number }>();
  return {
    async hit(key) {
      const t = now();
      const b = buckets.get(key);
      if (!b || t - b.start >= windowSec * 1000) {
        buckets.set(key, { start: t, count: 1 });
        return { ok: true };
      }
      if (b.count < limit) {
        b.count++;
        return { ok: true };
      }
      return { ok: false, retryAfter: Math.max(1, Math.ceil((b.start + windowSec * 1000 - t) / 1000)) };
    },
  };
}

export function bindingLimiter(binding: RateLimit, windowSec: number): Limiter {
  return {
    async hit(key) {
      const { success } = await binding.limit({ key });
      return success ? { ok: true } : { ok: false, retryAfter: windowSec };
    },
  };
}

/** Every limited endpoint group, in requests a minute per address (docs/API.md → Rate limits). */
export const LIMITS = {
  login: 5,
  booking: 5,
  quote: 3,
  view: 30,
  pay: 5,
  screenshot: 5,
  change: 3, // cancel and reschedule requests
  enquiry: 3,
  rebuild: 3,
  unlock: 5, // a gallery PIN
  select: 30, // saving gallery picks
} as const;
export type LimitGroup = keyof typeof LIMITS;

/** The binding that counts a group in production: one per number, shared, with the group in the key. */
export const bindingName = (group: LimitGroup) => `LIMIT_${LIMITS[group]}` as const;

const memory = new Map<LimitGroup, Limiter>();

/**
 * Production counts with the Workers Rate Limiting binding (DECISIONS #32). The in-memory limiter is only for
 * local development and tests: in production a missing binding is an error, never a quiet fallback.
 */
export function limiterFor(env: Env, group: LimitGroup): Limiter {
  if (isDev(env)) {
    let l = memory.get(group);
    if (!l) memory.set(group, (l = memoryLimiter(LIMITS[group], 60)));
    return l;
  }
  const name = bindingName(group);
  return {
    async hit(key) {
      const binding = env[name];
      if (!binding) {
        console.error(`${name} is not bound: add it to [env.production] in wrangler.toml`);
        throw new ApiError(500, 'COMMON_MISCONFIGURED', 'This is not set up yet. Please contact the studio.');
      }
      return bindingLimiter(binding, 60).hit(`${group}:${key}`);
    },
  };
}

export const clientIp = (req: Request) => req.headers.get('CF-Connecting-IP') ?? 'local';

// ---------------------------------------------------------------- longer windows, counted in D1
// The binding counts over a minute at most. The low-volume writes keep their longer windows in D1 (DECISIONS #37):
// one row per key. The binding is asked first, so a flood is stopped before it costs a database write.

export const WINDOWS = {
  booking: { limit: 5, seconds: 600 },
  quote: { limit: 3, seconds: 600 },
  enquiry: { limit: 3, seconds: 60 },
  pay: { limit: 10, seconds: 600 },
  screenshot: { limit: 5, seconds: 600 },
} as const;
/** The wrong-phone-number lock on cancel and reschedule. */
export const PHONE_TRIES = { max: 5, seconds: 3600, lockSeconds: 3600 } as const;
/** A counter whose window started this long ago, and holds no lock, is of no use to anyone. */
export const WINDOW_KEEP_MS = 3600_000;

type Now = () => number;

/** A fixed window from the first hit. The address is stored only as its HMAC (lib/iphash.ts). */
export function windowLimiter(
  db: D1Database,
  name: string,
  rule: { limit: number; seconds: number },
  secret: string | undefined,
  now: Now = Date.now,
): Limiter {
  return {
    async hit(ip) {
      const key = `${name}:${await hashIp(secret, ip)}`;
      const t = now();
      const cut = t - rule.seconds * 1000;
      const row = await db
        .prepare(
          `INSERT INTO rate_windows (key, window_start, count) VALUES (?1, ?2, 1)
             ON CONFLICT(key) DO UPDATE SET
               count = CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END,
               window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END
           RETURNING count, window_start AS start`,
        )
        .bind(key, t, cut)
        .first<{ count: number; start: number }>();
      if (row!.count <= rule.limit) return { ok: true };
      return { ok: false, retryAfter: Math.max(1, Math.ceil((row!.start - cut) / 1000)) };
    },
  };
}

/** The per-minute burst limit, then the longer window. */
export function writeLimiter(env: Env, group: keyof typeof WINDOWS, now: Now = Date.now): Limiter {
  const burst = limiterFor(env, group);
  const window = windowLimiter(env.DB, group, WINDOWS[group], env.IP_HASH_SECRET, now);
  return {
    async hit(ip) {
      const first = await burst.hit(ip);
      return first.ok ? window.hit(ip) : first;
    },
  };
}

/**
 * Wrong-guess guard for actions that need a second factor (the phone number on a booking). After `max` wrong tries
 * inside the window, that key is locked, even for the right answer, so the number cannot be guessed.
 */
export interface AttemptGuard {
  /** Seconds left on a lock, or 0 when the key may try. */
  lockedFor(key: string): Promise<number>;
  fail(key: string): Promise<void>;
}
export function attemptGuard(
  db: D1Database,
  now: Now = Date.now,
  rule: { max: number; seconds: number; lockSeconds: number } = PHONE_TRIES,
  /** Keeps one use's keys apart from another's. */
  prefix = 'phone',
): AttemptGuard {
  const { max, seconds, lockSeconds } = rule;
  return {
    async lockedFor(key) {
      const row = await db
        .prepare('SELECT locked_until AS until FROM rate_windows WHERE key = ?')
        .bind(`${prefix}:${key}`)
        .first<{ until: number | null }>();
      return row?.until && row.until > now() ? Math.ceil((row.until - now()) / 1000) : 0;
    },
    async fail(key) {
      const t = now();
      await db
        .prepare(
          `INSERT INTO rate_windows (key, window_start, count) VALUES (?1, ?2, 1)
             ON CONFLICT(key) DO UPDATE SET
               count = CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END,
               window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END,
               locked_until = CASE WHEN (CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END) >= ?4
                                   THEN ?5 ELSE locked_until END`,
        )
        .bind(`${prefix}:${key}`, t, t - seconds * 1000, max, t + lockSeconds * 1000)
        .run();
    },
  };
}

/** Hourly: drop counters that no longer limit anything. */
export const purgeWindows = (db: D1Database, now: number) =>
  db
    .prepare(
      'DELETE FROM rate_windows WHERE window_start < ?1 AND (locked_until IS NULL OR locked_until < ?2)',
    )
    .bind(now - WINDOW_KEEP_MS, now)
    .run();
