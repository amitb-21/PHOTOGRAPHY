import { galleryCreateBody, gallerySettingsBody, gallerySlotsBody, galleryThumbQuery } from '@studio/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { ApiError, parseBody } from '../../lib/http';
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

/** Uploading: slots in batches, then for each photo the preview and the thumbnail as raw WebP bodies. */
galleriesAdminRoutes.post('/galleries/:id/slots', async (c) => {
  const { paths } = await parseBody(c, gallerySlotsBody);
  return c.json(await galleriesFromEnv(c.env).slots(c.req.param('id'), paths));
});
const upload = (c: { req: { raw: Request; header(name: string): string | undefined } }) => ({
  body: c.req.raw.body,
  length: c.req.header('Content-Length'),
});
galleriesAdminRoutes.put('/galleries/:id/photos/:photoId/preview', async (c) =>
  c.json(await galleriesFromEnv(c.env).putPreview(c.req.param('id'), c.req.param('photoId'), upload(c))),
);
galleriesAdminRoutes.put('/galleries/:id/photos/:photoId/thumb', async (c) => {
  const size = galleryThumbQuery.safeParse(c.req.query());
  if (!size.success) throw new ApiError(400, 'COMMON_INVALID_REQUEST', 'width and height are needed');
  const { id, photoId } = c.req.param();
  return c.json(await galleriesFromEnv(c.env).putThumb(id, photoId, upload(c), size.data));
});
