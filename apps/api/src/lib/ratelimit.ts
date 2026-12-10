import { isDev, type Env } from '../env';
import { ApiError } from './http';

/**
 * Per-endpoint limiter. Production uses the Workers Rate Limiting binding (needs verifying on the owner's account);
 * local development and tests use a fixed-window in-memory one with the same interface. Never backed by D1 writes
 * (ARCHITECTURE rule 7).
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

/**
 * Wrong-guess guard for actions that need a second factor (the phone number on a booking). After `max` wrong tries
 * inside `windowSec`, that key is locked for `lockSec`, even for the right answer, so the number cannot be guessed.
 * It counts failures and locks for an hour, which the binding cannot do, so it is per isolate even in production
 * (NEEDS_OWNER_ACCOUNT.md).
 */
export interface AttemptGuard {
  /** Seconds left on a lock, or 0 when the key may try. */
  lockedFor(key: string): number;
  fail(key: string): void;
}
export function attemptGuard(
  max = 5,
  windowSec = 3600,
  lockSec = 3600,
  now: () => number = Date.now,
): AttemptGuard {
  const fails = new Map<string, number[]>();
  const locks = new Map<string, number>();
  return {
    lockedFor(key) {
      const until = locks.get(key);
      if (!until) return 0;
      if (now() >= until) {
        locks.delete(key);
        fails.delete(key);
        return 0;
      }
      return Math.ceil((until - now()) / 1000);
    },
    fail(key) {
      const t = now();
      const recent = (fails.get(key) ?? []).filter((x) => t - x < windowSec * 1000);
      recent.push(t);
      fails.set(key, recent);
      if (recent.length >= max) locks.set(key, t + lockSec * 1000);
    },
  };
}
const phoneMemory = attemptGuard();
export const phoneGuard = (): AttemptGuard => phoneMemory;
