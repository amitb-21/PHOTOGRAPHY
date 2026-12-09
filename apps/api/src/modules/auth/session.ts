import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv, Env } from '../../env';
import { ApiError } from '../../lib/http';
import { authFromEnv } from './compose';
import { AUTH_BAD_ORIGIN } from './errors';
import { SESSION_DAYS } from './service';

export const SESSION_COOKIE = 'session';

/** Secure is decided by config, not by the request scheme: always on in production. */
export const cookieSecure = (env: Env) => env.ENV === 'production' || env.COOKIE_SECURE === 'true';

export function setSessionCookie(c: Context<AppEnv>, token: string, expires: Date) {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(c.env),
    sameSite: 'Strict',
    path: '/',
    expires,
  });
}
export const clearSessionCookie = (c: Context<AppEnv>) =>
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: cookieSecure(c.env) });

export const sessionToken = (c: Context) => getCookie(c, SESSION_COOKIE);

/** Everything after this needs a signed-in admin. */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const s = await authFromEnv(c.env).requireSession(sessionToken(c));
  c.set('adminId', s.adminId);
  await next();
};

/** CSRF defence on top of SameSite=Strict: mutating requests must come from an allowed Origin. */
export const originCheck: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next();
  const origin = c.req.header('Origin');
  const allowed = c.env.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (!origin || !allowed.includes(origin)) throw new ApiError(403, AUTH_BAD_ORIGIN, 'Origin not allowed');
  await next();
};

export { SESSION_DAYS };
