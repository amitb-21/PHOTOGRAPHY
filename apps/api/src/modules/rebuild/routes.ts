import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { ApiError } from '../../lib/http';
import { memoryLimiter } from '../../lib/ratelimit';
import { REBUILD_HOOK_FAILED, REBUILD_RATE_LIMITED } from './errors';
import { rebuildFromEnv } from './compose';

export const rebuildRoutes = new Hono<AppEnv>();

const manualLimit = memoryLimiter(3, 60);

rebuildRoutes.get('/rebuild', async (c) => c.json(await rebuildFromEnv(c.env).state()));

/** Start a site build right now (the "Rebuild site" button). Saves already trigger builds on their own. */
rebuildRoutes.post('/rebuild', async (c) => {
  const rl = await manualLimit.hit(`rebuild:${c.get('adminId')}`);
  if (!rl.ok)
    throw new ApiError(
      429,
      REBUILD_RATE_LIMITED,
      'Rebuilds are limited to 3 per minute',
      {},
      {
        'Retry-After': String(rl.retryAfter),
      },
    );
  if (!(await rebuildFromEnv(c.env).force()))
    throw new ApiError(
      502,
      REBUILD_HOOK_FAILED,
      'The build could not be started. It will be retried automatically within 5 minutes.',
    );
  return c.json({ ok: true });
});
