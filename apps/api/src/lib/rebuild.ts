import type { Context } from 'hono';
import type { Env } from '../env';

/** A build is fired immediately only if the last one started more than this long ago; otherwise it is flagged for the cron. */
export const REBUILD_MIN_GAP_MS = 2 * 60_000;

export type RebuildDecision = 'now' | 'pending';

/** Pure debounce rule (ARCHITECTURE.md): "more than 2 minutes since the last build" fires now; anything else waits for the cron. */
export function decideRebuild(
  lastRebuildAt: string | null,
  now: Date,
  minGapMs = REBUILD_MIN_GAP_MS,
): RebuildDecision {
  if (!lastRebuildAt) return 'now';
  const last = Date.parse(lastRebuildAt);
  if (Number.isNaN(last)) return 'now';
  return now.getTime() - last > minGapMs ? 'now' : 'pending';
}

/**
 * The thing that starts a site build. Production: the Cloudflare Pages deploy hook URL (a POST starts a build).
 * Local: the same POST goes to apps/api/scripts/rebuild-watcher.mjs, which runs `astro build`. One code path.
 */
export interface RebuildHook {
  trigger(): Promise<void>;
}

export function urlHook(url: string | undefined): RebuildHook {
  return {
    async trigger() {
      if (!url) throw new Error('REBUILD_HOOK_URL is not set');
      const res = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Rebuild hook answered ${res.status}`);
    },
  };
}

export interface RebuildDeps {
  hook?: RebuildHook;
  now?: Date;
  /** When given, the hook call runs after the response is sent (admin saves stay fast). */
  ctx?: Pick<ExecutionContext, 'waitUntil'>;
}

export const execCtx = (c: Context) => {
  try {
    return c.executionCtx;
  } catch {
    return undefined; // no ExecutionContext (tests, scripts)
  }
};

async function fire(env: Env, hook: RebuildHook) {
  try {
    await hook.trigger();
    return true;
  } catch (err) {
    console.error('rebuild hook failed; will retry on the next cron', err);
    await env.DB.prepare('UPDATE settings SET rebuild_pending = 1 WHERE id = 1').run(); // never lose an edit
    return false;
  }
}

/**
 * Called after any admin write that changes the public site.
 * The claim is one conditional UPDATE, so two saves in the same instant start one build, not two.
 */
export async function requestRebuild(env: Env, deps: RebuildDeps = {}): Promise<RebuildDecision> {
  const now = deps.now ?? new Date();
  const cutoff = new Date(now.getTime() - REBUILD_MIN_GAP_MS).toISOString();
  const claimed = await env.DB.prepare(
    'UPDATE settings SET last_rebuild_at = ?, rebuild_pending = 0 WHERE id = 1 AND (last_rebuild_at IS NULL OR last_rebuild_at < ?)',
  )
    .bind(now.toISOString(), cutoff)
    .run();
  if (!claimed.meta.changes) {
    await env.DB.prepare('UPDATE settings SET rebuild_pending = 1 WHERE id = 1').run();
    return 'pending';
  }
  const job = fire(env, deps.hook ?? urlHook(env.REBUILD_HOOK_URL));
  if (deps.ctx) deps.ctx.waitUntil(job);
  else await job;
  return 'now';
}

/** Every 5 minutes: if an edit is waiting, start the build and clear the flag. Returns whether it fired. */
export async function runPendingRebuild(env: Env, deps: RebuildDeps = {}): Promise<boolean> {
  const now = deps.now ?? new Date();
  const claimed = await env.DB.prepare(
    'UPDATE settings SET rebuild_pending = 0, last_rebuild_at = ? WHERE id = 1 AND rebuild_pending = 1',
  )
    .bind(now.toISOString())
    .run();
  if (!claimed.meta.changes) return false;
  return fire(env, deps.hook ?? urlHook(env.REBUILD_HOOK_URL));
}

/** Manual "Rebuild now" button: ignores the 2-minute gap. */
export async function forceRebuild(env: Env, deps: RebuildDeps = {}): Promise<boolean> {
  const now = deps.now ?? new Date();
  await env.DB.prepare('UPDATE settings SET last_rebuild_at = ?, rebuild_pending = 0 WHERE id = 1')
    .bind(now.toISOString())
    .run();
  return fire(env, deps.hook ?? urlHook(env.REBUILD_HOOK_URL));
}
