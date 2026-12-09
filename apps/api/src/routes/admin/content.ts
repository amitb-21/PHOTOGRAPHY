import { Hono } from 'hono';
import {
  categoryInput,
  reorderBody,
  settingsInput,
  slugify,
  testimonialInput,
  uniqueSlug,
  videoInput,
} from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Env } from '../../env';
import { flag, nextSort } from '../../lib/db';
import { errorBody, readJson } from '../../lib/http';
import { execCtx, requestRebuild } from '../../lib/rebuild';

type App = { Bindings: Env; Variables: { adminId: string } };
export const content = new Hono<App>();
const notFound = (what: string) => errorBody('not_found', `${what} not found`);

async function freeSlug(env: Env, table: 'categories' | 'stories', base: string, exceptId?: string) {
  const { results } = await env.DB.prepare(
    `SELECT slug FROM ${table} WHERE (slug = ?1 OR slug LIKE ?1 || '-%') AND id <> ?2`,
  )
    .bind(base, exceptId ?? '')
    .all<{ slug: string }>();
  return uniqueSlug(
    base,
    results.map((r) => r.slug),
  );
}
export { freeSlug };

// ---------------------------------------------------------------- categories
content.get('/categories', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.slug, c.sort_order AS sortOrder, c.visible, c.cover_photo_id AS coverPhotoId,
            (SELECT COUNT(*) FROM stories s WHERE s.category_id = c.id) AS storyCount
       FROM categories c ORDER BY c.sort_order, c.name`,
  ).all<{ visible: number }>();
  return c.json({ categories: results.map((r) => ({ ...r, visible: r.visible === 1 })) });
});

content.post('/categories', async (c) => {
  const p = await readJson(c, categoryInput);
  if (!p.ok) return p.res;
  const { name, visible } = p.data;
  let slug = p.data.slug;
  if (slug) {
    if (await c.env.DB.prepare('SELECT 1 FROM categories WHERE slug = ?').bind(slug).first()) {
      return c.json(errorBody('slug_taken', 'That slug is already used'), 409);
    }
  } else slug = await freeSlug(c.env, 'categories', slugify(name));
  const id = nanoid();
  await c.env.DB.prepare('INSERT INTO categories (id, name, slug, sort_order, visible) VALUES (?,?,?,?,?)')
    .bind(id, name, slug, await nextSort(c.env, 'categories'), flag(visible))
    .run();
  if (visible) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ id, slug }, 201);
});

content.put('/categories/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, categoryInput);
  if (!p.ok) return p.res;
  const old = await c.env.DB.prepare('SELECT visible FROM categories WHERE id = ?')
    .bind(id)
    .first<{ visible: number }>();
  if (!old) return c.json(notFound('Category'), 404);
  if (p.data.slug) {
    const clash = await c.env.DB.prepare('SELECT 1 FROM categories WHERE slug = ? AND id <> ?')
      .bind(p.data.slug, id)
      .first();
    if (clash) return c.json(errorBody('slug_taken', 'That slug is already used'), 409);
  }
  if (p.data.coverPhotoId) {
    const ok = await c.env.DB.prepare(
      `SELECT 1 FROM photos p JOIN stories s ON s.id = p.story_id
        WHERE p.id = ? AND p.status = 'ready' AND s.category_id = ?`,
    )
      .bind(p.data.coverPhotoId, id)
      .first();
    if (!ok)
      return c.json(
        errorBody('invalid_request', "coverPhotoId: choose a photo from one of this category's stories"),
        400,
      );
  }
  await c.env.DB.prepare(
    `UPDATE categories SET name = ?, slug = COALESCE(?, slug), visible = ?,
       cover_photo_id = CASE WHEN ? THEN ? ELSE cover_photo_id END WHERE id = ?`,
  )
    .bind(
      p.data.name,
      p.data.slug ?? null,
      flag(p.data.visible),
      p.data.coverPhotoId === undefined ? 0 : 1,
      p.data.coverPhotoId ?? null,
      id,
    )
    .run();
  if (old.visible === 1 || p.data.visible) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

// Every ready photo of the category's stories, for the owner to edit them in one place.
content.get('/categories/:id/photos', async (c) => {
  const id = c.req.param('id');
  if (!(await c.env.DB.prepare('SELECT 1 FROM categories WHERE id = ?').bind(id).first()))
    return c.json(notFound('Category'), 404);
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, p.story_id AS storyId, s.title AS storyTitle, p.width, p.height, p.alt,
            p.focal_x AS focalX, p.focal_y AS focalY, p.chapter
       FROM photos p JOIN stories s ON s.id = p.story_id
      WHERE s.category_id = ? AND p.status = 'ready'
      ORDER BY s.sort_order, s.created_at, p.sort_order, p.created_at`,
  )
    .bind(id)
    .all();
  return c.json({ photos: results });
});

