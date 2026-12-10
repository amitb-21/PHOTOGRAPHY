import { galleryCreateBody, gallerySettingsBody } from '@studio/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { parseBody } from '../../lib/http';
import { galleriesFromEnv } from './compose';

/** Admin (the caller mounts these behind the sign-in check). */
export const galleriesAdminRoutes = new Hono<AppEnv>();
galleriesAdminRoutes.get('/galleries', async (c) =>
  c.json(await galleriesFromEnv(c.env).list(c.req.query('bookingId') || undefined)),
);
galleriesAdminRoutes.post('/galleries', async (c) => {
  const body = await parseBody(c, galleryCreateBody);
  return c.json(await galleriesFromEnv(c.env).create(body), 201);
});
galleriesAdminRoutes.get('/galleries/:id', async (c) =>
  c.json(await galleriesFromEnv(c.env).get(c.req.param('id'))),
);
galleriesAdminRoutes.put('/galleries/:id', async (c) => {
  const body = await parseBody(c, gallerySettingsBody);
  return c.json(await galleriesFromEnv(c.env).update(c.req.param('id'), body));
});
