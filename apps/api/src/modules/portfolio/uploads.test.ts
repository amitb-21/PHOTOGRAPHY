import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { housekeeping } from '../../cron';
import { call, login, uid, webpBytes } from '../../../test/helpers';

const webp = (n = 64) => webpBytes(n);
const j = async <T = any>(r: Response) => (await r.json()) as T;

async function admin() {
  const { cookie } = await login(
    `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
  );
  const post = (path: string, json?: unknown) =>
    call('/api/admin' + path, { method: 'POST', json: json ?? {}, cookie });
  // Browsers set Content-Length for a Blob body; an in-process Request does not, so add it here.
  const put = (
    path: string,
    body: Uint8Array,
    headers: Record<string, string> = { 'Content-Type': 'image/webp' },
  ) =>
    call('/api/admin' + path, {
      method: 'PUT',
      body,
      headers: { 'Content-Length': String(body.byteLength), ...headers },
      cookie,
    });
  return {
    cookie,
    post,
    put,
    get: (p: string) => call('/api/admin' + p, { cookie }),
    del: (p: string) => call('/api/admin' + p, { method: 'DELETE', cookie }),
  };
}

async function story(a: Awaited<ReturnType<typeof admin>>, published = false) {
  const cat = await j(await a.post('/categories', { name: 'Cat ' + uid() }));
  const s = await j(await a.post('/stories', { categoryId: cat.id, title: 'Story ' + uid(), published }));
  return s.id as string;
}

describe('upload slots', () => {
  it('requires a session for every step', async () => {
    for (const [m, p] of [
      ['POST', '/api/admin/photos/pending'],
      ['PUT', '/api/admin/uploads/' + 'a'.repeat(21) + '/640'],
      ['POST', '/api/admin/photos/' + 'a'.repeat(21) + '/complete'],
    ]) {
      expect((await call(p!, { method: m, json: {} })).status, p).toBe(401);
    }
  });

  it('full flow: pending -> every upload -> complete -> ready; then uploads are refused (409)', async () => {
    const a = await admin();
    const sid = await story(a);
    const slot = await j(await a.post('/photos/pending', { storyId: sid }));
    expect(slot.base).toMatch(/^[A-Za-z0-9_-]{21}$/);
    for (const size of [640, 960, 1280, 2048]) {
      const r = await a.put(`/uploads/${slot.base}/${size}`, webp());
      expect(r.status).toBe(200);
      expect((await j(r)).key).toBe(`photos/${slot.base}-${size}.webp`);
    }
    const stored = await env.BUCKET.get(`photos/${slot.base}-1280.webp`);
    expect(stored?.httpMetadata?.contentType).toBe('image/webp');
    expect((await stored!.arrayBuffer()).byteLength).toBe(64);

    const done = await a.post(`/photos/${slot.base}/complete`, {
      width: 2048,
      height: 1365,
      alt: 'Bride laughing',
    });
    expect(done.status).toBe(201);
    const row = await env.DB.prepare('SELECT status, width, height, alt FROM photos WHERE id = ?')
      .bind(slot.base)
      .first();
    expect(row).toEqual({ status: 'ready', width: 2048, height: 1365, alt: 'Bride laughing' });

    const late = await a.put(`/uploads/${slot.base}/640`, webp(10));
    expect(late.status).toBe(409);
    expect((await j(late)).error.code).toBe('PORTFOLIO_ALREADY_REGISTERED');
    expect(
      (await env.BUCKET.get(`photos/${slot.base}-640.webp`).then((o) => o!.arrayBuffer())).byteLength,
    ).toBe(64); // not overwritten
    expect((await a.post(`/photos/${slot.base}/complete`, { width: 1, height: 1 })).status).toBe(409); // not twice
  });

  it('retry: re-uploading the same size while pending overwrites it', async () => {
    const a = await admin();
    const slot = await j(await a.post('/photos/pending', {}));
    expect((await a.put(`/uploads/${slot.base}/640`, webp(10))).status).toBe(200);
    expect((await a.put(`/uploads/${slot.base}/640`, webp(20))).status).toBe(200);
    expect(
      (await env.BUCKET.get(`photos/${slot.base}-640.webp`).then((o) => o!.arrayBuffer())).byteLength,
    ).toBe(20);
  });

  it('refuses unknown slots, bad ids, bad sizes, wrong types, missing length and oversize', async () => {
    const a = await admin();
    const slot = await j(await a.post('/photos/pending', {}));
    expect((await a.put(`/uploads/${'z'.repeat(21)}/640`, webp())).status).toBe(404); // valid format, never issued
    expect((await a.put(`/uploads/short/640`, webp())).status).toBe(400);
    expect((await a.put(`/uploads/${'..%2F..%2Fetc%2Fpasswd'}/640`, webp())).status).toBe(400);
    expect((await a.put(`/uploads/${slot.base}/999`, webp())).status).toBe(400);
    expect(
      (
        await a.put(`/uploads/${slot.base}/640`, webp(), {
          'Content-Type': 'image/webp',
          'Content-Length': String(15 * 1024 * 1024 + 1),
        })
      ).status,
    ).toBe(413);
    expect(await env.BUCKET.head(`photos/${slot.base}-640.webp`)).toBeNull(); // nothing was written
  });

  it('rejects non-WebP bytes even with an image/webp header (415) and writes nothing', async () => {
    const a = await admin();
    const slot = await j(await a.post('/photos/pending', {}));
    const url = `/uploads/${slot.base}/640`;
    const jpeg = new Uint8Array(64).fill(1);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0], 0);
    const png = new Uint8Array(64).fill(1);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const riffButWav = webpBytes(64);
    riffButWav.set([0x57, 0x41, 0x56, 0x45], 8); // RIFF....WAVE
    const html = new TextEncoder().encode('<script>alert(1)</script> padding padding');
    for (const [name, body] of [
      ['jpeg', jpeg],
      ['png', png],
      ['wav', riffButWav],
      ['html', html],
      ['tiny', new Uint8Array(5).fill(1)],
    ] as const) {
      const r = await a.put(url, body, { 'Content-Type': 'image/webp' });
      expect(r.status, name).toBe(415);
    }
    expect(await env.BUCKET.head(`photos/${slot.base}-640.webp`)).toBeNull();
  });
  it('a rejected retry does not damage the earlier good upload', async () => {
    const a = await admin();
    const slot = await j(await a.post('/photos/pending', {}));
    expect((await a.put(`/uploads/${slot.base}/640`, webp(40))).status).toBe(200);
    expect((await a.put(`/uploads/${slot.base}/640`, new Uint8Array(40).fill(1))).status).toBe(415);
    expect(
      (await env.BUCKET.get(`photos/${slot.base}-640.webp`).then((o) => o!.arrayBuffer())).byteLength,
    ).toBe(40);
  });
  it('the client Content-Type is ignored: the stored type is always image/webp', async () => {
    const a = await admin();
    const slot = await j(await a.post('/photos/pending', {}));
    const r = await a.put(`/uploads/${slot.base}/1280`, webp(), { 'Content-Type': 'text/html' });
    expect(r.status).toBe(200);
    expect((await env.BUCKET.head(`photos/${slot.base}-1280.webp`))?.httpMetadata?.contentType).toBe(
      'image/webp',
    );
  });
  it('a body shorter than its declared Content-Length fails and stores nothing', async () => {
    const a = await admin();
    const slot = await j(await a.post('/photos/pending', {}));
    let status: number;
    try {
      status = (
        await a.put(`/uploads/${slot.base}/640`, webp(64), {
          'Content-Type': 'image/webp',
          'Content-Length': '999',
        })
      ).status;
    } catch {
      status = 500;
    }
    expect(status).toBeGreaterThanOrEqual(400);
    expect(await env.BUCKET.head(`photos/${slot.base}-640.webp`)).toBeNull();
  });
  it('complete needs every size', async () => {
    const a = await admin();
    const slot = await j(await a.post('/photos/pending', {}));
    await a.put(`/uploads/${slot.base}/640`, webp());
    const r = await a.post(`/photos/${slot.base}/complete`, { width: 640, height: 427 });
    expect(r.status).toBe(409);
    expect((await j(r)).error.code).toBe('MEDIA_UPLOADS_INCOMPLETE');
  });

  it('pending photos are invisible publicly and in admin lists', async () => {
    const a = await admin();
    const sid = await story(a, true);
    const slot = await j(await a.post('/photos/pending', { storyId: sid }));
    const detail = await j(await a.get('/stories/' + sid));
    expect(detail.photos).toEqual([]);
    const list = await j(await a.get('/stories'));
    expect(list.stories.find((s: any) => s.id === sid).photoCount).toBe(0);
    expect(slot.base).toBeTruthy();
  });

  it('new photos append to the end of their story', async () => {
    const a = await admin();
    const sid = await story(a);
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const slot = await j(await a.post('/photos/pending', { storyId: sid }));
      for (const size of [640, 960, 1280, 2048]) await a.put(`/uploads/${slot.base}/${size}`, webp());
      await a.post(`/photos/${slot.base}/complete`, { width: 100, height: 100 });
      ids.push(slot.base);
    }
    const detail = await j(await a.get('/stories/' + sid));
    expect(detail.photos.map((p: any) => p.id)).toEqual(ids);
    // The admin list shows the first photo until the owner picks a cover.
    const list = await j(await a.get('/stories'));
    expect(list.stories.find((s: any) => s.id === sid).thumbId).toBe(ids[0]);
  });
});

describe('focus point and ceremony', () => {
  it('start at the defaults, change only when sent, reach the public story, and reject bad values', async () => {
    const a = await admin();
    const sid = await story(a, true);
    const slot = await j(await a.post('/photos/pending', { storyId: sid }));
    for (const size of [640, 960, 1280, 2048]) await a.put(`/uploads/${slot.base}/${size}`, webp());
    await a.post(`/photos/${slot.base}/complete`, { width: 100, height: 100 });
    const save = (json: unknown) =>
      call(`/api/admin/photos/${slot.base}`, { method: 'PUT', json, cookie: a.cookie });
    const mine = async () => (await j(await a.get('/stories/' + sid))).photos[0];

    expect(await mine()).toMatchObject({ focalX: 0.5, focalY: 0.35, chapter: null });
    expect((await save({ alt: '', focalX: 0.2, focalY: 0.8, chapter: 'haldi' })).status).toBe(200);
    await save({ alt: 'renamed' }); // leaves the rest alone
    expect(await mine()).toMatchObject({ alt: 'renamed', focalX: 0.2, focalY: 0.8, chapter: 'haldi' });

    const slug = (await j(await a.get('/stories/' + sid))).slug;
    const seen = await j(await call(`/api/public/stories/${slug}`));
    expect(seen.photos[0]).toMatchObject({ focalX: 0.2, focalY: 0.8, chapter: 'haldi' });
    expect(seen.cover).toMatchObject({ focalX: 0.2, focalY: 0.8 });

    await save({ alt: '', chapter: null });
    expect((await mine()).chapter).toBeNull();
    expect((await save({ alt: '', focalX: 1.5 })).status).toBe(400);
    expect((await save({ alt: '', chapter: 'party' })).status).toBe(400);
  });
});

describe('hourly cleanup of abandoned slots', () => {
  it('deletes pending rows older than 24 h and their R2 objects; keeps fresh and ready ones', async () => {
    const a = await admin();
    const mk = async () => {
      const s = await j(await a.post('/photos/pending', {}));
      for (const size of [640, 960, 1280, 2048]) await a.put(`/uploads/${s.base}/${size}`, webp());
      return s.base as string;
    };
    const old = await mk();
    const fresh = await mk();
    const ready = await mk();
    await a.post(`/photos/${ready}/complete`, { width: 10, height: 10 });
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    await env.DB.prepare('UPDATE photos SET created_at = ? WHERE id = ?').bind(hoursAgo(25), old).run();
    await env.DB.prepare('UPDATE photos SET created_at = ? WHERE id = ?').bind(hoursAgo(23), fresh).run();
    await env.DB.prepare('UPDATE photos SET created_at = ? WHERE id = ?').bind(hoursAgo(48), ready).run(); // old but ready: must survive

    const r = await housekeeping(env);
    expect(r.pendingPhotosDeleted).toBe(1);
    expect(await env.DB.prepare('SELECT id FROM photos WHERE id = ?').bind(old).first()).toBeNull();
    for (const size of [640, 960, 1280, 2048])
      expect(await env.BUCKET.head(`photos/${old}-${size}.webp`)).toBeNull();
    expect(await env.DB.prepare('SELECT id FROM photos WHERE id = ?').bind(fresh).first()).not.toBeNull();
    expect(await env.BUCKET.head(`photos/${fresh}-640.webp`)).not.toBeNull();
    expect(await env.DB.prepare('SELECT id FROM photos WHERE id = ?').bind(ready).first()).not.toBeNull();
    expect(await env.BUCKET.head(`photos/${ready}-640.webp`)).not.toBeNull();
  });

  it('also removes login failures older than an hour', async () => {
    const old = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await env.DB.prepare("INSERT INTO login_failures (subject, at) VALUES ('ip:old', ?), ('ip:new', ?)")
      .bind(old, new Date().toISOString())
      .run();
    await housekeeping(env);
    const left = await env.DB.prepare(
      "SELECT subject FROM login_failures WHERE subject IN ('ip:old','ip:new')",
    ).all<{ subject: string }>();
    expect(left.results.map((r) => r.subject)).toEqual(['ip:new']);
  });
});
