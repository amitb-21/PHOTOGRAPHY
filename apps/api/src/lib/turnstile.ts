import type { Env } from '../env';
import { ApiError } from './http';

/** Checks the Cloudflare Turnstile token the browser got. A port, so tests and the local stack need no network. */
export interface Turnstile {
  verify(token: string, ip: string): Promise<boolean>;
}

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function realTurnstile(secret: string, fetcher: typeof fetch = fetch): Turnstile {
  return {
    async verify(token, ip) {
      const body = new URLSearchParams({ secret, response: token });
      if (ip && ip !== 'local') body.set('remoteip', ip);
      const res = await fetcher(SITEVERIFY, { method: 'POST', body }).catch(() => null);
      if (!res?.ok) return false; // when in doubt, a bot is not let in
      return ((await res.json().catch(() => ({}))) as { success?: boolean }).success === true;
    },
  };
}

/** Offline stand-in for local work: every token passes except the literal "fail". Never accepted in production. */
export const stubTurnstile: Turnstile = { verify: async (token) => token !== 'fail' };

/**
 * `TURNSTILE_SECRET` (Cloudflare's test secret locally, the studio's real one in production) turns the real check
 * on. `TURNSTILE_STUB=1` is the offline stand-in and only works when ENV is development or when running tests.
 */
export function turnstileFor(env: Env): Turnstile {
  if (env.TURNSTILE_SECRET) return realTurnstile(env.TURNSTILE_SECRET);
  if (env.TURNSTILE_STUB === '1' && env.ENV !== 'production') return stubTurnstile;
  // Fail closed: no secret in production means no booking, never a bypass.
  console.error(
    env.TURNSTILE_STUB === '1'
      ? 'TURNSTILE_STUB is set in production and ignored; set TURNSTILE_SECRET'
      : 'TURNSTILE_SECRET is not set; refusing public bookings',
  );
  throw new ApiError(500, 'COMMON_MISCONFIGURED', 'The human check is not set up on the server');
}
