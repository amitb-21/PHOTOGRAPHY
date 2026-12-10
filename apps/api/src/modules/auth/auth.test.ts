import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { outbox } from '../../lib/email';
import { memoryLimiter } from '../../lib/ratelimit';
import { call, cookieFrom, login, makeAdmin, uid } from '../../../test/helpers';

describe('login / session', () => {
  it('logs in, sets a hardened cookie, and /me works', async () => {
    const { res, cookie } = await login();
    expect(res.status).toBe(200);
    const set = res.headers.get('Set-Cookie')!;
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Strict/i);
    expect(set).toMatch(/Path=\//i);
    expect(set).toMatch(/Expires=/i);
    const me = await call('/api/admin/auth/me', { cookie });
    expect(me.status).toBe(200);
  });
  it('stores only a hash of the session token', async () => {
    const { cookie } = await login();
    const token = cookie.split('=')[1]!;
    const hit = await env.DB.prepare('SELECT id FROM sessions WHERE id = ?').bind(token).first();
    expect(hit).toBeNull();
  });
  it('Secure flag follows config, not the request scheme', async () => {
    const c = await makeAdmin(`s${uid()}@example.com`);
    const prod = await call('/api/admin/auth/login', {
      method: 'POST',
      json: c,
      ip: '1.1.1.1',
      env: { ENV: 'production', COOKIE_SECURE: 'false', LIMIT_5: { limit: async () => ({ success: true }) } },
    });
    expect(prod.headers.get('Set-Cookie')).toMatch(/Secure/i); // production is always Secure
    const secure = await call('/api/admin/auth/login', {
      method: 'POST',
      json: c,
      ip: '1.1.1.2',
      env: { COOKIE_SECURE: 'true' },
    });
    expect(secure.headers.get('Set-Cookie')).toMatch(/Secure/i);
    const dev = await call('/api/admin/auth/login', { method: 'POST', json: c, ip: '1.1.1.3' }); // http:// request, dev config
    expect(dev.headers.get('Set-Cookie')).not.toMatch(/Secure/i);
  });
  it('rejects wrong passwords and unknown users with the same answer', async () => {
    const c = await makeAdmin(`w${uid()}@example.com`);
    const a = await call('/api/admin/auth/login', {
      method: 'POST',
      json: { ...c, password: 'nope-nope-nope' },
      ip: '2.2.2.1',
    });
    const b = await call('/api/admin/auth/login', {
      method: 'POST',
      json: { email: 'ghost@example.com', password: 'nope-nope-nope' },
      ip: '2.2.2.2',
    });
    expect(a.status).toBe(401);
    expect(await a.json()).toEqual(await b.json());
  });
  it('expired sessions are refused', async () => {
    const { cookie } = await login();
    await env.DB.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    expect((await call('/api/admin/auth/me', { cookie })).status).toBe(401);
  });
  it('logout deletes the session', async () => {
    const { cookie } = await login();
    expect((await call('/api/admin/auth/logout', { method: 'POST', cookie })).status).toBe(200);
    expect((await call('/api/admin/auth/me', { cookie })).status).toBe(401);
  });
});

describe('origin check', () => {
  it('blocks mutating requests with a missing or foreign Origin', async () => {
    const c = await makeAdmin(`o${uid()}@example.com`);
    const none = await call('/api/admin/auth/login', {
      method: 'POST',
      json: c,
      origin: null,
      ip: '3.3.3.1',
    });
    expect(none.status).toBe(403);
    const evil = await call('/api/admin/auth/login', {
      method: 'POST',
      json: c,
      origin: 'https://evil.example',
      ip: '3.3.3.2',
    });
    expect(evil.status).toBe(403);
    expect(((await evil.json()) as { error: { code: string } }).error.code).toBe('AUTH_BAD_ORIGIN');
  });
  it('lets GETs through without an Origin', async () => {
    expect((await call('/api/admin/auth/me', { origin: null })).status).toBe(401); // reached the handler
  });
});

describe('rate limit and lockout', () => {
  it('6th login attempt in a minute from one IP is 429 with Retry-After', async () => {
    const ip = '4.4.4.4';
    const codes: number[] = [];
    let last!: Response;
    for (let i = 0; i < 6; i++) {
      last = await call('/api/admin/auth/login', {
        method: 'POST',
        json: { email: 'x@example.com', password: 'wrong-wrong' },
        ip,
      });
      codes.push(last.status);
    }
    expect(codes.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(codes[5]).toBe(429);
    expect(Number(last.headers.get('Retry-After'))).toBeGreaterThan(0);
  });
  it('locks an account after 10 failures in 15 minutes, even from new IPs, and clears on success', async () => {
    const c = await makeAdmin(`l${uid()}@example.com`);
    for (let i = 0; i < 10; i++) {
      const r = await call('/api/admin/auth/login', {
        method: 'POST',
        json: { ...c, password: 'wrong-wrong' },
        ip: `5.5.${Math.floor(i / 4)}.${i}`,
      });
      expect(r.status).toBe(401);
    }
    const locked = await call('/api/admin/auth/login', { method: 'POST', json: c, ip: '5.5.9.9' });
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as { error: { code: string } }).error.code).toBe('AUTH_LOCKED');

    // 15 minutes later the old failures no longer count; a success clears the counter
    await env.DB.prepare("UPDATE login_failures SET at = '2000-01-01T00:00:00.000Z'").run();
    expect((await call('/api/admin/auth/login', { method: 'POST', json: c, ip: '5.5.9.10' })).status).toBe(
      200,
    );
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_failures WHERE subject = ?')
      .bind(`email:${c.email}`)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
  });
  it('memoryLimiter window resets', async () => {
    let t = 0;
    const l = memoryLimiter(2, 60, () => t);
    expect((await l.hit('k')).ok).toBe(true);
    expect((await l.hit('k')).ok).toBe(true);
    const blocked = await l.hit('k');
    expect(blocked.ok).toBe(false);
    t = 61_000;
    expect((await l.hit('k')).ok).toBe(true);
  });
});

