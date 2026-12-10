import { Hono } from 'hono';
import {
  NANOID_RE,
  categoryInput,
  pendingPhotoInput,
  photoCompleteInput,
  photoUpdateInput,
  storyInput,
  storyPatch,
  uploadSize,
  videoInput,
} from '@studio/shared';
import type { AppEnv } from '../../env';
import { ApiError, parseBody } from '../../lib/http';
import { portfolioFromEnv } from './compose';

/** Admin routes (the caller mounts these behind the sign-in check). */
export const portfolioRoutes = new Hono<AppEnv>();
const svc = (c: { env: AppEnv['Bindings']; get: (k: 'events') => AppEnv['Variables']['events'] }) =>
  portfolioFromEnv(c.env, c.get('events'));
const bad = (message: string) => new ApiError(400, 'COMMON_INVALID_REQUEST', message);

// ---------------------------------------------------------------- categories
portfolioRoutes.get('/categories', async (c) => c.json({ categories: await svc(c).listCategories() }));
portfolioRoutes.post('/categories', async (c) =>
  c.json(await svc(c).createCategory(await parseBody(c, categoryInput)), 201),
);
portfolioRoutes.put('/categories/:id', async (c) => {
  await svc(c).updateCategory(c.req.param('id'), await parseBody(c, categoryInput));
  return c.json({ ok: true });
});
// Every ready photo of the category's stories, for the owner to edit them in one place.
portfolioRoutes.get('/categories/:id/photos', async (c) =>
  c.json({ photos: await svc(c).categoryPhotos(c.req.param('id')) }),
);
portfolioRoutes.delete('/categories/:id', async (c) => {
  await svc(c).deleteCategory(c.req.param('id'));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- stories
portfolioRoutes.get('/stories', async (c) =>
  c.json({ stories: await svc(c).listStories(c.req.query('categoryId')) }),
);
portfolioRoutes.get('/stories/:id', async (c) => c.json(await svc(c).story(c.req.param('id'))));
portfolioRoutes.post('/stories', async (c) =>
  c.json(await svc(c).createStory(await parseBody(c, storyInput)), 201),
);
portfolioRoutes.put('/stories/:id', async (c) => {
  await svc(c).updateStory(c.req.param('id'), await parseBody(c, storyInput));
  return c.json({ ok: true });
});
portfolioRoutes.patch('/stories/:id', async (c) => {
  await svc(c).patchStory(c.req.param('id'), await parseBody(c, storyPatch));
  return c.json({ ok: true });
});
portfolioRoutes.delete('/stories/:id', async (c) => {
  await svc(c).deleteStory(c.req.param('id'));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- photos
portfolioRoutes.post('/photos/pending', async (c) => {
  const p = await parseBody(c, pendingPhotoInput);
  return c.json(await svc(c).issueUploadSlot(p.storyId ?? null), 201);
});
portfolioRoutes.put('/uploads/:photoBase/:size', async (c) => {
  const base = c.req.param('photoBase');
  if (!NANOID_RE.test(base)) throw bad('photoBase: invalid');
  const size = uploadSize.safeParse(c.req.param('size'));
  if (!size.success) throw bad('size must be 640, 960, 1280 or 2048');
  const key = await svc(c).storeUpload(base, size.data, c.req.raw.body, c.req.header('Content-Length'));
  return c.json({ key });
});
portfolioRoutes.post('/photos/:base/complete', async (c) => {
  const base = c.req.param('base');
  if (!NANOID_RE.test(base)) throw bad('base: invalid');
  return c.json(await svc(c).registerPhoto(base, await parseBody(c, photoCompleteInput)), 201);
});
portfolioRoutes.get('/photos', async (c) =>
  c.json({ photos: await svc(c).listPhotos(c.req.query('storyId')) }),
);
portfolioRoutes.put('/photos/:id', async (c) => {
  await svc(c).updatePhoto(c.req.param('id'), await parseBody(c, photoUpdateInput));
  return c.json({ ok: true });
});
portfolioRoutes.delete('/photos/:id', async (c) => {
  await svc(c).deletePhoto(c.req.param('id'));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- films
portfolioRoutes.get('/videos', async (c) => c.json({ videos: await svc(c).listFilms() }));
portfolioRoutes.post('/videos', async (c) =>
  c.json(await svc(c).createFilm(await parseBody(c, videoInput)), 201),
);
portfolioRoutes.put('/videos/:id', async (c) => {
  await svc(c).updateFilm(c.req.param('id'), await parseBody(c, videoInput));
  return c.json({ ok: true });
});
portfolioRoutes.delete('/videos/:id', async (c) => {
  await svc(c).deleteFilm(c.req.param('id'));
  return c.json({ ok: true });
});
