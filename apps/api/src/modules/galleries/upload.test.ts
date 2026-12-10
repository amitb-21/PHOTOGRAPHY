import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login, webpBytes } from '../../../test/helpers';

let cookie: string;
let api: ReturnType<typeof adminApi>;
let gallery: string;
let other: string;

beforeAll(async () => {
  cookie = (await login('76.2.0.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
  const packageId = (await shop(cookie, 4)).pkg;
  const make = async (offset: number) => {
    const made = await submitted(packageId, day(offset));
    const id = (await j(await api('GET', `/bookings?q=${made.code}`))).items[0].id;
    const pay = (await j(await api('GET', `/bookings/${id}`))).payments[0];
    await api('POST', `/payments/${pay.id}/verify`, {});
    const body = { bookingId: id, pin: '123123', selectionLimit: 100, extraPrice: 0, downloads: true };
    return (await j(await api('POST', '/galleries', body))).id as string;
  };
  gallery = await make(50);
  other = await make(51);
});

const slots = async (paths: string[], id = gallery) => api('POST', `/galleries/${id}/slots`, { paths });
const put = (photoId: string, kind: string, bytes: Uint8Array, id = gallery) =>
  call(`/api/admin/galleries/${id}/photos/${photoId}/${kind}`, {
    method: 'PUT',
    cookie,
    body: bytes,
    headers: { 'Content-Length': String(bytes.length) },
  });
const thumb = (photoId: string, bytes = webpBytes(100), id = gallery) =>
  put(photoId, 'thumb?width=2048&height=1365', bytes, id);
const row = (id: string) =>
  env.DB.prepare('SELECT status, bytes, width, object_key AS objectKey FROM gallery_photos WHERE id = ?')
    .bind(id)
    .first<{ status: string; bytes: number; width: number; objectKey: string }>();

describe('upload slots', () => {
  it('gives one slot per file; the same name in any capitals is the same photo', async () => {
    const first = (await j(await slots(['Haldi/IMG_0001.JPG', 'Sangeet\\IMG_0001.JPG']))).items;
    expect(first.map((i: { uploaded: boolean }) => i.uploaded)).toEqual([false, false]);
    expect(first[0].id).not.toBe(first[1].id);
    expect(first[1].path).toBe('Sangeet/IMG_0001.JPG');
    const again = (await j(await slots(['haldi/img_0001.jpg', 'haldi/IMG_0001.jpg']))).items;
    expect(again.map((i: { id: string }) => i.id)).toEqual([first[0].id, first[0].id]);
  });

  it('refuses names that could leave the folder or break the kit', async () => {
    for (const bad of ['../x.jpg', '/x.jpg', 'a//x.jpg', 'C:/x.jpg', 'a/x?.jpg', 'x.jpg ', 'a./x.jpg'])
      expect((await slots([bad])).status, bad).toBe(400);
    expect((await slots([])).status).toBe(400);
    expect((await slots(Array.from({ length: 101 }, (_, i) => `n${i}.jpg`))).status).toBe(400);
  });
});

describe('uploading a photo', () => {
  it('is ready after both copies, and a resumed upload skips it', async () => {
    const [slot] = (await j(await slots(['Reception/DSC 42.jpg']))).items;
    expect((await thumb(slot.id)).status).toBe(409); // the preview goes first
    expect((await put(slot.id, 'preview', webpBytes(3000))).status).toBe(200);
    expect((await row(slot.id))!.status).toBe('pending');
    // stopped here: asking again gives the same slot, still to be uploaded
    expect((await j(await slots(['Reception/DSC 42.jpg']))).items[0]).toMatchObject({
      id: slot.id,
      uploaded: false,
    });
    expect((await thumb(slot.id)).status).toBe(200);
    expect(await row(slot.id)).toMatchObject({ status: 'ready', bytes: 3100, width: 2048 });
    expect((await j(await slots(['reception/dsc 42.jpg']))).items[0].uploaded).toBe(true);
    // sending it again (a lost reply) changes nothing
    expect((await thumb(slot.id, webpBytes(900))).status).toBe(200);
    expect((await row(slot.id))!.bytes).toBe(3100);
    expect((await j(await api('GET', `/galleries/${gallery}`))).photos).toBe(1);
  });

  it('stores WebP only, within the size limit, under a long random name', async () => {
    const [slot] = (await j(await slots(['checks.jpg']))).items;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);
    expect((await put(slot.id, 'preview', jpeg)).status).toBe(415);
    expect((await put(slot.id, 'preview', webpBytes(4 * 1024 * 1024 + 1))).status).toBe(413);
    expect((await put(slot.id, 'preview', webpBytes(500))).status).toBe(200);
    expect((await thumb(slot.id, webpBytes(600 * 1024))).status).toBe(413);
    expect((await put(slot.id, 'thumb', webpBytes(100))).status).toBe(400); // no width and height
    const { objectKey } = (await row(slot.id))!;
    expect(objectKey).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(await env.GALLERY.head(`${objectKey}-2048.webp`)).toBeTruthy();
    expect(await env.BUCKET.head(`${objectKey}-2048.webp`)).toBeNull(); // not in the portfolio bucket

    const served = await call(`/media/g/${objectKey}-2048.webp`);
    expect(served.status).toBe(200);
    expect(served.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(served.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(served.headers.get('Cache-Control')).toBe('public, max-age=86400');
    await served.arrayBuffer();
    expect((await call('/media/g/')).status).toBe(404);
    const live = await call(`/media/g/${objectKey}-2048.webp`, { env: { ENV: 'production' } });
    expect(live.status).toBe(404); // production serves the bucket from its own domain
  });

  it("does not take a photo of another gallery's slot, or anyone signed out", async () => {
    const [slot] = (await j(await slots(['mine.jpg']))).items;
    expect((await put(slot.id, 'preview', webpBytes(50), other)).status).toBe(404);
    const out = await call(`/api/admin/galleries/${gallery}/slots`, {
      method: 'POST',
      json: { paths: ['a.jpg'] },
    });
    expect(out.status).toBe(401);
  });
});