describe('password reset', () => {
  const tokenFromMail = () => /token=([A-Za-z0-9_-]+)/.exec(outbox.at(-1)!.text)![1]!;

  it('emails a single-use link and sets the new password; old sessions die', async () => {
    const { email, cookie } = await login('6.6.6.1');
    const req = await call('/api/admin/auth/password-reset/request', {
      method: 'POST',
      json: { email },
      ip: '6.6.6.2',
    });
    expect(req.status).toBe(200);
    const token = tokenFromMail();
    const stored = await env.DB.prepare('SELECT token_hash FROM password_reset_tokens').all<{
      token_hash: string;
    }>();
    expect(stored.results.some((r) => r.token_hash === token)).toBe(false); // only a hash is stored

    const ok = await call('/api/admin/auth/password-reset/confirm', {
      method: 'POST',
      json: { token, newPassword: 'brand-new-password' },
      ip: '6.6.6.3',
    });
    expect(ok.status).toBe(200);
    expect((await call('/api/admin/auth/me', { cookie })).status).toBe(401);
    expect(
      (
        await call('/api/admin/auth/login', {
          method: 'POST',
          json: { email, password: 'brand-new-password' },
          ip: '6.6.6.4',
        })
      ).status,
    ).toBe(200);

    const again = await call('/api/admin/auth/password-reset/confirm', {
      method: 'POST',
      json: { token, newPassword: 'another-new-password' },
      ip: '6.6.6.5',
    });
    expect(again.status).toBe(400); // single use
  });
  it('rejects an expired token', async () => {
    const { email } = await login('6.7.6.1');
    await call('/api/admin/auth/password-reset/request', { method: 'POST', json: { email }, ip: '6.7.6.2' });
    const token = tokenFromMail();
    await env.DB.prepare("UPDATE password_reset_tokens SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    const r = await call('/api/admin/auth/password-reset/confirm', {
      method: 'POST',
      json: { token, newPassword: 'brand-new-password' },
      ip: '6.7.6.3',
    });
    expect(r.status).toBe(400);
  });
  it('does not reveal whether an email exists', async () => {
    const before = outbox.length;
    const r = await call('/api/admin/auth/password-reset/request', {
      method: 'POST',
      json: { email: 'nobody@example.com' },
      ip: '6.8.6.1',
    });
    expect(r.status).toBe(200);
    expect(outbox.length).toBe(before);
  });
  it('enforces the minimum password length', async () => {
    const r = await call('/api/admin/auth/password-reset/confirm', {
      method: 'POST',
      json: { token: 'a'.repeat(40), newPassword: 'short' },
      ip: '6.9.6.1',
    });
    expect(r.status).toBe(400);
  });
});

describe('dev-only routes', () => {
  it('are available in development', async () => {
    expect((await call('/api/dev/outbox')).status).toBe(200);
    const bench = await call('/api/dev/pbkdf2-bench');
    expect(bench.status).toBe(200);
    expect(((await bench.json()) as { results: unknown[] }).results).toHaveLength(4);
  });
  it('return 404 in production config', async () => {
    for (const path of [
      '/api/dev/outbox',
      '/api/dev/pbkdf2-bench',
      '/media/photos/' + 'a'.repeat(21) + '-640.webp',
    ]) {
      const r = await call(path, { env: { ENV: 'production' } });
      expect(r.status, path).toBe(404);
    }
  });
});

describe('cookie round-trip helper', () => {
  it('cookieFrom extracts name=value', () => {
    expect(cookieFrom(new Response(null, { headers: { 'Set-Cookie': 'session=abc; Path=/' } }))).toBe(
      'session=abc',
    );
  });
});

describe('change password', () => {
  it('needs a session, the current password, and 16+ characters; ends other sessions', async () => {
    const a = await login('7.7.7.1');
    const other = await call('/api/admin/auth/login', {
      method: 'POST',
      json: { email: a.email, password: a.password },
      ip: '7.7.7.2',
    });
    const otherCookie = cookieFrom(other);
    const url = '/api/admin/auth/change-password';
    const body = (currentPassword: string, newPassword: string) => ({
      method: 'POST',
      json: { currentPassword, newPassword },
      cookie: a.cookie,
      ip: '7.7.7.3',
    });

    expect(
      (await call(url, { method: 'POST', json: { currentPassword: 'x', newPassword: 'x'.repeat(20) } }))
        .status,
    ).toBe(401); // no session
    expect((await call(url, body(a.password, 'too-short-123'))).status).toBe(400);
    expect((await call(url, body('wrong-current-password', 'a-new-long-passphrase'))).status).toBe(401);
    expect((await call(url, body(a.password, 'a-new-long-passphrase'))).status).toBe(200);

    expect((await call('/api/admin/auth/me', { cookie: a.cookie })).status).toBe(200); // this session survives
    expect((await call('/api/admin/auth/me', { cookie: otherCookie })).status).toBe(401); // others end
    expect(
      (
        await call('/api/admin/auth/login', {
          method: 'POST',
          json: { email: a.email, password: 'a-new-long-passphrase' },
          ip: '7.7.7.4',
        })
      ).status,
    ).toBe(200);
  });
});
