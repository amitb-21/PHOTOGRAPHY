import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { call, uid } from './helpers';

const run = (sql: string, ...b: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...b)
    .run();
const get = async <T = any>(path: string, e?: Record<string, unknown>) => {
  const res = await call(path, { env: e });
  return { res, body: (await res.json()) as T };
};

const ids = { weddings: uid(), hidden: uid(), pre: uid() };
const story = { shown: uid(), draft: uid(), inHidden: uid(), featured: uid(), noPhotos: uid() };
const photo = { a: uid(), b: uid(), c: uid(), d: uid() };

beforeAll(async () => {
  await run(
    'INSERT INTO categories (id,name,slug,sort_order,visible) VALUES (?,?,?,?,1)',
    ids.weddings,
    'Weddings',
    'weddings',
    1,
  );
  await run(
    'INSERT INTO categories (id,name,slug,sort_order,visible) VALUES (?,?,?,?,1)',
    ids.pre,
    'Pre-wedding',
    'pre-wedding',
    2,
  );
  await run(
    'INSERT INTO categories (id,name,slug,sort_order,visible) VALUES (?,?,?,?,0)',
    ids.hidden,
    'Secret',
    'secret',
    3,
  );

  const s = (
    id: string,
    cat: string,
    title: string,
    slug: string,
    published: number,
    featured: number,
    order: number,
    cover: string | null = null,
  ) =>
    run(
      'INSERT INTO stories (id,category_id,title,slug,venue,event_date,published,featured,sort_order,cover_photo_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id,
      cat,
      title,
      slug,
      'Udaipur',
      '2027-02-14',
      published,
      featured,
      order,
      cover,
    );
  await s(story.shown, ids.weddings, 'Anaya & Rohan', 'anaya-rohan', 1, 0, 2);
  await s(story.featured, ids.weddings, 'Meera & Dev', 'meera-dev', 1, 1, 1, photo.b);
  await s(story.draft, ids.weddings, 'Draft', 'draft', 0, 1, 3);
  await s(story.inHidden, ids.hidden, 'In hidden category', 'in-hidden', 1, 0, 1);
  await s(story.noPhotos, ids.pre, 'No photos yet', 'no-photos', 1, 0, 3);

  const p = (id: string, st: string, order: number, alt: string) =>
    run(
      'INSERT INTO photos (id,story_id,r2_key_base,width,height,alt,sort_order) VALUES (?,?,?,?,?,?,?)',
      id,
      st,
      `photos/${id}`,
      2048,
      1365,
      alt,
      order,
    );
  await p(photo.a, story.shown, 2, 'second');
  await p(photo.b, story.shown, 1, 'first');
  await p(photo.c, story.featured, 1, 'featured first');
  await p(photo.d, story.draft, 1, 'draft photo');

  await run(
    'INSERT INTO testimonials (id,name,text,sort_order,visible) VALUES (?,?,?,?,1)',
    uid(),
    'Priya',
    'Lovely work',
    2,
  );
  await run(
    'INSERT INTO testimonials (id,name,text,sort_order,visible) VALUES (?,?,?,?,0)',
    uid(),
    'Hidden',
    'Not shown',
    1,
  );

  const v = (id: string, st: string | null, cat: string | null, title: string, order: number) =>
    run(
      'INSERT INTO videos (id,story_id,category_id,provider,url,title,sort_order) VALUES (?,?,?,?,?,?,?)',
      id,
      st,
      cat,
      'youtube',
      'https://youtu.be/x',
      title,
      order,
    );
  await v(uid(), null, null, 'Studio reel', 1);
  await v(uid(), story.shown, null, 'Anaya film', 2);
  await v(uid(), story.draft, null, 'Draft film', 3);
  await run(
    "UPDATE settings SET tagline = 'Stories in light', whatsapp = '919876543210', rebuild_pending = 1 WHERE id = 1",
  );
});

describe('GET /api/public/site', () => {
  it('returns contact settings and the media base, never internal fields', async () => {
    const { res, body } = await get('/api/public/site');
    expect(res.status).toBe(200);
    expect(body.studioName).toBe('Aarambh Studio');
    expect(body.tagline).toBe('Stories in light');
    expect(body.whatsapp).toBe('919876543210');
    expect(body.mediaBase).toBe('/media');
    expect(body).not.toHaveProperty('rebuildPending');
    expect(body).not.toHaveProperty('rebuild_pending');
    expect(body).not.toHaveProperty('lastRebuildAt');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
  });
  it('uses PUBLIC_MEDIA_URL for the media base', async () => {
    const { body } = await get('/api/public/site', { PUBLIC_MEDIA_URL: 'https://img.example.in/' });
    expect(body.mediaBase).toBe('https://img.example.in');
  });
});