content.delete('/categories/:id', async (c) => {
  const id = c.req.param('id');
  const cat = await c.env.DB.prepare('SELECT visible FROM categories WHERE id = ?')
    .bind(id)
    .first<{ visible: number }>();
  if (!cat) return c.json(notFound('Category'), 404);
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM stories WHERE category_id = ?')
    .bind(id)
    .first<{ n: number }>();
  if ((n?.n ?? 0) > 0) {
    return c.json(
      errorBody(
        'category_not_empty',
        'This category still has stories. Hide it instead, or move the stories first.',
      ),
      409,
    );
  }
  await c.env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
  if (cat.visible === 1) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- videos
const videoRow = (r: Record<string, unknown>) => r;
content.get('/videos', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, story_id AS storyId, category_id AS categoryId, provider, url, title, sort_order AS sortOrder FROM videos ORDER BY sort_order, rowid',
  ).all();
  return c.json({ videos: results.map(videoRow) });
});

async function videoRefsOk(env: Env, storyId?: string | null, categoryId?: string | null) {
  if (storyId && !(await env.DB.prepare('SELECT 1 FROM stories WHERE id = ?').bind(storyId).first()))
    return 'storyId: story not found';
  if (categoryId && !(await env.DB.prepare('SELECT 1 FROM categories WHERE id = ?').bind(categoryId).first()))
    return 'categoryId: category not found';
  if (storyId && categoryId) return 'Attach a film to a story or a category, not both';
  return null;
}

content.post('/videos', async (c) => {
  const p = await readJson(c, videoInput);
  if (!p.ok) return p.res;
  const bad = await videoRefsOk(c.env, p.data.storyId, p.data.categoryId);
  if (bad) return c.json(errorBody('invalid_request', bad), 400);
  const id = nanoid();
  await c.env.DB.prepare(
    'INSERT INTO videos (id, story_id, category_id, provider, url, title, sort_order) VALUES (?,?,?,?,?,?,?)',
  )
    .bind(
      id,
      p.data.storyId ?? null,
      p.data.categoryId ?? null,
      p.data.provider,
      p.data.url,
      p.data.title,
      await nextSort(c.env, 'videos'),
    )
    .run();
  await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ id }, 201);
});

content.put('/videos/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, videoInput);
  if (!p.ok) return p.res;
  if (!(await c.env.DB.prepare('SELECT 1 FROM videos WHERE id = ?').bind(id).first()))
    return c.json(notFound('Film'), 404);
  const bad = await videoRefsOk(c.env, p.data.storyId, p.data.categoryId);
  if (bad) return c.json(errorBody('invalid_request', bad), 400);
  await c.env.DB.prepare(
    'UPDATE videos SET story_id = ?, category_id = ?, provider = ?, url = ?, title = ? WHERE id = ?',
  )
    .bind(p.data.storyId ?? null, p.data.categoryId ?? null, p.data.provider, p.data.url, p.data.title, id)
    .run();
  await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

content.delete('/videos/:id', async (c) => {
  const r = await c.env.DB.prepare('DELETE FROM videos WHERE id = ?').bind(c.req.param('id')).run();
  if (!r.meta.changes) return c.json(notFound('Film'), 404);
  await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- testimonials
content.get('/testimonials', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, text, event_type AS eventType, sort_order AS sortOrder, visible FROM testimonials ORDER BY sort_order, rowid',
  ).all<{ visible: number }>();
  return c.json({ testimonials: results.map((r) => ({ ...r, visible: r.visible === 1 })) });
});

content.post('/testimonials', async (c) => {
  const p = await readJson(c, testimonialInput);
  if (!p.ok) return p.res;
  const id = nanoid();
  await c.env.DB.prepare(
    'INSERT INTO testimonials (id, name, text, event_type, sort_order, visible) VALUES (?,?,?,?,?,?)',
  )
    .bind(
      id,
      p.data.name,
      p.data.text,
      p.data.eventType ?? null,
      await nextSort(c.env, 'testimonials'),
      flag(p.data.visible),
    )
    .run();
  if (p.data.visible) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ id }, 201);
});

