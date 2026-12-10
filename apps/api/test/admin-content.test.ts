import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { call, login, webpBytes } from './helpers';

const j = async <T = any>(r: Response) => (await r.json()) as T;
let cookie = '';
beforeAll(async () => {
  cookie = (await login('11.1.1.1')).cookie;
});
const api = (method: string, path: string, json?: unknown) =>
  call('/api/admin' + path, { method, json, cookie });
const post = (p: string, b: unknown) => api('POST', p, b);
const pending = async () =>
  (await env.DB.prepare('SELECT rebuild_pending AS p FROM settings WHERE id = 1').first<{ p: number }>())!.p;
// Inside the 2-minute window every save only flags the rebuild; the immediate path is tested in rebuild.test.ts.
const clear = () =>
  env.DB.prepare('UPDATE settings SET rebuild_pending = 0, last_rebuild_at = ? WHERE id = 1')
    .bind(new Date().toISOString())
    .run();

async function cat(name = 'Weddings ' + Math.random().toString(36).slice(2, 7), extra = {}) {
  const r = await post('/categories', { name, ...extra });
  expect(r.status).toBe(201);
  return (await j(r)) as { id: string; slug: string };
}
async function photo(storyId: string) {
  const slot = await j(await post('/photos/pending', { storyId }));
  for (const size of [640, 960, 1280, 2048]) {
    await call(`/api/admin/uploads/${slot.base}/${size}`, {
      method: 'PUT',
      body: webpBytes(16),
      headers: { 'Content-Type': 'image/webp', 'Content-Length': '16' },
      cookie,
    });
  }
  await post(`/photos/${slot.base}/complete`, { width: 800, height: 600 });
  return slot.base as string;
}

