import { Hono } from 'hono';
import type { Env } from '../env';
import { loadPricingSettings, visiblePackages } from '../lib/catalog';
import { coverFrom, mediaBase, publicPhoto } from '../lib/media';

/** Read-only content for the static build and for client fetches. Published/visible rows only; never admin fields. */
export const publicApi = new Hono<{ Bindings: Env }>();

// Browsers may reuse a response for 60 s. The Astro build sends `Cache-Control: no-cache` and then always gets
// `no-store`, so a build can never bake in stale content.
publicApi.use('*', async (c, next) => {
  await next();
  if (c.res.status !== 200) return;
  const wantsFresh =
    /no-cache|no-store/i.test(c.req.header('Cache-Control') ?? '') || c.req.header('Pragma') === 'no-cache';
  c.res.headers.set('Cache-Control', wantsFresh ? 'no-store' : 'public, max-age=60');
});

const STORY_COLS = `
  s.id, s.title, s.slug, s.venue, s.event_date AS eventDate, s.description, s.featured,
  c.slug AS categorySlug, c.name AS categoryName,
  (SELECT COUNT(*) FROM photos p WHERE p.story_id = s.id AND p.status = 'ready') AS photoCount,
  cp.id AS pid, cp.width AS pw, cp.height AS ph, cp.alt AS palt, cp.focal_x AS pfx, cp.focal_y AS pfy`;

// Cover = chosen photo if it belongs to the story, else the first photo by order.
const STORY_FROM = `
  FROM stories s
  JOIN categories c ON c.id = s.category_id
  LEFT JOIN photos cp ON cp.id = COALESCE(
    (SELECT id FROM photos WHERE id = s.cover_photo_id AND story_id = s.id AND status = 'ready'),
    (SELECT id FROM photos WHERE story_id = s.id AND status = 'ready' ORDER BY sort_order, created_at LIMIT 1))
  WHERE s.published = 1 AND c.visible = 1`;

interface StoryRow {
  id: string;
  title: string;
  slug: string;
  venue: string | null;
  eventDate: string | null;
  description: string | null;
  featured: number;
  categorySlug: string;
  categoryName: string;
  photoCount: number;
  pid: string | null;
  pw: number | null;
  ph: number | null;
  palt: string | null;
  pfx: number | null;
  pfy: number | null;
}

const storyJson = (env: Env, r: StoryRow) => ({
  id: r.id,
  title: r.title,
  slug: r.slug,
  venue: r.venue,
  eventDate: r.eventDate,
  description: r.description,
  featured: r.featured === 1,
  category: { slug: r.categorySlug, name: r.categoryName },
  photoCount: r.photoCount,
  cover: coverFrom(env, r),
});

publicApi.get('/site', async (c) => {
  const s = await c.env.DB.prepare(
    `SELECT studio_name AS studioName, tagline, address, phone, email, whatsapp, instagram,
            about_title AS aboutTitle, about_body AS aboutBody, maps_url AS mapsUrl,
            p.id AS pid, p.width AS pw, p.height AS ph, p.alt AS palt, p.focal_x AS pfx, p.focal_y AS pfy
       FROM settings st LEFT JOIN photos p ON p.id = st.about_photo_id AND p.status = 'ready' WHERE st.id = 1`,
  ).first<Record<string, string | number | null>>();
  if (!s) return c.json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  const { pid, pw, ph, palt, pfx, pfy, ...rest } = s;
  return c.json({
    ...rest,
    aboutPhoto: coverFrom(c.env, {
      pid: pid as string | null,
      pw: pw as number | null,
      ph: ph as number | null,
      palt: palt as string | null,
      pfx: pfx as number | null,
      pfy: pfy as number | null,
    }),
    mediaBase: mediaBase(c.env),
  });
});

