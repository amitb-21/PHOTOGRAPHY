import { Hono } from 'hono';
import { changePasswordBody, loginBody, resetConfirmBody, resetRequestBody } from '@studio/shared';
import type { AppEnv } from '../../env';
import { ApiError } from '../../lib/http';
import { clientIp } from '../../lib/ratelimit';
import { authFromEnv } from './compose';
import { clearSessionCookie, requireAdmin, sessionToken, setSessionCookie } from './session';

const COMMON_INVALID_REQUEST = 'COMMON_INVALID_REQUEST';
const bad = (message: string) => new ApiError(400, COMMON_INVALID_REQUEST, message);

export const authRoutes = new Hono<AppEnv>();

authRoutes.post('/login', async (c) => {
  const parsed = loginBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw bad('Email and password are required');
  const { email, password } = parsed.data;
  const auth = authFromEnv(c.env);
  const adminId = await auth.login({ email, password, ip: clientIp(c.req.raw) });
  const { token, expires } = await auth.startSession(adminId);
  setSessionCookie(c, token, expires);
  return c.json({ ok: true, email });
});

authRoutes.post('/logout', async (c) => {
  await authFromEnv(c.env).endSession(sessionToken(c));
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  const s = await authFromEnv(c.env).requireSession(sessionToken(c));
  return c.json({ email: s.email });
});

authRoutes.post('/password-reset/request', async (c) => {
  const parsed = resetRequestBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw bad('A valid email is required');
  await authFromEnv(c.env).requestReset({
    email: parsed.data.email,
    ip: clientIp(c.req.raw),
    linkBase: c.req.header('Origin') ?? c.env.ALLOWED_ORIGINS.split(',')[0]!.trim(),
  });
  // Same answer whether or not the email exists.
  return c.json({ ok: true });
});

authRoutes.post('/password-reset/confirm', async (c) => {
  const parsed = resetConfirmBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw bad(parsed.error.issues[0]?.message ?? 'Invalid request');
  await authFromEnv(c.env).confirmReset({
    token: parsed.data.token,
    newPassword: parsed.data.newPassword,
  });
  return c.json({ ok: true });
});

authRoutes.post('/change-password', requireAdmin, async (c) => {
  const parsed = changePasswordBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw bad(parsed.error.issues[0]?.message ?? 'Invalid request');
  await authFromEnv(c.env).changePassword({
    adminId: c.get('adminId'),
    currentPassword: parsed.data.currentPassword,
    newPassword: parsed.data.newPassword,
    sessionToken: sessionToken(c),
  });
  return c.json({ ok: true });
});
