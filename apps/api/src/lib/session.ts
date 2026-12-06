import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Env } from '../env';
import { randomToken, sha256Hex } from './crypto';

export const SESSION_COOKIE = 'session';
export const SESSION_DAYS = 30;
const DAY_MS = 86_400_000;

type AppCtx = Context<{ Bindings: Env; Variables: { adminId: string } }>;

/** Secure is decided by config, not by the request scheme: always on in production. */
export const cookieSecure = (env: Env) => env.ENV === 'production' || env.COOKIE_SECURE === 'true';

export async function createSession(c: AppCtx, adminId: string, now = new Date()) {
  const token = randomToken(32);
  const expires = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
  await c.env.DB.prepare('INSERT INTO sessions (id, admin_id, expires_at, created_at) VALUES (?,?,?,?)')
    .bind(await sha256Hex(token), adminId, expires.toISOString(), now.toISOString())
    .run();
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(c.env),
    sameSite: 'Strict',
    path: '/',
    expires,
  });
}

export async function destroySession(c: AppCtx) {
  const token = getCookie(c, SESSION_COOKIE);
  if (token)
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?')
      .bind(await sha256Hex(token))
      .run();
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: cookieSecure(c.env) });
}

export async function lookupSession(env: Env, token: string | undefined, now = new Date()) {
  if (!token) return null;
  const row = await env.DB.prepare(
    'SELECT s.admin_id AS adminId, u.email AS email FROM sessions s JOIN admin_users u ON u.id = s.admin_id WHERE s.id = ? AND s.expires_at > ?',
  )
    .bind(await sha256Hex(token), now.toISOString())
    .first<{ adminId: string; email: string }>();
  return row ?? null;
}

export const unauthorized = (c: Context) =>
  c.json({ error: { code: 'unauthorized', message: 'Sign in required' } }, 401);

export const requireAdmin: MiddlewareHandler<{ Bindings: Env; Variables: { adminId: string } }> = async (
  c,
  next,
) => {
  const s = await lookupSession(c.env, getCookie(c, SESSION_COOKIE));
  if (!s) return unauthorized(c);
  c.set('adminId', s.adminId);
  await next();
};

/** CSRF defence on top of SameSite=Strict: mutating requests must come from an allowed Origin. */
export const originCheck: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next();
  const origin = c.req.header('Origin');
  const allowed = c.env.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (!origin || !allowed.includes(origin)) {
    return c.json({ error: { code: 'bad_origin', message: 'Origin not allowed' } }, 403);
  }
  await next();
};
