import { Hono } from 'hono';
import { reorderBody } from '@studio/shared';
import type { AppEnv } from '../../env';
import { parseBody } from '../../lib/http';
import { createOrderingRepository } from './repository';
import { createOrderingService } from './service';

/** Admin route (the caller mounts it behind the sign-in check). */
export const orderingRoutes = new Hono<AppEnv>();
orderingRoutes.post('/reorder', async (c) => {
  const { table, ids } = await parseBody(c, reorderBody);
  await createOrderingService({ repo: createOrderingRepository(c.env.DB), events: c.get('events') }).reorder(
    table,
    ids,
  );
  return c.json({ ok: true });
});