describe('access and caching', () => {
  it('every admin content route needs a session', async () => {
    for (const [m, p] of [
      ['GET', '/categories'],
      ['POST', '/stories'],
      ['PUT', '/settings'],
      ['POST', '/reorder'],
      ['DELETE', '/videos/x'],
      ['GET', '/testimonials'],
    ]) {
      expect(
        (await call('/api/admin' + p, { method: m, json: m === 'GET' ? undefined : {} })).status,
        `${m} ${p}`,
      ).toBe(401);
    }
  });
  it('mutations from a foreign Origin are refused', async () => {
    const r = await call('/api/admin/categories', {
      method: 'POST',
      json: { name: 'x' },
      cookie,
      origin: 'https://evil.example',
    });
    expect(r.status).toBe(403);
  });
  it('admin responses are Cache-Control: no-store', async () => {
    expect((await api('GET', '/categories')).headers.get('Cache-Control')).toBe('no-store');
    expect((await call('/api/admin/categories')).headers.get('Cache-Control')).toBe('no-store'); // even the 401
  });
  it('public responses: 60 s for browsers, no-store when the build asks for fresh data', async () => {
    const plain = await call('/api/public/site');
    expect(plain.headers.get('Cache-Control')).toBe('public, max-age=60');
    const build = await call('/api/public/site', { headers: { 'Cache-Control': 'no-cache' } });
    expect(build.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('categories', () => {
  it('creates with an auto slug (unique), appends to the order, and lists', async () => {
    const a = await cat('Haldi & Mehendi');
    const b = await cat('Haldi & Mehendi');
    expect(a.slug).toBe('haldi-and-mehendi');
    expect(b.slug).toBe('haldi-and-mehendi-2');
    const list = (await j(await api('GET', '/categories'))).categories;
    const ia = list.findIndex((c: any) => c.id === a.id);
    expect(list.findIndex((c: any) => c.id === b.id)).toBeGreaterThan(ia);
    expect(list[ia].visible).toBe(true);
  });
  it('explicit slug clash is 409; unknown id is 404; bad body is 400', async () => {
    const a = await cat();
    expect((await post('/categories', { name: 'Other', slug: a.slug })).status).toBe(409);
    expect((await api('PUT', '/categories/nope', { name: 'x' })).status).toBe(404);
    expect((await post('/categories', { name: '   ' })).status).toBe(400);
  });
  it('cannot delete a category that still has stories (409); can once empty', async () => {
    const c = await cat();
    const s = await j(await post('/stories', { categoryId: c.id, title: 'A story' }));
    const blocked = await api('DELETE', '/categories/' + c.id);
    expect(blocked.status).toBe(409);
    expect((await j(blocked)).error.code).toBe('PORTFOLIO_CATEGORY_NOT_EMPTY');
    await api('DELETE', '/stories/' + s.id);
    expect((await api('DELETE', '/categories/' + c.id)).status).toBe(200);
  });
});

describe('stories', () => {
  it('create: unique slug from title, bad refs rejected, cover not allowed yet', async () => {
    const c = await cat();
    const a = await j(
      await post('/stories', { categoryId: c.id, title: 'Anaya & Rohan', eventDate: '2027-02-14' }),
    );
    const b = await j(await post('/stories', { categoryId: c.id, title: 'Anaya & Rohan' }));
    expect(a.slug).toBe('anaya-and-rohan');
    expect(b.slug).toBe('anaya-and-rohan-2');
    expect((await post('/stories', { categoryId: 'n'.repeat(21), title: 'x' })).status).toBe(400);
    expect(
      (await post('/stories', { categoryId: c.id, title: 'x', coverPhotoId: 'p'.repeat(21) })).status,
    ).toBe(400);
  });
  it("cover must be one of the story's own ready photos", async () => {
    const c = await cat();
    const s = await j(await post('/stories', { categoryId: c.id, title: 'With photos' }));
    const other = await j(await post('/stories', { categoryId: c.id, title: 'Other' }));
    const mine = await photo(s.id);
    const theirs = await photo(other.id);
    const body = (coverPhotoId: string) => ({ categoryId: c.id, title: 'With photos', coverPhotoId });
    expect((await api('PUT', '/stories/' + s.id, body(theirs))).status).toBe(400);
    expect((await api('PUT', '/stories/' + s.id, body(mine))).status).toBe(200);
    expect((await j(await api('GET', '/stories/' + s.id))).coverPhotoId).toBe(mine);
  });
  it('PATCH toggles publish/feature; empty patch is 400', async () => {
    const c = await cat();
    const s = await j(await post('/stories', { categoryId: c.id, title: 'Toggle me' }));
    expect((await api('PATCH', '/stories/' + s.id, {})).status).toBe(400);
    expect((await api('PATCH', '/stories/' + s.id, { published: true })).status).toBe(200);
    const row = await j(await api('GET', '/stories/' + s.id));
    expect(row.published).toBe(true);
    expect(row.featured).toBe(false);
    expect((await call('/api/public/stories/' + s.slug)).status).toBe(200); // visible to the world now
    await api('PATCH', '/stories/' + s.id, { published: false });
    expect((await call('/api/public/stories/' + s.slug)).status).toBe(404);
  });
  it('deleting a story removes its photos and their R2 objects', async () => {
    const c = await cat();
    const s = await j(await post('/stories', { categoryId: c.id, title: 'Doomed' }));
    const p = await photo(s.id);
    expect(await env.BUCKET.head(`photos/${p}-2048.webp`)).not.toBeNull();
    expect((await api('DELETE', '/stories/' + s.id)).status).toBe(200);
    expect(await env.DB.prepare('SELECT id FROM photos WHERE id = ?').bind(p).first()).toBeNull();
    for (const size of [640, 960, 1280, 2048])
      expect(await env.BUCKET.head(`photos/${p}-${size}.webp`)).toBeNull();
  });
});

describe('photos', () => {
  it('delete clears cover and about-photo references and the R2 objects', async () => {
    const c = await cat();
    const s = await j(await post('/stories', { categoryId: c.id, title: 'Cover story' }));
    const p = await photo(s.id);
    await api('PUT', '/stories/' + s.id, { categoryId: c.id, title: 'Cover story', coverPhotoId: p });
    const settings = await j(await api('GET', '/settings'));
    expect((await api('PUT', '/settings', { ...settings, aboutPhotoId: p })).status).toBe(200);
    expect((await api('DELETE', '/photos/' + p)).status).toBe(200);
    expect((await j(await api('GET', '/stories/' + s.id))).coverPhotoId).toBeNull();
    expect((await j(await api('GET', '/settings'))).aboutPhotoId).toBeNull();
    expect(await env.BUCKET.head(`photos/${p}-640.webp`)).toBeNull();
  });
  it('moving a photo to another story appends it there', async () => {
    const c = await cat();
    const s1 = await j(await post('/stories', { categoryId: c.id, title: 'One' }));
    const s2 = await j(await post('/stories', { categoryId: c.id, title: 'Two' }));
    const keep = await photo(s2.id);
    const mv = await photo(s1.id);
    expect((await api('PUT', '/photos/' + mv, { storyId: s2.id, alt: 'moved' })).status).toBe(200);
    expect((await j(await api('GET', '/stories/' + s2.id))).photos.map((p: any) => p.id)).toEqual([keep, mv]);
    expect((await j(await api('GET', '/stories/' + s1.id))).photos).toEqual([]);
  });
});

describe('videos and testimonials', () => {
  it('video must match its provider, and may attach to a story or a category, not both', async () => {
    const c = await cat();
    const s = await j(await post('/stories', { categoryId: c.id, title: 'Film story' }));
    const ok = { provider: 'youtube', url: 'https://youtu.be/abc', title: 'Teaser' };
    expect((await post('/videos', { ...ok, url: 'https://evil.example/x' })).status).toBe(400);
    expect((await post('/videos', { ...ok, storyId: s.id, categoryId: c.id })).status).toBe(400);
    expect((await post('/videos', { ...ok, storyId: 'x'.repeat(21) })).status).toBe(400);
    const made = await post('/videos', { ...ok, storyId: s.id });
    expect(made.status).toBe(201);
    const id = (await j(made)).id;
    expect((await api('PUT', '/videos/' + id, { ...ok, title: 'Renamed' })).status).toBe(200);
    expect((await api('DELETE', '/videos/' + id)).status).toBe(200);
    expect((await api('DELETE', '/videos/' + id)).status).toBe(404);
  });
  it('testimonials: create, hide, delete', async () => {
    const made = await j(await post('/testimonials', { name: 'Priya', text: 'Lovely' }));
    expect(
      (await api('PUT', '/testimonials/' + made.id, { name: 'Priya', text: 'Lovely', visible: false }))
        .status,
    ).toBe(200);
    const row = (await j(await api('GET', '/testimonials'))).testimonials.find((t: any) => t.id === made.id);
    expect(row.visible).toBe(false);
    expect((await api('DELETE', '/testimonials/' + made.id)).status).toBe(200);
  });
});

describe('settings', () => {
  it('GET/PUT round-trip and validation', async () => {
    const s = await j(await api('GET', '/settings'));
    expect(s.studioName).toBe('Aarambh Studio');
    expect(
      (await api('PUT', '/settings', { ...s, tagline: 'Stories in light', whatsapp: '919876543210' })).status,
    ).toBe(200);
    expect((await j(await call('/api/public/site'))).tagline).toBe('Stories in light');
    expect((await api('PUT', '/settings', { ...s, whatsapp: '+91 98765' })).status).toBe(400);
    expect((await api('PUT', '/settings', { ...s, aboutPhotoId: 'q'.repeat(21) })).status).toBe(400);
  });
});

describe('reorder', () => {
  it('rewrites sort_order to the given order; unknown ids and non-whitelisted tables are rejected', async () => {
    const c = await cat();
    const mk = async (t: string) =>
      (await j(await post('/stories', { categoryId: c.id, title: t }))).id as string;
    const [a, b, d] = [await mk('A'), await mk('B'), await mk('D')];
    expect((await post('/reorder', { table: 'stories', ids: [d, a, b] })).status).toBe(200);
    const list = (await j(await api('GET', '/stories?categoryId=' + c.id))).stories;
    expect(list.map((s: any) => s.id)).toEqual([d, a, b]);
    expect((await post('/reorder', { table: 'stories', ids: [d, 'u'.repeat(21)] })).status).toBe(404);
    expect((await post('/reorder', { table: 'admin_users', ids: [d] })).status).toBe(400);
    expect((await post('/reorder', { table: 'sessions; DROP TABLE stories', ids: [d] })).status).toBe(400);
    expect((await call('/api/public/categories')).status).toBe(200); // tables intact
  });
  it('handles more than 100 ids (D1 bind limit)', async () => {
    const c = await cat();
    const ids: string[] = [];
    for (let i = 0; i < 120; i++)
      ids.push((await j(await post('/stories', { categoryId: c.id, title: 'S' + i }))).id);
    const reversed = [...ids].reverse();
    expect((await post('/reorder', { table: 'stories', ids: reversed })).status).toBe(200);
    const list = (await j(await api('GET', '/stories?categoryId=' + c.id))).stories;
    expect(list.map((s: any) => s.id)).toEqual(reversed);
  }, 20_000); // 120 inserts and a reorder: over the 5 s default on a busy laptop
});

describe('rebuild flag (step 8 adds the immediate path)', () => {
  it('published changes flag a rebuild; draft-only changes do not', async () => {
    const c = await cat();
    await clear();
    const draft = await j(await post('/stories', { categoryId: c.id, title: 'Draft only' }));
    await api('PUT', '/stories/' + draft.id, { categoryId: c.id, title: 'Draft only, edited' });
    await photo(draft.id);
    expect(await pending()).toBe(0);

    await api('PATCH', '/stories/' + draft.id, { published: true });
    expect(await pending()).toBe(1);
    await clear();
    await photo(draft.id); // now published: a new photo is public content
    expect(await pending()).toBe(1);
    await clear();
    await api('PATCH', '/stories/' + draft.id, { published: false }); // unpublishing changes the public site too
    expect(await pending()).toBe(1);
  });
});
