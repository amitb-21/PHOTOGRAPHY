import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runScheduled } from '../../cron';
import { fixedClock } from '../../lib/clock';
import { call, login } from '../../../test/helpers';
import { REBUILD_MIN_GAP_MS, decideRebuild, rebuildFromEnv, urlHook, type RebuildHook } from './index';

// The old function-style calls, written once over the service so the cases below read as before.
type Deps = { hook?: RebuildHook; now?: Date; ctx?: { waitUntil(p: Promise<unknown>): void } };
const svc = (e: typeof env, d: Deps) =>
  rebuildFromEnv(e, { hook: d.hook, clock: d.now ? fixedClock(d.now) : undefined });
const requestRebuild = (e: typeof env, d: Deps = {}) =>
  svc(e, d).request(d.ctx ? (p) => d.ctx!.waitUntil(p) : undefined);
const runPendingRebuild = (e: typeof env, d: Deps = {}) => svc(e, d).runPending();
const forceRebuild = (e: typeof env, d: Deps = {}) => svc(e, d).force();

const T0 = new Date('2027-01-10T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const state = () =>
  env.DB.prepare(
    'SELECT rebuild_pending AS pending, last_rebuild_at AS last FROM settings WHERE id = 1',
  ).first<{ pending: number; last: string | null }>();
const reset = (last: string | null = null, pending = 0) =>
  env.DB.prepare('UPDATE settings SET last_rebuild_at = ?, rebuild_pending = ? WHERE id = 1')
    .bind(last, pending)
    .run();
const fakeHook = () => {
  const h = {
    calls: 0,
    trigger: vi.fn(async () => {
      h.calls++;
    }),
  };
  return h satisfies RebuildHook & { calls: number };
};
const failingHook = (): RebuildHook => ({
  trigger: async () => {
    throw new Error('boom');
  },
});

beforeEach(async () => {
  await reset();
  globalThis.__hookCalls.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('decideRebuild (pure debounce rule)', () => {
  it('fires when there was no earlier build', () => {
    expect(decideRebuild(null, T0)).toBe('now');
  });
  it('waits when the last build was within 2 minutes; fires only when it is MORE than 2 minutes ago', () => {
    expect(decideRebuild(T0.toISOString(), at(30_000))).toBe('pending');
    expect(decideRebuild(T0.toISOString(), at(REBUILD_MIN_GAP_MS))).toBe('pending'); // exactly 2 min: not "more than"
    expect(decideRebuild(T0.toISOString(), at(REBUILD_MIN_GAP_MS + 1))).toBe('now');
  });
  it('treats an unreadable timestamp as "never built"', () => {
    expect(decideRebuild('garbage', T0)).toBe('now');
  });
});

describe('requestRebuild (after an admin save)', () => {
  it('first save fires the hook and records last_rebuild_at', async () => {
    const hook = fakeHook();
    expect(await requestRebuild(env, { hook, now: T0 })).toBe('now');
    expect(hook.calls).toBe(1);
    expect(await state()).toEqual({ pending: 0, last: T0.toISOString() });
  });
  it('a second save within 2 minutes does not fire; it flags rebuild_pending', async () => {
    const hook = fakeHook();
    await requestRebuild(env, { hook, now: T0 });
    expect(await requestRebuild(env, { hook, now: at(60_000) })).toBe('pending');
    expect(hook.calls).toBe(1);
    expect(await state()).toEqual({ pending: 1, last: T0.toISOString() }); // last_rebuild_at unchanged
  });
  it('after more than 2 minutes the next save fires again and clears the flag', async () => {
    const hook = fakeHook();
    await requestRebuild(env, { hook, now: T0 });
    await requestRebuild(env, { hook, now: at(60_000) }); // pending
    expect(await requestRebuild(env, { hook, now: at(REBUILD_MIN_GAP_MS + 5_000) })).toBe('now');
    expect(hook.calls).toBe(2);
    expect((await state())?.pending).toBe(0);
  });
  it('two saves at the same instant start exactly one build', async () => {
    const hook = fakeHook();
    const results = await Promise.all([
      requestRebuild(env, { hook, now: T0 }),
      requestRebuild(env, { hook, now: T0 }),
    ]);
    expect(results.sort()).toEqual(['now', 'pending']);
    expect(hook.calls).toBe(1);
    expect((await state())?.pending).toBe(1);
  });
  it('a failing hook never loses the edit: pending stays set so the cron retries', async () => {
    await requestRebuild(env, { hook: failingHook(), now: T0 });
    expect((await state())?.pending).toBe(1);
  });
  it('with an ExecutionContext the hook runs after the response (waitUntil)', async () => {
    const hook = fakeHook();
    const jobs: Promise<unknown>[] = [];
    await requestRebuild(env, { hook, now: T0, ctx: { waitUntil: (p) => void jobs.push(p) } });
    expect(jobs).toHaveLength(1);
    await Promise.all(jobs);
    expect(hook.calls).toBe(1);
  });
});

describe('5-minute cron (runPendingRebuild)', () => {
  it('does nothing when nothing is pending', async () => {
    const hook = fakeHook();
    expect(await runPendingRebuild(env, { hook, now: T0 })).toBe(false);
    expect(hook.calls).toBe(0);
  });
  it('fires once for a pending edit and clears the flag; a second run does nothing', async () => {
    await reset(T0.toISOString(), 1);
    const hook = fakeHook();
    expect(await runPendingRebuild(env, { hook, now: at(5 * 60_000) })).toBe(true);
    expect(hook.calls).toBe(1);
    expect(await state()).toEqual({ pending: 0, last: at(5 * 60_000).toISOString() });
    expect(await runPendingRebuild(env, { hook, now: at(10 * 60_000) })).toBe(false);
    expect(hook.calls).toBe(1);
  });
  it('a failing hook leaves the flag set for the next run', async () => {
    await reset(T0.toISOString(), 1);
    expect(await runPendingRebuild(env, { hook: failingHook(), now: at(5 * 60_000) })).toBe(false);
    expect((await state())?.pending).toBe(1);
  });
  it('runScheduled dispatches the */5 cron to the (stubbed) local hook URL, and the hourly cron does not rebuild', async () => {
    await reset(T0.toISOString(), 1);
    await runScheduled('0 * * * *', env);
    expect(globalThis.__hookCalls).toEqual([]);
    await runScheduled('*/5 * * * *', env);
    expect(globalThis.__hookCalls).toEqual(['http://127.0.0.1:8788/rebuild']);
    expect((await state())?.pending).toBe(0);
  });
});

describe('urlHook', () => {
  it('POSTs to the configured URL and throws on a non-2xx answer or a missing URL', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    await urlHook('http://127.0.0.1:8788/rebuild').trigger();
    expect(spy).toHaveBeenCalledWith(
      'http://127.0.0.1:8788/rebuild',
      expect.objectContaining({ method: 'POST' }),
    );
    spy.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(urlHook('https://api.example.test/hook').trigger()).rejects.toThrow(/500/);
    await expect(urlHook(undefined).trigger()).rejects.toThrow(/REBUILD_HOOK_URL/);
  });
});

describe('admin rebuild endpoints', () => {
  it('need a session', async () => {
    expect((await call('/api/admin/rebuild')).status).toBe(401);
    expect((await call('/api/admin/rebuild', { method: 'POST', json: {} })).status).toBe(401);
  });
  it('GET reports the state; POST forces a build even inside the 2-minute window', async () => {
    const { cookie } = await login('12.1.1.1');
    await reset(new Date().toISOString(), 1);
    const st = await (await call('/api/admin/rebuild', { cookie })).json();
    expect(st).toMatchObject({ pending: true });
    const r = await call('/api/admin/rebuild', { method: 'POST', json: {}, cookie });
    expect(r.status).toBe(200);
    expect(globalThis.__hookCalls).toHaveLength(1);
    expect((await state())?.pending).toBe(0);
  });
  it('POST answers 502 when the hook is down, and the edit stays queued', async () => {
    const { cookie } = await login('12.1.1.2');
    const r = await call('/api/admin/rebuild', {
      method: 'POST',
      json: {},
      cookie,
      env: { REBUILD_HOOK_URL: '' },
    });
    expect(r.status).toBe(502);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe('REBUILD_HOOK_FAILED');
    expect((await state())?.pending).toBe(1);
  });
  it('is limited to 3 manual rebuilds a minute', async () => {
    const { cookie } = await login('12.1.1.3');
    const codes: number[] = [];
    for (let i = 0; i < 4; i++)
      codes.push((await call('/api/admin/rebuild', { method: 'POST', json: {}, cookie })).status);
    expect(codes[3]).toBe(429);
  });
});

describe('saving content triggers the hook through the real routes', () => {
  it('publishing a story fires immediately, a second save inside 2 minutes only flags', async () => {
    const { cookie } = await login('12.1.1.4');
    const api = (m: string, p: string, json?: unknown) => call('/api/admin' + p, { method: m, json, cookie });
    const cat = (await (
      await api('POST', '/categories', { name: 'Rebuild cat', visible: false })
    ).json()) as { id: string };
    await reset(null, 0);
    globalThis.__hookCalls.length = 0;
    const s = (await (
      await api('POST', '/stories', { categoryId: cat.id, title: 'Live one', published: true })
    ).json()) as { id: string };
    expect(globalThis.__hookCalls).toHaveLength(1);
    await api('PATCH', `/stories/${s.id}`, { featured: true });
    expect(globalThis.__hookCalls).toHaveLength(1); // still inside the 2-minute window
    expect((await state())?.pending).toBe(1);
  });
});

describe('forceRebuild', () => {
  it('records the time and clears pending on success', async () => {
    await reset(null, 1);
    expect(await forceRebuild(env, { hook: fakeHook(), now: T0 })).toBe(true);
    expect(await state()).toEqual({ pending: 0, last: T0.toISOString() });
  });
});
