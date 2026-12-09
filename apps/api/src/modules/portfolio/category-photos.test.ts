import { env } from 'cloudflare:test';
import { nanoid } from 'nanoid';
import { beforeAll, describe, expect, it } from 'vitest';
import { call, login } from '../../../test/helpers';

const j = async <T = any>(r: Response) => (await r.json()) as T;
let cookie = '';
beforeAll(async () => {
  cookie = (await login('13.1.1.1')).cookie;
});
const api = (method: string, path: string, json?: unknown) =>
  call('/api/admin' + path, { method, json, cookie });
const rnd = () => Math.random().toString(36).slice(2, 8);

/** A category with two stories (one published, one a draft) and ready photos, inserted directly. */
async function setup() {
  const cat = await j(await api('POST', '/categories', { name: 'Cat ' + rnd() }));
  const other = await j(await api('POST', '/categories', { name: 'Other ' + rnd() }));
  const story = async (categoryId: string, published: number, title: string) => {
    const id = nanoid();
    await env.DB.prepare('INSERT INTO stories (id, category_id, title, slug, published) VALUES (?,?,?,?,?)')
      .bind(id, categoryId, title, `${title}-${rnd()}`.toLowerCase().replace(/\s/g, '-'), published)
      .run();
    return id;
  };
  const photo = async (storyId: string, status = 'ready', order = 0) => {
    const id = nanoid();
    await env.DB.prepare(
      'INSERT INTO photos (id, story_id, r2_key_base, width, height, alt, status, sort_order) VALUES (?,?,?,?,?,?,?,?)',
    )
      .bind(id, storyId, `photos/${id}`, 1600, 1000, 'alt ' + id.slice(0, 4), status, order)
      .run();
    return id;
  };
  const published = await story(cat.id, 1, 'Published story');
  const draft = await story(cat.id, 0, 'Draft story');
  const elsewhere = await story(other.id, 1, 'Elsewhere');
  return {
    cat,
    other,
    published,
    draft,
    pubPhotos: [await photo(published, 'ready', 0), await photo(published, 'ready', 1)],
    draftPhoto: await photo(draft),
    pendingPhoto: await photo(published, 'pending', 2),
    elsewherePhoto: await photo(elsewhere),
  };
}
const put = (id: string, name: string, extra: object) =>
  api('PUT', `/categories/${id}`, { name, visible: true, ...extra });
const publicCover = async (id: string) =>
  (await j(await call('/api/public/categories'))).categories.find((c: any) => c.id === id)?.cover;

describe('photos of a category', () => {
  it('lists every ready photo of its stories, grouped by story, and nothing else', async () => {
    const s = await setup();
    const r = await api('GET', `/categories/${s.cat.id}/photos`);
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    const { photos } = await j(r);
    const ids = photos.map((p: any) => p.id);
    expect(ids).toContain(s.pubPhotos[0]);
    expect(ids).toContain(s.pubPhotos[1]);
    expect(ids).toContain(s.draftPhoto); // the owner edits drafts too
    expect(ids).not.toContain(s.pendingPhoto); // an upload that never finished
    expect(ids).not.toContain(s.elsewherePhoto); // another category
    expect(photos[0]).toMatchObject({
      storyId: expect.any(String),
      storyTitle: expect.any(String),
      width: 1600,
      focalX: 0.5,
    });
  });

  it('answers 404 for an unknown category, and needs a session', async () => {
    expect((await api('GET', `/categories/${nanoid()}/photos`)).status).toBe(404);
    expect((await call(`/api/admin/categories/${nanoid()}/photos`)).status).toBe(401);
  });

  it('a photo edited from here is edited everywhere (focus point, ceremony, description)', async () => {
    const s = await setup();
    const id = s.pubPhotos[0]!;
    expect(
      (
        await api('PUT', `/photos/${id}`, {
          alt: 'Bride laughing',
          focalX: 0.2,
          focalY: 0.7,
          chapter: 'haldi',
        })
      ).status,
    ).toBe(200);
    const p = (await j(await api('GET', `/categories/${s.cat.id}/photos`))).photos.find(
      (x: any) => x.id === id,
    );
    expect(p).toMatchObject({ alt: 'Bride laughing', focalX: 0.2, focalY: 0.7, chapter: 'haldi' });
  });
});

