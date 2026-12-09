import { env } from 'cloudflare:test';
import { createApp } from '../src/app';
import { hashPassword } from '../src/modules/auth';

export const ORIGIN = 'http://localhost:8787';
export const app = createApp();

export function call(
  path: string,
  init: RequestInit & {
    json?: unknown;
    cookie?: string;
    origin?: string | null;
    ip?: string;
    env?: Record<string, unknown>;
  } = {},
) {
  const headers = new Headers(init.headers);
  if (init.json !== undefined) headers.set('Content-Type', 'application/json');
  if (init.cookie) headers.set('Cookie', init.cookie);
  if (init.origin !== null) headers.set('Origin', init.origin ?? ORIGIN);
  if (init.ip) headers.set('CF-Connecting-IP', init.ip);
  const body = init.json !== undefined ? JSON.stringify(init.json) : init.body;
  return app.fetch(new Request('http://localhost:8787' + path, { ...init, headers, body }), {
    ...env,
    ...init.env,
  } as typeof env);
}

let n = 0;
export const uid = () => `t${String(++n).padStart(20, '0')}`;

export async function makeAdmin(
  email = 'owner@example.com',
  password = 'correct-horse-battery',
  iterations = 1000,
) {
  const h = await hashPassword(password, iterations);
  await env.DB.prepare(
    'INSERT INTO admin_users (id, email, password_hash, password_salt, iterations) VALUES (?,?,?,?,?)',
  )
    .bind(uid(), email, h.hash, h.salt, h.iterations)
    .run();
  return { email, password };
}

export const cookieFrom = (res: Response) => (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';

export async function login(ip = '9.9.9.9', creds?: { email: string; password: string }) {
  const c = creds ?? (await makeAdmin(`a${uid()}@example.com`));
  const res = await call('/api/admin/auth/login', { method: 'POST', json: c, ip });
  return { res, cookie: cookieFrom(res), ...c };
}

/** Smallest valid-looking WebP prefix plus filler: 'RIFF' <size> 'WEBP'. */
export function webpBytes(n = 64): Uint8Array {
  const b = new Uint8Array(Math.max(n, 12)).fill(7);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(b.buffer).setUint32(4, b.length - 8, true);
  b.set([0x57, 0x45, 0x42, 0x50], 8);
  return b;
}
