import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { changePasswordBody, loginBody, resetConfirmBody, resetRequestBody } from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Env } from '../env';
import { DEFAULT_ITERATIONS, hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { sendMail } from '../lib/email';
import { clientIp, loginLimiter } from '../lib/ratelimit';
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  lookupSession,
  requireAdmin,
  unauthorized,
} from '../lib/session';

export const LOCKOUT_FAILURES = 10;
export const LOCKOUT_WINDOW_MS = 15 * 60_000;
export const RESET_TTL_MS = 30 * 60_000;

type App = { Bindings: Env; Variables: { adminId: string } };
const err = (code: string, message: string) => ({ error: { code, message } });

export const auth = new Hono<App>();

auth.post('/login', async (c) => {
  const parsed = loginBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(err('invalid_request', 'Email and password are required'), 400);
  const { email, password } = parsed.data;
  const ip = `ip:${clientIp(c.req.raw)}`;
  const em = `email:${email}`;

  const rl = await loginLimiter(c.env).hit(ip);
  if (!rl.ok) {
    c.header('Retry-After', String(rl.retryAfter));
    return c.json(err('rate_limited', 'Too many attempts. Try again shortly.'), 429);
  }

  const since = new Date(Date.now() - LOCKOUT_WINDOW_MS).toISOString();
  const counts = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n FROM login_failures WHERE subject IN (?,?) AND at > ? GROUP BY subject ORDER BY n DESC LIMIT 1',
  )
    .bind(ip, em, since)
    .first<{ n: number }>();
  if ((counts?.n ?? 0) >= LOCKOUT_FAILURES) {
    c.header('Retry-After', String(LOCKOUT_WINDOW_MS / 1000));
    return c.json(err('locked', 'Too many failed attempts. Try again in 15 minutes.'), 429);
  }

  const user = await c.env.DB.prepare(
    'SELECT id, password_hash, password_salt, iterations FROM admin_users WHERE email = ?',
  )
    .bind(email)
    .first<{ id: string; password_hash: string; password_salt: string; iterations: number }>();
  // Unknown email still burns a derive so response time doesn't reveal which emails exist.
  const ok = user
    ? await verifyPassword(password, {
        hash: user.password_hash,
        salt: user.password_salt,
        iterations: user.iterations,
      })
    : (await hashPassword(password, DEFAULT_ITERATIONS), false);

  if (!ok || !user) {
    await c.env.DB.prepare('INSERT INTO login_failures (subject, at) VALUES (?,?), (?,?)')
      .bind(ip, new Date().toISOString(), em, new Date().toISOString())
      .run();
    return c.json(err('invalid_credentials', 'Wrong email or password'), 401);
  }

  await c.env.DB.prepare('DELETE FROM login_failures WHERE subject IN (?,?)').bind(ip, em).run();
  await createSession(c, user.id);
  return c.json({ ok: true, email });
});

auth.post('/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

auth.get('/me', async (c) => {
  const s = await lookupSession(c.env, getCookie(c, SESSION_COOKIE));
  return s ? c.json({ email: s.email }) : unauthorized(c);
});

auth.post('/password-reset/request', async (c) => {
  const parsed = resetRequestBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(err('invalid_request', 'A valid email is required'), 400);
  const rl = await loginLimiter(c.env).hit(`reset:${clientIp(c.req.raw)}`);
  if (!rl.ok) {
    c.header('Retry-After', String(rl.retryAfter));
    return c.json(err('rate_limited', 'Too many attempts. Try again shortly.'), 429);
  }
  const user = await c.env.DB.prepare('SELECT id, email FROM admin_users WHERE email = ?')
    .bind(parsed.data.email)
    .first<{ id: string; email: string }>();
  if (user) {
    const token = randomToken(32);
    const now = Date.now();
    await c.env.DB.prepare(
      'INSERT INTO password_reset_tokens (id, admin_id, token_hash, expires_at) VALUES (?,?,?,?)',
    )
      .bind(nanoid(), user.id, await sha256Hex(token), new Date(now + RESET_TTL_MS).toISOString())
      .run();
    const base = c.req.header('Origin') ?? c.env.ALLOWED_ORIGINS.split(',')[0]!.trim();
    await sendMail(c.env, {
      to: user.email,
      subject: 'Reset your admin password',
      text: `Open this link within 30 minutes to choose a new password:\n${base}/admin/reset?token=${token}\n\nIf you didn't ask for this, ignore this email.`,
    });
  }
  // Same answer whether or not the email exists.
  return c.json({ ok: true });
});

auth.post('/password-reset/confirm', async (c) => {
  const parsed = resetConfirmBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(err('invalid_request', parsed.error.issues[0]?.message ?? 'Invalid request'), 400);
  const nowIso = new Date().toISOString();
  const row = await c.env.DB.prepare(
    'SELECT id, admin_id AS adminId FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
  )
    .bind(await sha256Hex(parsed.data.token), nowIso)
    .first<{ id: string; adminId: string }>();
  if (!row) return c.json(err('invalid_token', 'This link is invalid or has expired'), 400);

  const h = await hashPassword(parsed.data.newPassword);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(
      nowIso,
      row.id,
    ),
    c.env.DB.prepare(
      'UPDATE admin_users SET password_hash = ?, password_salt = ?, iterations = ?, updated_at = ? WHERE id = ?',
    ).bind(h.hash, h.salt, h.iterations, nowIso, row.adminId),
    c.env.DB.prepare('DELETE FROM sessions WHERE admin_id = ?').bind(row.adminId),
    c.env.DB.prepare('DELETE FROM login_failures'),
  ]);
  return c.json({ ok: true });
});

auth.post('/change-password', requireAdmin, async (c) => {
  const parsed = changePasswordBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json(err('invalid_request', parsed.error.issues[0]?.message ?? 'Invalid request'), 400);
  const adminId = c.get('adminId');
  const rl = await loginLimiter(c.env).hit(`change:${adminId}`);
  if (!rl.ok) {
    c.header('Retry-After', String(rl.retryAfter));
    return c.json(err('rate_limited', 'Too many attempts. Try again shortly.'), 429);
  }
  const user = await c.env.DB.prepare(
    'SELECT password_hash, password_salt, iterations FROM admin_users WHERE id = ?',
  )
    .bind(adminId)
    .first<{ password_hash: string; password_salt: string; iterations: number }>();
  const ok =
    user &&
    (await verifyPassword(parsed.data.currentPassword, {
      hash: user.password_hash,
      salt: user.password_salt,
      iterations: user.iterations,
    }));
  if (!ok) return c.json(err('invalid_credentials', 'Current password is wrong'), 401);

  const h = await hashPassword(parsed.data.newPassword);
  const nowIso = new Date().toISOString();
  // Keep this session, end every other one.
  const keep = await sha256Hex(getCookie(c, SESSION_COOKIE) ?? '');
  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE admin_users SET password_hash = ?, password_salt = ?, iterations = ?, updated_at = ? WHERE id = ?',
    ).bind(h.hash, h.salt, h.iterations, nowIso, adminId),
    c.env.DB.prepare('DELETE FROM sessions WHERE admin_id = ? AND id <> ?').bind(adminId, keep),
  ]);
  return c.json({ ok: true });
});

export { requireAdmin };
