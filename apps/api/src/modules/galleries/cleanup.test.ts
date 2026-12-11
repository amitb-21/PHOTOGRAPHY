import { env } from 'cloudflare:test';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login, webpBytes } from '../../../test/helpers';
import { outbox } from '../../lib/email';
import { purgeGalleryCache } from '../../lib/purge';
import { createGalleryCleanup } from './cleanup';
import { galleryCleanupFromEnv } from './compose';

let cookie: string;
let api: ReturnType<typeof adminApi>;
let packageId: string;
let offset = 300;

beforeAll(async () => {
  cookie = (await login('76.5.200.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
  packageId = (await shop(cookie, 8)).pkg;
});

async function gallery(photos = 2) {
  const made = await submitted(packageId, day(offset++));
  const bookingId = (await j(await api('GET', `/bookings?q=${made.code}`))).items[0].id as string;
  const pay = (await j(await api('GET', `/bookings/${bookingId}`))).payments[0];
  await api('POST', `/payments/${pay.id}/verify`, {});
  const body = { bookingId, pin: '482913', selectionLimit: null, extraPrice: 0, downloads: true };
  const id = (await j(await api('POST', '/galleries', body))).id as string;
  const paths = Array.from({ length: photos }, (_, i) => `${i}.jpg`);
  for (const slot of (await j(await api('POST', `/galleries/${id}/slots`, { paths }))).items)
    for (const kind of ['preview', 'thumb?width=100&height=80']) {
      const bytes = webpBytes(64);
      await call(`/api/admin/galleries/${id}/photos/${slot.id}/${kind}`, {
        method: 'PUT',
        cookie,
        body: bytes,
        headers: { 'Content-Length': String(bytes.length) },
      });
    }
  return { id, bookingId, code: made.code as string };
}

const files = async (id: string) => {
  const rows = await env.DB.prepare('SELECT object_key AS k FROM gallery_photos WHERE gallery_id = ?')
    .bind(id)
    .all<{ k: string }>();
  let there = 0;
  for (const { k } of rows.results) there += (await env.GALLERY.list({ prefix: k })).objects.length;
  return there;
};
const status = async (id: string) => (await j(await api('GET', `/galleries/${id}`))).status as string;
const later = (days: number) => galleryCleanupFromEnv(env, () => new Date(Date.now() + days * 86_400_000));
const mailsAbout = (since: number, text: string) =>
  outbox.slice(since).filter((m) => m.subject.includes(text) || m.text.includes(text));

describe('finishing a gallery', () => {
  it('saves the link and emails the customer; only https links', async () => {
    const g = await gallery();
    const deliver = (url: string) => api('POST', `/galleries/${g.id}/deliver`, { url });
    for (const bad of ['', 'drive.google.com/x', 'http://example.com/x', 'javascript:alert(1)'])
      expect((await deliver(bad)).status, bad).toBe(400);
    const since = outbox.length;
    expect((await j(await deliver('https://drive.google.com/folder/abc'))).sentTo).toBeTruthy();
    expect(outbox[since]!.subject).toBe(`Your photos are ready (${g.code})`);
    expect(outbox[since]!.text).toContain('https://drive.google.com/folder/abc');
    expect((await j(await api('GET', `/galleries/${g.id}`))).deliveredAt).toBeTruthy();

    const failed = await call(`/api/admin/galleries/${g.id}/deliver`, {
      method: 'POST',
      cookie,
      json: { url: 'https://example.com/y' },
      env: { ENV: 'production', EMAIL_MODE: 'off' },
    });
    expect(await j(failed)).toEqual({ sentTo: null });
    expect((await j(await api('GET', `/galleries/${g.id}`))).deliveryUrl).toBe('https://example.com/y');
  });

  it('deleting removes every file, closes the link, and keeps names and picks', async () => {
    const g = await gallery(3);
    await env.DB.prepare(
      'INSERT INTO selections (photo_id, gallery_id) SELECT id, gallery_id FROM gallery_photos WHERE gallery_id = ? LIMIT 2',
    )
      .bind(g.id)
      .run();
    expect(await files(g.id)).toBe(6);
    expect((await api('DELETE', `/galleries/${g.id}`)).status).toBe(200);
    expect(await files(g.id)).toBe(0);
    expect(await status(g.id)).toBe('deleted');
    expect((await call(`/api/galleries/${g.id}`)).status).toBe(404);
    expect((await j(await api('GET', `/galleries/${g.id}/selection`))).items).toHaveLength(2);
    expect((await api('DELETE', `/galleries/${g.id}`)).status).toBe(200); // again is harmless
    expect((await api('POST', `/galleries/${g.id}/slots`, { paths: ['a.jpg'] })).status).toBe(409);
  });

  it('is only for the signed-in owner', async () => {
    const g = await gallery(1);
    expect((await call(`/api/admin/galleries/${g.id}`, { method: 'DELETE' })).status).toBe(401);
    expect(await files(g.id)).toBe(2);
  });
});

describe('the daily look', () => {
  it('reminds every day about a cancelled booking and deletes its photos after 7 days', async () => {
    const g = await gallery();
    await env.DB.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ?")
      .bind(new Date().toISOString(), g.bookingId)
      .run();
    const since = outbox.length;
    await later(1).daily();
    await later(2).daily();
    expect(mailsAbout(since, g.code).filter((m) => m.subject.includes('will be deleted'))).toHaveLength(2);
    expect(await files(g.id)).toBe(4);
    const alerts = await j(await api('GET', '/galleries/alerts'));
    expect(alerts.cancelled.map((c: { id: string }) => c.id)).toContain(g.id);

    await later(7).daily();
    expect(await files(g.id)).toBe(0);
    expect(await status(g.id)).toBe('deleted');
  });

  it('never deletes any other gallery, and reminds weekly from 30 days after delivery', async () => {
    const g = await gallery();
    await api('POST', `/galleries/${g.id}/deliver`, { url: 'https://example.com/z' });
    const reminders = async (days: number) => {
      const since = outbox.length;
      await later(days).daily();
      return mailsAbout(since, g.code).filter((m) => m.subject.startsWith('Photo galleries you can delete'))
        .length;
    };
    expect(await reminders(29)).toBe(0);
    expect(await reminders(31)).toBe(1);
    expect(await reminders(33)).toBe(0); // not every day
    expect(await reminders(38)).toBe(1);
    await later(400).daily();
    expect(await status(g.id)).toBe('open');
    expect(await files(g.id)).toBe(4);
  });
});

describe('a delete that fails', () => {
  it('does not stop the others', async () => {
    const row = (id: string) => ({ id, cancelledAt: '2026-01-01T00:00:00.000Z', deliveredAt: null });
    const gone: string[] = [];
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await createGalleryCleanup({
      repo: {
        watched: async () => [row('broken'), row('fine')],
        objectKeys: async (id: string) => [id],
        markDeleted: async (id: string) => void gone.push(id),
        owner: async () => ({ ownerEmails: [] }),
      },
      storage: {
        remove: async ([id]: string[]) => {
          if (id === 'broken') throw new Error('R2 is down');
        },
      },
      usage: {
        measure: async () => 0,
        countGalleries: async () => {},
        stored: async () => ({ warnedAt: null }),
      },
      purge: async () => {},
      mailer: {},
      adminUrl: '',
      now: () => new Date(),
    } as unknown as Parameters<typeof createGalleryCleanup>[0]).daily();
    expect(gone).toEqual(['fine']);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});

describe('storage nearly full', () => {
  const fill = (bytes: number) =>
    env.DB.prepare('UPDATE storage_state SET other_bytes = ?, warned_at = NULL').bind(bytes).run();
  afterEach(() => fill(0));

  it('refuses new uploads of both kinds and deletes nothing', async () => {
    const g = await gallery(1);
    await fill(9_000_000_000);
    const more = await api('POST', `/galleries/${g.id}/slots`, { paths: ['b.jpg'] });
    expect(more.status).toBe(409);
    expect((await j(more)).error.message).toContain('Delete a finished photo gallery');
    const portfolio = await api('POST', '/photos/pending', { storyId: null });
    expect((await j(portfolio)).error.code).toBe('COMMON_STORAGE_FULL');
    expect(await files(g.id)).toBe(2);
    await fill(0);
    expect((await api('POST', `/galleries/${g.id}/slots`, { paths: ['b.jpg'] })).status).toBe(200);
  });

  it('measures what is really there', async () => {
    await env.PROOFS.put('measure-me', new Uint8Array(12_345));
    const use = await j(await api('GET', '/galleries/storage'));
    expect(use.total).toBe(10_000_000_000);
    expect(use.used).toBeGreaterThanOrEqual(12_345);
  });
});

describe('clearing the cache after a delete', () => {
  const live = { GALLERY_MEDIA_URL: 'https://photos.studio.example', CF_ZONE_ID: 'z1', CF_PURGE_TOKEN: 't' };

  it('asks Cloudflare to clear the photo address', async () => {
    const fetcher = vi.fn(async () => new Response('{}'));
    await purgeGalleryCache(live, fetcher as unknown as typeof fetch);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.cloudflare.com/client/v4/zones/z1/purge_cache');
    expect(JSON.parse(init.body as string)).toEqual({ hosts: ['photos.studio.example'] });
  });

  it('does nothing locally, and a failure is only logged', async () => {
    const never = vi.fn();
    await purgeGalleryCache({ ...live, GALLERY_MEDIA_URL: '/media/g' }, never as unknown as typeof fetch);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await purgeGalleryCache({ ...live, CF_PURGE_TOKEN: undefined }, never as unknown as typeof fetch);
    await purgeGalleryCache(live, (async () => Promise.reject(new Error('offline'))) as typeof fetch);
    expect(never).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(2);
    log.mockRestore();
  });
});