describe('category cover', () => {
  it('starts empty and the admin list carries it', async () => {
    const s = await setup();
    expect(
      (await j(await api('GET', '/categories'))).categories.find((c: any) => c.id === s.cat.id).coverPhotoId,
    ).toBeNull();
    expect(await publicCover(s.cat.id)).toBeNull();
  });

  it('chooses a photo of one of its stories, and the public list shows it with its sizes', async () => {
    const s = await setup();
    expect((await put(s.cat.id, 'Renamed', { coverPhotoId: s.pubPhotos[1] })).status).toBe(200);
    expect(
      (await j(await api('GET', '/categories'))).categories.find((c: any) => c.id === s.cat.id).coverPhotoId,
    ).toBe(s.pubPhotos[1]);
    const cover = await publicCover(s.cat.id);
    expect(cover).toMatchObject({ id: s.pubPhotos[1], width: 1600, height: 1000 });
    expect(cover.src).toMatch(/-1280\.webp$/);
    expect(cover.srcset).toContain('640w');
  });

  it('leaves the cover alone when the field is left out, and removes it with null', async () => {
    const s = await setup();
    await put(s.cat.id, 'A', { coverPhotoId: s.pubPhotos[0] });
    await put(s.cat.id, 'B', {}); // a rename must not drop the cover
    expect((await publicCover(s.cat.id)).id).toBe(s.pubPhotos[0]);
    await put(s.cat.id, 'C', { coverPhotoId: null });
    expect(await publicCover(s.cat.id)).toBeNull();
  });

  it('refuses a photo from another category, a pending upload and an unknown photo', async () => {
    const s = await setup();
    for (const bad of [s.elsewherePhoto, s.pendingPhoto, nanoid()]) {
      const r = await put(s.cat.id, 'X', { coverPhotoId: bad });
      expect(r.status).toBe(400);
      expect((await j(r)).error.message).toContain('coverPhotoId');
    }
    expect(await publicCover(s.cat.id)).toBeNull();
  });

  it('is not shown while its story is a draft, or if the photo moved to another category', async () => {
    const s = await setup();
    await put(s.cat.id, 'X', { coverPhotoId: s.draftPhoto });
    expect(await publicCover(s.cat.id)).toBeNull(); // a draft is not public
    await put(s.cat.id, 'X', { coverPhotoId: s.pubPhotos[0] });
    expect(await publicCover(s.cat.id)).not.toBeNull();
    await api('PUT', `/photos/${s.pubPhotos[0]}`, { alt: 'x', storyId: s.draft }); // now in the draft story
    expect(await publicCover(s.cat.id)).toBeNull();
    await api('PUT', `/photos/${s.pubPhotos[0]}`, { alt: 'x', storyId: await storyOf(s.elsewherePhoto) });
    expect(await publicCover(s.cat.id)).toBeNull(); // another category's story
  });

  it('is cleared when the photo is deleted', async () => {
    const s = await setup();
    await put(s.cat.id, 'X', { coverPhotoId: s.pubPhotos[0] });
    expect((await api('DELETE', `/photos/${s.pubPhotos[0]}`)).status).toBe(200);
    const row = await env.DB.prepare('SELECT cover_photo_id AS c FROM categories WHERE id = ?')
      .bind(s.cat.id)
      .first<{ c: string | null }>();
    expect(row!.c).toBeNull();
  });

  it('is not shown for a hidden category', async () => {
    const s = await setup();
    await put(s.cat.id, 'X', { coverPhotoId: s.pubPhotos[0], visible: false });
    expect(
      (await j(await call('/api/public/categories'))).categories.some((c: any) => c.id === s.cat.id),
    ).toBe(false);
  });
});

async function storyOf(photoId: string) {
  return (await env.DB.prepare('SELECT story_id AS s FROM photos WHERE id = ?')
    .bind(photoId)
    .first<{ s: string }>())!.s;
}
