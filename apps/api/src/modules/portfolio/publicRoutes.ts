import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { portfolioFromEnv } from './compose';

/** Read-only content for the static build and for client fetches: published and visible rows only. */
export const portfolioPublicRoutes = new Hono<AppEnv>();
const svc = (c: { env: AppEnv['Bindings']; get: (k: 'events') => AppEnv['Variables']['events'] }) =>
  portfolioFromEnv(c.env, c.get('events'));

portfolioPublicRoutes.get('/categories', async (c) =>
  c.json({ categories: await svc(c).publicCategories() }),
);
portfolioPublicRoutes.get('/stories', async (c) =>
  c.json({ stories: await svc(c).publicStories(c.req.query('category'), c.req.query('featured') === '1') }),
);
portfolioPublicRoutes.get('/stories/:slug', async (c) =>
  c.json(await svc(c).publicStory(c.req.param('slug'))),
);
portfolioPublicRoutes.get('/videos', async (c) => c.json({ videos: await svc(c).publicFilms() }));
