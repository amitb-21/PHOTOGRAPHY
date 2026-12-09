import { nanoid } from 'nanoid';
import type { Clock } from '../../lib/clock';
import type { Mailer } from '../../lib/email';
import { ApiError } from '../../lib/http';
import type { Limiter } from '../../lib/ratelimit';
import { DEFAULT_ITERATIONS, hashPassword, randomToken, sha256Hex, verifyPassword } from './crypto';
import {
  AUTH_INVALID_CREDENTIALS,
  AUTH_INVALID_TOKEN,
  AUTH_LOCKED,
  AUTH_RATE_LIMITED,
  AUTH_UNAUTHORIZED,
} from './errors';
import type { AuthRepository, UserRow } from './repository';

export const LOCKOUT_FAILURES = 10;
export const LOCKOUT_WINDOW_MS = 15 * 60_000;
export const RESET_TTL_MS = 30 * 60_000;
export const SESSION_DAYS = 30;
const DAY_MS = 86_400_000;

export interface AuthServiceDeps {
  repo: AuthRepository;
  clock: Clock;
  mailer: Mailer;
  /** One limiter for sign-in, reset and password-change attempts (5 a minute per key). */
  limiter: Limiter;
}

const stored = (u: UserRow) => ({ hash: u.passwordHash, salt: u.passwordSalt, iterations: u.iterations });

export function createAuthService({ repo, clock, mailer, limiter }: AuthServiceDeps) {
  async function limit(key: string) {
    const rl = await limiter.hit(key);
    if (!rl.ok)
      throw new ApiError(
        429,
        AUTH_RATE_LIMITED,
        'Too many attempts. Try again shortly.',
        {},
        {
          'Retry-After': String(rl.retryAfter),
        },
      );
  }

  return {
    /** Checks the password. Throws when rate limited, locked out or wrong; returns the admin id when right. */
    async login(input: { email: string; password: string; ip: string }): Promise<string> {
      const ip = `ip:${input.ip}`;
      const em = `email:${input.email}`;
      await limit(ip);

      const now = clock.now();
      const since = new Date(now.getTime() - LOCKOUT_WINDOW_MS).toISOString();
      if ((await repo.worstFailureCount([ip, em], since)) >= LOCKOUT_FAILURES)
        throw new ApiError(
          429,
          AUTH_LOCKED,
          'Too many failed attempts. Try again in 15 minutes.',
          {},
          {
            'Retry-After': String(LOCKOUT_WINDOW_MS / 1000),
          },
        );

      const user = await repo.userByEmail(input.email);
      // Unknown email still burns a derive so response time doesn't reveal which emails exist.
      const ok = user
        ? await verifyPassword(input.password, stored(user))
        : (await hashPassword(input.password, DEFAULT_ITERATIONS), false);
      if (!ok || !user) {
        await repo.recordFailures(ip, em, now.toISOString());
        throw new ApiError(401, AUTH_INVALID_CREDENTIALS, 'Wrong email or password');
      }
      await repo.clearFailures(ip, em);
      return user.id;
    },

    async startSession(adminId: string): Promise<{ token: string; expires: Date }> {
      const now = clock.now();
      const token = randomToken(32);
      const expires = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
      await repo.insertSession(await sha256Hex(token), adminId, expires.toISOString(), now.toISOString());
      return { token, expires };
    },

    async endSession(token: string | undefined): Promise<void> {
      if (token) await repo.deleteSession(await sha256Hex(token));
    },

    /** Who is signed in, or null. */
    async whoIs(token: string | undefined) {
      if (!token) return null;
      return (await repo.findSession(await sha256Hex(token), clock.now().toISOString())) ?? null;
    },

    /** Throws 401 unless the token is a live session. */
    async requireSession(token: string | undefined) {
      const s = await this.whoIs(token);
      if (!s) throw new ApiError(401, AUTH_UNAUTHORIZED, 'Sign in required');
      return s;
    },

    /** Sends a reset link when the email belongs to an admin. Says nothing about whether it did. */
    async requestReset(input: { email: string; ip: string; linkBase: string }): Promise<void> {
      await limit(`reset:${input.ip}`);
      const user = await repo.emailOf(input.email);
      if (!user) return;
      const token = randomToken(32);
      const now = clock.now();
      await repo.insertResetToken(
        nanoid(),
        user.id,
        await sha256Hex(token),
        new Date(now.getTime() + RESET_TTL_MS).toISOString(),
      );
      await mailer.send({
        to: user.email,
        subject: 'Reset your admin password',
        text: `Open this link within 30 minutes to choose a new password:\n${input.linkBase}/admin/reset?token=${token}\n\nIf you didn't ask for this, ignore this email.`,
      });
    },

    async confirmReset(input: { token: string; newPassword: string }): Promise<void> {
      const nowIso = clock.now().toISOString();
      const row = await repo.findResetToken(await sha256Hex(input.token), nowIso);
      if (!row) throw new ApiError(400, AUTH_INVALID_TOKEN, 'This link is invalid or has expired');
      await repo.applyReset(row.id, row.adminId, await hashPassword(input.newPassword), nowIso);
    },

    /** Changes the password; every other session ends, the one in use (`sessionToken`) stays. */
    async changePassword(input: {
      adminId: string;
      currentPassword: string;
      newPassword: string;
      sessionToken: string | undefined;
    }): Promise<void> {
      await limit(`change:${input.adminId}`);
      const user = await repo.userById(input.adminId);
      if (!user || !(await verifyPassword(input.currentPassword, stored(user))))
        throw new ApiError(401, AUTH_INVALID_CREDENTIALS, 'Current password is wrong');
      await repo.applyChange(
        input.adminId,
        await hashPassword(input.newPassword),
        await sha256Hex(input.sessionToken ?? ''),
        clock.now().toISOString(),
      );
    },
  };
}
export type AuthService = ReturnType<typeof createAuthService>;
