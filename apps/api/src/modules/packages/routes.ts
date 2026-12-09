import { Hono } from 'hono';
import {
  addonInput,
  availabilityQuery,
  dateLimitInput,
  estimateBody,
  packageInput,
  pricingSettingsInput,
  teamInput,
  tierInput,
} from '@studio/shared';
import type { AppEnv } from '../../env';
import { ApiError, parseBody } from '../../lib/http';
import { packagesFromEnv } from './compose';

type Ctx = { env: AppEnv['Bindings']; get: (k: 'events') => AppEnv['Variables']['events'] };
const svc = (c: Ctx) => packagesFromEnv(c.env, c.get('events'));

/** Admin routes (the caller mounts these behind the sign-in check). */
export const packagesRoutes = new Hono<AppEnv>();
const ok = { ok: true };

packagesRoutes.get('/tiers', async (c) => c.json({ tiers: await svc(c).listTiers() }));
packagesRoutes.post('/tiers', async (c) =>
  c.json(await svc(c).createTier((await parseBody(c, tierInput)).name), 201),
);
packagesRoutes.put('/tiers/:id', async (c) => {
  await svc(c).renameTier(c.req.param('id'), (await parseBody(c, tierInput)).name);
  return c.json(ok);
});
packagesRoutes.delete('/tiers/:id', async (c) => {
  await svc(c).deleteTier(c.req.param('id'));
  return c.json(ok);
});

packagesRoutes.get('/teams', async (c) => c.json({ teams: await svc(c).listTeams() }));
packagesRoutes.post('/teams', async (c) =>
  c.json(await svc(c).createTeam(await parseBody(c, teamInput)), 201),
);
packagesRoutes.put('/teams/:id', async (c) => {
  await svc(c).updateTeam(c.req.param('id'), await parseBody(c, teamInput));
  return c.json(ok);
});

packagesRoutes.get('/packages', async (c) => c.json(await svc(c).adminPackages()));
packagesRoutes.post('/packages', async (c) =>
  c.json(await svc(c).createPackage(await parseBody(c, packageInput)), 201),
);
packagesRoutes.put('/packages/:id', async (c) => {
  await svc(c).updatePackage(c.req.param('id'), await parseBody(c, packageInput));
  return c.json(ok);
});
packagesRoutes.delete('/packages/:id', async (c) => {
  await svc(c).deletePackage(c.req.param('id'));
  return c.json(ok);
});

packagesRoutes.get('/addons', async (c) => c.json(await svc(c).adminAddons()));
packagesRoutes.post('/addons', async (c) =>
  c.json(await svc(c).createAddon(await parseBody(c, addonInput)), 201),
);
packagesRoutes.put('/addons/:id', async (c) => {
  await svc(c).updateAddon(c.req.param('id'), await parseBody(c, addonInput));
  return c.json(ok);
});
packagesRoutes.delete('/addons/:id', async (c) => {
  await svc(c).deleteAddon(c.req.param('id'));
  return c.json(ok);
});

packagesRoutes.get('/date-blocks', async (c) => c.json(await svc(c).dateBlocks()));
packagesRoutes.post('/date-blocks', async (c) => {
  await svc(c).setDateLimit(await parseBody(c, dateLimitInput));
  return c.json(ok, 201);
});
packagesRoutes.delete('/date-blocks/:id', async (c) => {
  await svc(c).deleteDateBlock(c.req.param('id'));
  return c.json(ok);
});

packagesRoutes.get('/pricing-settings', async (c) => c.json(await svc(c).pricingSettings()));
packagesRoutes.put('/pricing-settings', async (c) =>
  c.json(await svc(c).savePricingSettings(await parseBody(c, pricingSettingsInput))),
);

/**
 * Live endpoints (docs/API.md): prices, free dates and the estimate. Never cached anywhere, so a customer
 * never sees an old price or an old free date.
 */
export const packagesLiveRoutes = new Hono<AppEnv>();
packagesLiveRoutes.use('*', async (c, next) => {
  await next();
  c.res.headers.set('Cache-Control', 'no-store');
});
packagesLiveRoutes.get('/prices', async (c) => c.json(await svc(c).prices()));
packagesLiveRoutes.get('/availability', async (c) => {
  const q = availabilityQuery.safeParse(c.req.query());
  if (!q.success) {
    const issue = q.error.issues[0];
    throw new ApiError(
      400,
      'COMMON_INVALID_REQUEST',
      `${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'invalid'}`,
    );
  }
  return c.json(await svc(c).availability(q.data));
});
packagesLiveRoutes.post('/estimate', async (c) =>
  c.json(await svc(c).estimate(await parseBody(c, estimateBody))),
);

/** Public read for the static build. */
export const packagesPublicRoutes = new Hono<AppEnv>();
packagesPublicRoutes.get('/packages', async (c) => c.json(await svc(c).publicPackages()));