content.put('/testimonials/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, testimonialInput);
  if (!p.ok) return p.res;
  const old = await c.env.DB.prepare('SELECT visible FROM testimonials WHERE id = ?')
    .bind(id)
    .first<{ visible: number }>();
  if (!old) return c.json(notFound('Testimonial'), 404);
  await c.env.DB.prepare(
    'UPDATE testimonials SET name = ?, text = ?, event_type = ?, visible = ? WHERE id = ?',
  )
    .bind(p.data.name, p.data.text, p.data.eventType ?? null, flag(p.data.visible), id)
    .run();
  if (old.visible === 1 || p.data.visible) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

content.delete('/testimonials/:id', async (c) => {
  const old = await c.env.DB.prepare('SELECT visible FROM testimonials WHERE id = ?')
    .bind(c.req.param('id'))
    .first<{ visible: number }>();
  if (!old) return c.json(notFound('Testimonial'), 404);
  await c.env.DB.prepare('DELETE FROM testimonials WHERE id = ?').bind(c.req.param('id')).run();
  if (old.visible === 1) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- settings
const SETTINGS_SELECT = `SELECT studio_name AS studioName, tagline, address, phone, email, whatsapp, instagram,
  about_title AS aboutTitle, about_body AS aboutBody, about_photo_id AS aboutPhotoId, maps_url AS mapsUrl FROM settings WHERE id = 1`;

content.get('/settings', async (c) => c.json(await c.env.DB.prepare(SETTINGS_SELECT).first()));

content.put('/settings', async (c) => {
  const p = await readJson(c, settingsInput);
  if (!p.ok) return p.res;
  const d = p.data;
  if (d.aboutPhotoId) {
    const ok = await c.env.DB.prepare("SELECT 1 FROM photos WHERE id = ? AND status = 'ready'")
      .bind(d.aboutPhotoId)
      .first();
    if (!ok) return c.json(errorBody('invalid_request', 'aboutPhotoId: photo not found'), 400);
  }
  await c.env.DB.prepare(
    `UPDATE settings SET studio_name = ?, tagline = ?, address = ?, phone = ?, email = ?, whatsapp = ?, instagram = ?,
       about_title = ?, about_body = ?, about_photo_id = ?, maps_url = ? WHERE id = 1`,
  )
    .bind(
      d.studioName,
      d.tagline,
      d.address,
      d.phone,
      d.email,
      d.whatsapp,
      d.instagram,
      d.aboutTitle,
      d.aboutBody,
      d.aboutPhotoId ?? null,
      d.mapsUrl,
    )
    .run();
  await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- reorder
// Table/column names come from the Zod enum (whitelist), never from the request text.
content.post('/reorder', async (c) => {
  const p = await readJson(c, reorderBody);
  if (!p.ok) return p.res;
  const { table, ids } = p.data;
  let found = 0;
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const r = await c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM ${table} WHERE id IN (${chunk.map(() => '?').join(',')})`,
    )
      .bind(...chunk)
      .first<{ n: number }>();
    found += r?.n ?? 0;
  }
  if (found !== ids.length) return c.json(errorBody('not_found', 'Some ids do not exist'), 404);
  await c.env.DB.batch(
    ids.map((id, i) => c.env.DB.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`).bind(i, id)),
  );
  await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});
