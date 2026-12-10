import type { Env } from '../env';

/**
 * Per-endpoint limiter. Production uses the Workers Rate Limiting binding (needs verifying on the owner's account);
 * locally a fixed-window in-memory stub with the same interface. Never backed by D1 writes (ARCHITECTURE rule 7).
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

const loginMemory = memoryLimiter(5, 60);
export function loginLimiter(env: Env): Limiter {
  return env.LOGIN_LIMITER ? bindingLimiter(env.LOGIN_LIMITER, 60) : loginMemory;
}

export const clientIp = (req: Request) => req.headers.get('CF-Connecting-IP') ?? 'local';

/** Public booking endpoints: per client address, so one visitor cannot flood holds or the owner's inbox. */
const bookingMemory = memoryLimiter(5, 600);
const quoteMemory = memoryLimiter(3, 600);
const viewMemory = memoryLimiter(30, 60);
const payMemory = memoryLimiter(10, 600);
export const viewLimiter = (): Limiter => viewMemory;
export const payLimiter = (): Limiter => payMemory;
const shotMemory = memoryLimiter(5, 600);
export const screenshotLimiter = (): Limiter => shotMemory;
export const bookingLimiter = (): Limiter => bookingMemory;
export const quoteLimiter = (): Limiter => quoteMemory;

/**
 * Wrong-guess guard for actions that need a second factor (the phone number on a booking). After `max` wrong tries
 * inside `windowSec`, that key is locked for `lockSec`, even for the right answer, so the number cannot be guessed.
 * Per isolate like the other memory limiters; production should back it with a binding (NEEDS_OWNER_ACCOUNT.md).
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
