import type { Clock } from '../../lib/clock';
import type { RebuildRepository } from './repository';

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

export interface RebuildServiceDeps {
  repo: RebuildRepository;
  hook: RebuildHook;
  clock: Clock;
}

export function createRebuildService({ repo, hook, clock }: RebuildServiceDeps) {
  async function fire() {
    try {
      await hook.trigger();
      return true;
    } catch (err) {
      console.error('rebuild hook failed; will retry on the next cron', err);
      await repo.markPending(); // never lose an edit
      return false;
    }
  }
  return {
    /**
     * Called after any admin write that changes the public site. When `waitUntil` is given, the hook call runs
     * after the response is sent (admin saves stay fast).
     */
    async request(waitUntil?: (p: Promise<unknown>) => void): Promise<RebuildDecision> {
      const now = clock.now();
      const claimed = await repo.claimIfDue(
        now.toISOString(),
        new Date(now.getTime() - REBUILD_MIN_GAP_MS).toISOString(),
      );
      if (!claimed) {
        await repo.markPending();
        return 'pending';
      }
      const job = fire();
      if (waitUntil) waitUntil(job);
      else await job;
      return 'now';
    },
    /** Every 5 minutes: if an edit is waiting, start the build and clear the flag. Returns whether it fired. */
    async runPending(): Promise<boolean> {
      if (!(await repo.claimPending(clock.now().toISOString()))) return false;
      return fire();
    },
    /** Manual "Rebuild now" button: ignores the 2-minute gap. */
    async force(): Promise<boolean> {
      await repo.stamp(clock.now().toISOString());
      return fire();
    },
    state: () => repo.state(),
  };
}
export type RebuildService = ReturnType<typeof createRebuildService>;
