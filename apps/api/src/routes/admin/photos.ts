import { Hono } from 'hono';
import {
  NANOID_RE,
  UPLOAD_SIZES,
  photoCompleteInput,
  pendingPhotoInput,
  photoUpdateInput,
  uploadSize,
} from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Env } from '../../env';
import { nextSort, photoKeys } from '../../lib/db';
import { errorBody, readJson } from '../../lib/http';
import { execCtx, requestRebuild } from '../../lib/rebuild';
import { peekWebp } from '../../lib/webp';

type App = { Bindings: Env; Variables: { adminId: string } };
export const photos = new Hono<App>();

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

type PhotoRow = { id: string; storyId: string | null; status: string; base: string };
const findPhoto = (env: Env, id: string) =>
  env.DB.prepare('SELECT id, story_id AS storyId, status, r2_key_base AS base FROM photos WHERE id = ?')
    .bind(id)
    .first<PhotoRow>();

/** Does a change to this photo affect the public site? (story published, or an about/unattached photo) */
async function affectsPublic(env: Env, storyId: string | null) {
  if (!storyId) return true;
  const s = await env.DB.prepare('SELECT published FROM stories WHERE id = ?')
    .bind(storyId)
    .first<{ published: number }>();
  return s?.published === 1;
}

// 1. Server issues an upload slot. Nothing is public until step 3.
photos.post('/photos/pending', async (c) => {
  const p = await readJson(c, pendingPhotoInput);
  if (!p.ok) return p.res;
  const storyId = p.data.storyId ?? null;
  if (storyId && !(await c.env.DB.prepare('SELECT 1 FROM stories WHERE id = ?').bind(storyId).first())) {
    return c.json(errorBody('invalid_request', 'storyId: story not found'), 400);
  }
  const base = nanoid(); // 21 chars, URL-safe: also the photo id
  await c.env.DB.prepare(
    "INSERT INTO photos (id, story_id, r2_key_base, width, height, status, sort_order) VALUES (?,?,?,?,?,'pending',0)",
  )
    .bind(base, storyId, `photos/${base}`, 0, 0)
    .run();
  return c.json({ base, sizes: UPLOAD_SIZES }, 201);
});

// 2. Stream one size into R2. Overwriting is allowed while pending (that is how a retry works); refused once ready.
photos.put('/uploads/:photoBase/:size', async (c) => {
  const base = c.req.param('photoBase');
  if (!NANOID_RE.test(base)) return c.json(errorBody('invalid_request', 'photoBase: invalid'), 400);
  const size = uploadSize.safeParse(c.req.param('size'));
  if (!size.success) return c.json(errorBody('invalid_request', 'size must be 640, 1280 or 2048'), 400);

  const row = await findPhoto(c.env, base);
  if (!row) return c.json(errorBody('not_found', 'Upload slot not found'), 404);
  if (row.status !== 'pending')
    return c.json(
      errorBody('already_registered', 'This photo is already registered; uploads are closed'),
      409,
    );

  const len = Number(c.req.header('Content-Length'));
  if (!Number.isFinite(len) || len <= 0)
    return c.json(errorBody('length_required', 'Content-Length is required'), 411);
  if (len > MAX_UPLOAD_BYTES) return c.json(errorBody('too_large', 'Photos can be at most 15 MB'), 413);
  if (!c.req.raw.body) return c.json(errorBody('invalid_request', 'Empty body'), 400);

  // The first 12 bytes must be RIFF....WEBP. The client's Content-Type header is ignored; the stored type is always image/webp.
  const peek = await peekWebp(c.req.raw.body);
  if (!peek.ok) return c.json(errorBody('unsupported_type', 'Only WebP images are accepted'), 415);

  const key = `${row.base}-${size.data}.webp`; // the server picks the key
  const { readable, writable } = new FixedLengthStream(len); // R2 needs a known length; a mismatch with the body fails the put
  const piped = peek.stream.pipeTo(writable);
  piped.catch(() => undefined); // the put below surfaces the failure
  await c.env.BUCKET.put(key, readable, {
    httpMetadata: { contentType: 'image/webp', cacheControl: 'public, max-age=31536000, immutable' },
  });
  await piped;
  return c.json({ key });
});