publicApi.get('/categories', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.slug,
            (SELECT COUNT(*) FROM stories s WHERE s.category_id = c.id AND s.published = 1) AS storyCount
       FROM categories c WHERE c.visible = 1 ORDER BY c.sort_order, c.name`,
  ).all<{ id: string; name: string; slug: string; storyCount: number }>();
  // the chosen cover counts only while it is a ready photo of a published story in the same category
  const { results: covers } = await c.env.DB.prepare(
    `SELECT c.id AS cid, p.id, p.width, p.height, p.alt, p.focal_x AS focalX, p.focal_y AS focalY, p.chapter
       FROM categories c
       JOIN photos p ON p.id = c.cover_photo_id AND p.status = 'ready'
       JOIN stories s ON s.id = p.story_id AND s.category_id = c.id AND s.published = 1
      WHERE c.visible = 1`,
  ).all<{ cid: string } & Parameters<typeof publicPhoto>[1]>();
  const cover = new Map(covers.map((r) => [r.cid, publicPhoto(c.env, r)]));
  return c.json({ categories: results.map((r) => ({ ...r, cover: cover.get(r.id) ?? null })) });
});

publicApi.get('/stories', async (c) => {
  const cat = c.req.query('category');
  const featured = c.req.query('featured') === '1';
  const binds: string[] = [];
  let where = '';
  if (cat) {
    where += ' AND c.slug = ?';
    binds.push(cat);
  }
  if (featured) where += ' AND s.featured = 1';
  const { results } = await c.env.DB.prepare(
    `SELECT ${STORY_COLS} ${STORY_FROM}${where} ORDER BY s.sort_order, s.event_date DESC, s.created_at DESC`,
  )
    .bind(...binds)
    .all<StoryRow>();
  return c.json({ stories: results.map((r) => storyJson(c.env, r)) });
});

publicApi.get('/stories/:slug', async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${STORY_COLS} ${STORY_FROM} AND s.slug = ?`)
    .bind(c.req.param('slug'))
    .first<StoryRow>();
  if (!row) return c.json({ error: { code: 'not_found', message: 'Story not found' } }, 404);
  const [photos, videos] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT id, width, height, alt, focal_x AS focalX, focal_y AS focalY, chapter FROM photos
        WHERE story_id = ? AND status = 'ready' ORDER BY sort_order, created_at`,
    ).bind(row.id),
    c.env.DB.prepare(
      'SELECT id, provider, url, title FROM videos WHERE story_id = ? ORDER BY sort_order',
    ).bind(row.id),
  ]);
  return c.json({
    ...storyJson(c.env, row),
    photos: (photos!.results as unknown as Parameters<typeof publicPhoto>[1][]).map((p) =>
      publicPhoto(c.env, p),
    ),
    videos: videos!.results,
  });
});

publicApi.get('/testimonials', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, name, text, event_type AS eventType FROM testimonials WHERE visible = 1 ORDER BY sort_order, rowid',
  ).all();
  return c.json({ testimonials: results });
});

// Films: studio-wide films, plus films attached to a published story or a visible category.
publicApi.get('/videos', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT v.id, v.provider, v.url, v.title, s.slug AS storySlug
       FROM videos v
       LEFT JOIN stories s ON s.id = v.story_id
       LEFT JOIN categories c ON c.id = v.category_id
      WHERE (v.story_id IS NULL AND v.category_id IS NULL)
         OR (s.published = 1)
         OR (v.story_id IS NULL AND c.visible = 1)
      ORDER BY v.sort_order, v.rowid`,
  ).all();
  return c.json({ videos: results });
});

// Packages for the static /packages page. The page replaces its prices from /api/prices after load.
publicApi.get('/packages', async (c) => {
  const [settings, packages] = await Promise.all([loadPricingSettings(c.env), visiblePackages(c.env)]);
  const { results: addons } = await c.env.DB.prepare(
    `SELECT id, name, description, pricing_type AS pricingType, unit_price AS unitPrice FROM addons
      WHERE visible = 1 ORDER BY sort_order, rowid`,
  ).all<{ id: string }>();
  const { results: links } = await c.env.DB.prepare(
    'SELECT addon_id AS addonId, package_id AS packageId FROM package_addons',
  ).all<{ addonId: string; packageId: string }>();
  const linked = new Map<string, Set<string>>();
  for (const l of links) linked.set(l.addonId, (linked.get(l.addonId) ?? new Set()).add(l.packageId));
  return c.json({
    packages: packages.map((p) => ({
      id: p.id,
      name: p.name,
      category: { slug: p.categorySlug, name: p.categoryName },
      basePrice: p.basePrice,
      extraDayPrice: p.extraDayPrice,
      extraHourPrice: p.extraHourPrice,
      includedHours: p.includedHours,
      inclusions: p.inclusions,
      addonIds: addons.filter((a) => !linked.has(a.id) || linked.get(a.id)!.has(p.id)).map((a) => a.id),
    })),
    addons,
    travelZones: settings.travelZones,
    advance: settings.advance,
    minLeadDays: settings.minLeadDays,
    maxHorizonMonths: settings.maxHorizonMonths,
    priceVersion: settings.priceVersion,
  });
});
