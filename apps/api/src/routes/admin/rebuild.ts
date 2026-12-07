import { Hono } from 'hono';
import type { Env } from '../../env';
import { errorBody } from '../../lib/http';
import { memoryLimiter } from '../../lib/ratelimit';
import { forceRebuild } from '../../lib/rebuild';

export const rebuild = new Hono<{ Bindings: Env; Variables: { adminId: string } }>();

const manualLimit = memoryLimiter(3, 60);

rebuild.get('/rebuild', async (c) => {
  const s = await c.env.DB.prepare(
    'SELECT rebuild_pending AS pending, last_rebuild_at AS lastRebuildAt FROM settings WHERE id = 1',
  ).first<{
    pending: number;
    lastRebuildAt: string | null;
  }>();
  return c.json({ pending: s?.pending === 1, lastRebuildAt: s?.lastRebuildAt ?? null });
});

/** Start a site build right now (the "Rebuild site" button). Saves already trigger builds on their own. */
rebuild.post('/rebuild', async (c) => {
  const rl = await manualLimit.hit(`rebuild:${c.get('adminId')}`);
  if (!rl.ok) {
    c.header('Retry-After', String(rl.retryAfter));
    return c.json(errorBody('rate_limited', 'Rebuilds are limited to 3 per minute'), 429);
  }
  const ok = await forceRebuild(c.env);
  if (!ok)
    return c.json(
      errorBody(
        'hook_failed',
        'The build could not be started. It will be retried automatically within 5 minutes.',
      ),
      502,
    );
  return c.json({ ok: true });
});
