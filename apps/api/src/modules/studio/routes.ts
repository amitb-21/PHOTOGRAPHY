import { Hono } from 'hono';
import { settingsInput, testimonialInput } from '@studio/shared';
import type { AppEnv } from '../../env';
import { parseBody } from '../../lib/http';
import { studioFromEnv } from './compose';

const svc = (c: { env: AppEnv['Bindings']; get: (k: 'events') => AppEnv['Variables']['events'] }) =>
  studioFromEnv(c.env, c.get('events'));

/** Admin routes (the caller mounts these behind the sign-in check). */
export const studioRoutes = new Hono<AppEnv>();
studioRoutes.get('/settings', async (c) => c.json(await svc(c).settings()));
studioRoutes.put('/settings', async (c) => {
  await svc(c).saveSettings(await parseBody(c, settingsInput));
  return c.json({ ok: true });
});
studioRoutes.get('/testimonials', async (c) => c.json({ testimonials: await svc(c).listTestimonials() }));
studioRoutes.post('/testimonials', async (c) =>
  c.json(await svc(c).createTestimonial(await parseBody(c, testimonialInput)), 201),
);
studioRoutes.put('/testimonials/:id', async (c) => {
  await svc(c).updateTestimonial(c.req.param('id'), await parseBody(c, testimonialInput));
  return c.json({ ok: true });
});
studioRoutes.delete('/testimonials/:id', async (c) => {
  await svc(c).deleteTestimonial(c.req.param('id'));
  return c.json({ ok: true });
});

/** Public reads. */
export const studioPublicRoutes = new Hono<AppEnv>();
studioPublicRoutes.get('/site', async (c) => c.json(await svc(c).publicSite()));
studioPublicRoutes.get('/testimonials', async (c) =>
  c.json({ testimonials: await svc(c).publicTestimonials() }),
);
