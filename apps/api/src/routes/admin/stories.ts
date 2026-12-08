import { Hono } from 'hono';
import { slugify, storyInput, storyPatch } from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Env } from '../../env';
import { flag, nextSort, photoKeys } from '../../lib/db';
import { errorBody, readJson } from '../../lib/http';
import { execCtx, requestRebuild } from '../../lib/rebuild';
import { freeSlug } from './content';

type App = { Bindings: Env; Variables: { adminId: string } };
export const stories = new Hono<App>();

const COLS = `s.id, s.category_id AS categoryId, s.title, s.slug, s.venue, s.event_date AS eventDate, s.description,
  s.cover_photo_id AS coverPhotoId, s.sort_order AS sortOrder, s.published, s.featured, s.updated_at AS updatedAt`;
type Row = { published: number; featured: number } & Record<string, unknown>;
const out = (r: Row) => ({ ...r, published: r.published === 1, featured: r.featured === 1 });

stories.get('/stories', async (c) => {
  const cat = c.req.query('categoryId');
  const { results } = await c.env.DB.prepare(
    `SELECT ${COLS}, (SELECT COUNT(*) FROM photos p WHERE p.story_id = s.id AND p.status = 'ready') AS photoCount,
            COALESCE(s.cover_photo_id, (SELECT p.id FROM photos p WHERE p.story_id = s.id AND p.status = 'ready'
                                         ORDER BY p.sort_order, p.created_at LIMIT 1)) AS thumbId
       FROM stories s ${cat ? 'WHERE s.category_id = ?' : ''} ORDER BY s.category_id, s.sort_order, s.created_at`,
  )
    .bind(...(cat ? [cat] : []))
    .all<Row>();
  return c.json({ stories: results.map(out) });
});

stories.get('/stories/:id', async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${COLS} FROM stories s WHERE s.id = ?`)
    .bind(c.req.param('id'))
    .first<Row>();
  if (!row) return c.json(errorBody('not_found', 'Story not found'), 404);
  const photos = await c.env.DB.prepare(
    `SELECT id, width, height, alt, sort_order AS sortOrder, focal_x AS focalX, focal_y AS focalY, chapter
       FROM photos WHERE story_id = ? AND status = 'ready' ORDER BY sort_order, created_at`,
  )
    .bind(c.req.param('id'))
    .all();
  return c.json({ ...out(row), photos: photos.results });
});

async function categoryExists(env: Env, id: string) {
  return !!(await env.DB.prepare('SELECT 1 FROM categories WHERE id = ?').bind(id).first());
}

stories.post('/stories', async (c) => {
  const p = await readJson(c, storyInput);
  if (!p.ok) return p.res;
  const d = p.data;
  if (d.coverPhotoId)
    return c.json(errorBody('invalid_request', 'coverPhotoId: add photos first, then choose a cover'), 400);
  if (!(await categoryExists(c.env, d.categoryId)))
    return c.json(errorBody('invalid_request', 'categoryId: category not found'), 400);
  let slug = d.slug;
  if (slug) {
    if (await c.env.DB.prepare('SELECT 1 FROM stories WHERE slug = ?').bind(slug).first()) {
      return c.json(errorBody('slug_taken', 'That slug is already used'), 409);
    }
  } else slug = await freeSlug(c.env, 'stories', slugify(d.title));
  const id = nanoid();
  await c.env.DB.prepare(
    'INSERT INTO stories (id, category_id, title, slug, venue, event_date, description, sort_order, published, featured) VALUES (?,?,?,?,?,?,?,?,?,?)',
  )
    .bind(
      id,
      d.categoryId,
      d.title,
      slug,
      d.venue ?? null,
      d.eventDate ?? null,
      d.description ?? null,
      await nextSort(c.env, 'stories', 'category_id = ?', d.categoryId),
      flag(d.published),
      flag(d.featured),
    )
    .run();
  if (d.published) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ id, slug }, 201);
});

stories.put('/stories/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, storyInput);
  if (!p.ok) return p.res;
  const d = p.data;
  const old = await c.env.DB.prepare('SELECT published FROM stories WHERE id = ?')
    .bind(id)
    .first<{ published: number }>();
  if (!old) return c.json(errorBody('not_found', 'Story not found'), 404);
  if (!(await categoryExists(c.env, d.categoryId)))
    return c.json(errorBody('invalid_request', 'categoryId: category not found'), 400);
  if (
    d.slug &&
    (await c.env.DB.prepare('SELECT 1 FROM stories WHERE slug = ? AND id <> ?').bind(d.slug, id).first())
  ) {
    return c.json(errorBody('slug_taken', 'That slug is already used'), 409);
  }
  if (d.coverPhotoId) {
    const ok = await c.env.DB.prepare(
      "SELECT 1 FROM photos WHERE id = ? AND story_id = ? AND status = 'ready'",
    )
      .bind(d.coverPhotoId, id)
      .first();
    if (!ok)
      return c.json(errorBody('invalid_request', "coverPhotoId: choose one of this story's photos"), 400);
  }
  await c.env.DB.prepare(
    `UPDATE stories SET category_id = ?, title = ?, slug = COALESCE(?, slug), venue = ?, event_date = ?, description = ?,
       cover_photo_id = ?, published = ?, featured = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(
      d.categoryId,
      d.title,
      d.slug ?? null,
      d.venue ?? null,
      d.eventDate ?? null,
      d.description ?? null,
      d.coverPhotoId ?? null,
      flag(d.published),
      flag(d.featured),
      new Date().toISOString(),
      id,
    )
    .run();
  if (old.published === 1 || d.published) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

/** Publish / feature toggles without resending the whole story. */
stories.patch('/stories/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, storyPatch);
  if (!p.ok) return p.res;
  const old = await c.env.DB.prepare('SELECT published FROM stories WHERE id = ?')
    .bind(id)
    .first<{ published: number }>();
  if (!old) return c.json(errorBody('not_found', 'Story not found'), 404);
  const published = p.data.published === undefined ? null : flag(p.data.published);
  const featured = p.data.featured === undefined ? null : flag(p.data.featured);
  await c.env.DB.prepare(
    'UPDATE stories SET published = COALESCE(?, published), featured = COALESCE(?, featured), updated_at = ? WHERE id = ?',
  )
    .bind(published, featured, new Date().toISOString(), id)
    .run();
  if (old.published === 1 || published === 1) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

stories.delete('/stories/:id', async (c) => {
  const id = c.req.param('id');
  const old = await c.env.DB.prepare('SELECT published FROM stories WHERE id = ?')
    .bind(id)
    .first<{ published: number }>();
  if (!old) return c.json(errorBody('not_found', 'Story not found'), 404);
  const photos = await c.env.DB.prepare('SELECT r2_key_base AS base FROM photos WHERE story_id = ?')
    .bind(id)
    .all<{ base: string }>();
  const keys = photos.results.flatMap((p) => photoKeys(p.base));
  for (let i = 0; i < keys.length; i += 900) await c.env.BUCKET.delete(keys.slice(i, i + 900));
  await c.env.DB.prepare('DELETE FROM stories WHERE id = ?').bind(id).run(); // photos and story films cascade
  if (old.published === 1) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});