describe('GET /api/public/categories', () => {
  it('lists visible categories in order with published story counts', async () => {
    const { body } = await get('/api/public/categories');
    expect(body.categories.map((c: any) => c.slug)).toEqual(['weddings', 'pre-wedding']);
    expect(body.categories[0].storyCount).toBe(2); // the draft is not counted
  });
});

describe('GET /api/public/stories', () => {
  it('returns published stories in visible categories only, ordered', async () => {
    const { body } = await get('/api/public/stories');
    const slugs = body.stories.map((s: any) => s.slug);
    expect(slugs).toEqual(['meera-dev', 'anaya-rohan', 'no-photos']);
    expect(slugs).not.toContain('draft');
    expect(slugs).not.toContain('in-hidden');
  });
  it('cover: uses the chosen photo only if it belongs to the story, else the first photo', async () => {
    const { body } = await get('/api/public/stories');
    const by = (slug: string) => body.stories.find((s: any) => s.slug === slug);
    expect(by('meera-dev').cover.id).toBe(photo.c); // cover_photo_id points at another story's photo -> fallback to its own first photo
    expect(by('anaya-rohan').cover.id).toBe(photo.b); // lowest sort_order
    expect(by('no-photos').cover).toBeNull();
    expect(by('anaya-rohan').photoCount).toBe(2);
  });
  it('filters by category and featured', async () => {
    expect(
      (await get('/api/public/stories?category=pre-wedding')).body.stories.map((s: any) => s.slug),
    ).toEqual(['no-photos']);
    expect((await get('/api/public/stories?featured=1')).body.stories.map((s: any) => s.slug)).toEqual([
      'meera-dev',
    ]);
    expect((await get('/api/public/stories?category=secret')).body.stories).toEqual([]);
  });
  it('photo URLs carry every size', async () => {
    const { body } = await get('/api/public/stories');
    const cover = body.stories[1].cover;
    expect(cover.src).toBe(`/media/photos/${photo.b}-1280.webp`);
    expect(cover.srcset).toBe(
      `/media/photos/${photo.b}-640.webp 640w, /media/photos/${photo.b}-960.webp 960w, /media/photos/${photo.b}-1280.webp 1280w, /media/photos/${photo.b}-2048.webp 2048w`,
    );
    expect(cover).toMatchObject({ width: 2048, height: 1365 });
  });
});

describe('GET /api/public/stories/:slug', () => {
  it('returns photos in order and the story films', async () => {
    const { res, body } = await get('/api/public/stories/anaya-rohan');
    expect(res.status).toBe(200);
    expect(body.photos.map((p: any) => p.alt)).toEqual(['first', 'second']);
    expect(body.videos.map((v: any) => v.title)).toEqual(['Anaya film']);
  });
  it('404s for drafts, hidden-category stories and unknown slugs', async () => {
    for (const slug of ['draft', 'in-hidden', 'nope']) {
      const { res, body } = await get(`/api/public/stories/${slug}`);
      expect(res.status, slug).toBe(404);
      expect(body.error.code).toBe('PORTFOLIO_NOT_FOUND');
    }
  });
});

describe('testimonials and videos', () => {
  it('shows visible testimonials only', async () => {
    const { body } = await get('/api/public/testimonials');
    expect(body.testimonials.map((t: any) => t.name)).toEqual(['Priya']);
  });
  it('shows studio films and films of published stories; hides draft films', async () => {
    const { body } = await get('/api/public/videos');
    expect(body.videos.map((v: any) => v.title)).toEqual(['Studio reel', 'Anaya film']);
    expect(body.videos[1].storySlug).toBe('anaya-rohan');
  });
});

describe('empty database state', () => {
  it('endpoints return empty lists, not errors', async () => {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM videos'),
      env.DB.prepare('DELETE FROM testimonials'),
      env.DB.prepare('DELETE FROM stories'),
      env.DB.prepare('DELETE FROM categories'),
    ]);
    for (const [path, key] of [
      ['/api/public/categories', 'categories'],
      ['/api/public/stories', 'stories'],
      ['/api/public/testimonials', 'testimonials'],
      ['/api/public/videos', 'videos'],
    ] as const) {
      const { res, body } = await get(path);
      expect(res.status).toBe(200);
      expect(body[key]).toEqual([]);
    }
  });
});

describe('dev /media route', () => {
  it('serves stored photos as image/webp with nosniff', async () => {
    const base = 'm'.repeat(21);
    await env.BUCKET.put(`photos/${base}-640.webp`, 'data', { httpMetadata: { contentType: 'text/html' } }); // even a wrongly-typed object
    const res = await call(`/media/photos/${base}-640.webp`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/webp');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });
});
