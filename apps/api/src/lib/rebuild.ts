import type { Env } from '../env';

/**
 * Called after any admin write that can change the public site.
 * Step 7: flag it (the 5-minute cron picks it up). Step 8 adds the "fire now if >2 min since the last build" path.
 */
export async function requestRebuild(env: Env): Promise<void> {
  await env.DB.prepare('UPDATE settings SET rebuild_pending = 1 WHERE id = 1').run();
}