// 3. Register: all three sizes must be in R2. Makes the photo 'ready' and appends it to its story.
photos.post('/photos/:base/complete', async (c) => {
  const base = c.req.param('base');
  if (!NANOID_RE.test(base)) return c.json(errorBody('invalid_request', 'base: invalid'), 400);
  const p = await readJson(c, photoCompleteInput);
  if (!p.ok) return p.res;
  const row = await findPhoto(c.env, base);
  if (!row) return c.json(errorBody('not_found', 'Upload slot not found'), 404);
  if (row.status !== 'pending')
    return c.json(errorBody('already_registered', 'This photo is already registered'), 409);

  const heads = await Promise.all(photoKeys(row.base).map((k) => c.env.BUCKET.head(k)));
  if (heads.some((h) => !h))
    return c.json(errorBody('uploads_incomplete', 'Upload all three sizes before registering'), 409);

  const order = await nextSort(
    c.env,
    'photos',
    row.storyId ? "story_id = ? AND status = 'ready'" : "story_id IS NULL AND status = 'ready'",
    ...(row.storyId ? [row.storyId] : []),
  );
  const res = await c.env.DB.prepare(
    "UPDATE photos SET status = 'ready', width = ?, height = ?, alt = ?, sort_order = ? WHERE id = ? AND status = 'pending'",
  )
    .bind(p.data.width, p.data.height, p.data.alt, order, base)
    .run();
  if (!res.meta.changes)
    return c.json(errorBody('already_registered', 'This photo is already registered'), 409);
  if (await affectsPublic(c.env, row.storyId)) await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ id: base }, 201);
});

photos.get('/photos', async (c) => {
  const storyId = c.req.query('storyId');
  const { results } = await c.env.DB.prepare(
    `SELECT id, story_id AS storyId, width, height, alt, sort_order AS sortOrder,
            focal_x AS focalX, focal_y AS focalY, chapter FROM photos
      WHERE status = 'ready' ${storyId ? 'AND story_id = ?' : ''} ORDER BY sort_order, created_at`,
  )
    .bind(...(storyId ? [storyId] : []))
    .all();
  return c.json({ photos: results });
});

photos.put('/photos/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, photoUpdateInput);
  if (!p.ok) return p.res;
  const row = await findPhoto(c.env, id);
  if (!row || row.status !== 'ready') return c.json(errorBody('not_found', 'Photo not found'), 404);
  const target = p.data.storyId === undefined ? row.storyId : p.data.storyId;
  if (target && !(await c.env.DB.prepare('SELECT 1 FROM stories WHERE id = ?').bind(target).first())) {
    return c.json(errorBody('invalid_request', 'storyId: story not found'), 400);
  }
  const moved = target !== row.storyId;
  const order = moved
    ? await nextSort(
        c.env,
        'photos',
        target ? "story_id = ? AND status = 'ready'" : "story_id IS NULL AND status = 'ready'",
        ...(target ? [target] : []),
      )
    : null;
  const stmts = [
    c.env.DB.prepare(
      `UPDATE photos SET story_id = ?, alt = ?, sort_order = COALESCE(?, sort_order),
         focal_x = COALESCE(?, focal_x), focal_y = COALESCE(?, focal_y),
         chapter = CASE WHEN ? THEN ? ELSE chapter END WHERE id = ?`,
    ).bind(
      target,
      p.data.alt,
      order,
      p.data.focalX ?? null,
      p.data.focalY ?? null,
      p.data.chapter === undefined ? 0 : 1,
      p.data.chapter ?? null,
      id,
    ),
  ];
  if (moved)
    stmts.push(
      c.env.DB.prepare('UPDATE stories SET cover_photo_id = NULL WHERE cover_photo_id = ? AND id = ?').bind(
        id,
        row.storyId ?? '',
      ),
    );
  await c.env.DB.batch(stmts);
  if ((await affectsPublic(c.env, row.storyId)) || (await affectsPublic(c.env, target)))
    await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});

photos.delete('/photos/:id', async (c) => {
  const id = c.req.param('id');
  const row = await findPhoto(c.env, id);
  if (!row) return c.json(errorBody('not_found', 'Photo not found'), 404);
  await c.env.BUCKET.delete(photoKeys(row.base));
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE stories SET cover_photo_id = NULL WHERE cover_photo_id = ?').bind(id),
    c.env.DB.prepare('UPDATE categories SET cover_photo_id = NULL WHERE cover_photo_id = ?').bind(id),
    c.env.DB.prepare('UPDATE settings SET about_photo_id = NULL WHERE about_photo_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(id),
  ]);
  if (row.status === 'ready' && (await affectsPublic(c.env, row.storyId)))
    await requestRebuild(c.env, { ctx: execCtx(c) });
  return c.json({ ok: true });
});
