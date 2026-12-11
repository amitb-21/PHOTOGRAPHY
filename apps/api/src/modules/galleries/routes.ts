import {
  galleryCreateBody,
  galleryDeliverBody,
  gallerySelectionsBody,
  galleryPrintsBody,
  gallerySettingsBody,
  gallerySlotsBody,
  gallerySubmitBody,
  galleryThumbQuery,
  galleryUnlockBody,
} from '@studio/shared';
import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../../env';
import { ApiError, parseBody } from '../../lib/http';
import { clientIp } from '../../lib/ratelimit';
import { cookieSecure } from '../auth';
import { galleriesFromEnv, galleryAccessFromEnv } from './compose';
import { PASS_COOKIE, PASS_DAYS } from './session';

/** Admin (the caller mounts these behind the sign-in check). */
export const galleriesAdminRoutes = new Hono<AppEnv>();
galleriesAdminRoutes.get('/galleries', async (c) =>
  c.json(
    await galleriesFromEnv(c.env, c.get('events')).list(
      c.req.query('bookingId') || undefined,
      c.req.query('locked') === '1',
    ),
  ),
);
galleriesAdminRoutes.post('/galleries', async (c) => {
  const body = await parseBody(c, galleryCreateBody);
  return c.json(await galleriesFromEnv(c.env, c.get('events')).create(body), 201);
});
// before "/galleries/:id", which would take these as ids
galleriesAdminRoutes.get('/galleries/alerts', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).alerts()),
);
galleriesAdminRoutes.get('/galleries/storage', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).storageUse()),
);
galleriesAdminRoutes.delete('/galleries/:id', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).remove(c.req.param('id'))),
);
galleriesAdminRoutes.post('/galleries/:id/deliver', async (c) => {
  const { url } = await parseBody(c, galleryDeliverBody);
  return c.json(await galleriesFromEnv(c.env, c.get('events')).deliver(c.req.param('id'), url));
});
galleriesAdminRoutes.get('/galleries/:id', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).get(c.req.param('id'))),
);
galleriesAdminRoutes.put('/galleries/:id', async (c) => {
  const body = await parseBody(c, gallerySettingsBody);
  return c.json(await galleriesFromEnv(c.env, c.get('events')).update(c.req.param('id'), body));
});

/** Uploading: slots in batches, then for each photo the preview and the thumbnail as raw WebP bodies. */
galleriesAdminRoutes.post('/galleries/:id/slots', async (c) => {
  const { paths } = await parseBody(c, gallerySlotsBody);
  return c.json(await galleriesFromEnv(c.env, c.get('events')).slots(c.req.param('id'), paths));
});
const upload = (c: { req: { raw: Request; header(name: string): string | undefined } }) => ({
  body: c.req.raw.body,
  length: c.req.header('Content-Length'),
});
galleriesAdminRoutes.put('/galleries/:id/photos/:photoId/preview', async (c) =>
  c.json(
    await galleriesFromEnv(c.env, c.get('events')).putPreview(
      c.req.param('id'),
      c.req.param('photoId'),
      upload(c),
    ),
  ),
);
galleriesAdminRoutes.put('/galleries/:id/photos/:photoId/thumb', async (c) => {
  const size = galleryThumbQuery.safeParse(c.req.query());
  if (!size.success) throw new ApiError(400, 'COMMON_INVALID_REQUEST', 'width and height are needed');
  const { id, photoId } = c.req.param();
  return c.json(await galleriesFromEnv(c.env, c.get('events')).putThumb(id, photoId, upload(c), size.data));
});

/** What was picked, and the print sizes the owner gives. */
galleriesAdminRoutes.get('/galleries/:id/selection', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).selection(c.req.param('id'))),
);
galleriesAdminRoutes.put('/galleries/:id/prints', async (c) => {
  const body = await parseBody(c, galleryPrintsBody);
  return c.json(await galleriesFromEnv(c.env, c.get('events')).setPrints(c.req.param('id'), body));
});

/** The owner lets the customer change a sent selection. */
galleriesAdminRoutes.post('/galleries/:id/reopen', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).reopen(c.req.param('id'))),
);

/** The owner lifts a wrong-PIN lock. */
galleriesAdminRoutes.post('/galleries/:id/unlock', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).unlockPins(c.req.param('id'))),
);

galleriesAdminRoutes.post('/galleries/:id/share', async (c) =>
  c.json(await galleriesFromEnv(c.env, c.get('events')).share(c.req.param('id'))),
);

/** Customers: no account, a PIN. The caller mounts these under /api with the origin check. */
export const galleriesLiveRoutes = new Hono<AppEnv>();
galleriesLiveRoutes.use('/galleries/*', async (c, next) => {
  await next();
  c.res.headers.set('Cache-Control', 'no-store');
});
galleriesLiveRoutes.post('/galleries/:id/unlock', async (c) => {
  const { pin } = await parseBody(c, galleryUnlockBody);
  const id = c.req.param('id');
  const pass = await galleryAccessFromEnv(c.env, c.get('events')).unlock(id, pin, clientIp(c.req.raw));
  setCookie(c, PASS_COOKIE, pass, {
    httpOnly: true,
    secure: cookieSecure(c.env),
    sameSite: 'Lax',
    path: `/api/galleries/${id}`, // sent to this gallery's addresses only
    maxAge: PASS_DAYS * 86_400,
  });
  return c.json({ ok: true });
});
galleriesLiveRoutes.get('/galleries/:id', async (c) => {
  const json = await galleryAccessFromEnv(c.env, c.get('events')).view(
    c.req.param('id'),
    getCookie(c, PASS_COOKIE),
  );
  return c.body(json, 200, { 'Content-Type': 'application/json' });
});
galleriesLiveRoutes.put('/galleries/:id/selections', async (c) => {
  const { add, remove } = await parseBody(c, gallerySelectionsBody);
  const access = galleryAccessFromEnv(c.env, c.get('events'));
  return c.json(
    await access.save(c.req.param('id'), getCookie(c, PASS_COOKIE), add, remove, clientIp(c.req.raw)),
  );
});
galleriesLiveRoutes.post('/galleries/:id/submit', async (c) => {
  const { ids, cost } = await parseBody(c, gallerySubmitBody);
  const access = galleryAccessFromEnv(c.env, c.get('events'));
  return c.json(
    await access.submit(c.req.param('id'), getCookie(c, PASS_COOKIE), ids, cost, clientIp(c.req.raw)),
  );
});
