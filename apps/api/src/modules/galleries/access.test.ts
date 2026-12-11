import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login, webpBytes } from '../../../test/helpers';
import { outbox } from '../../lib/email';
import { createGalleriesRepository } from './repository';
import { makePass, passIsGood } from './session';

let cookie: string;
let api: ReturnType<typeof adminApi>;
let packageId: string;
let offset = 60;
let ips = 0;
const ip = () => `76.3.${Math.floor(++ips / 250)}.${ips % 250}`;

beforeAll(async () => {
  cookie = (await login('76.3.200.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
  packageId = (await shop(cookie, 8)).pkg;
});

async function gallery(pin = '482913') {
  const made = await submitted(packageId, day(offset++));
  const id = (await j(await api('GET', `/bookings?q=${made.code}`))).items[0].id;
  const pay = (await j(await api('GET', `/bookings/${id}`))).payments[0];
  await api('POST', `/payments/${pay.id}/verify`, {});
  const body = { bookingId: id, pin, selectionLimit: 100, extraPrice: 5000, downloads: true };
  return (await j(await api('POST', '/galleries', body))).id as string;
}

async function addPhoto(id: string) {
  const [slot] = (await j(await api('POST', `/galleries/${id}/slots`, { paths: ['a.jpg'] }))).items;
  for (const kind of ['preview', 'thumb?width=100&height=80']) {
    const bytes = webpBytes(64);
    await call(`/api/admin/galleries/${id}/photos/${slot.id}/${kind}`, {
      method: 'PUT',
      cookie,
      body: bytes,
      headers: { 'Content-Length': String(bytes.length) },
    });
  }
}

const unlock = (id: string, pin: string, from = ip()) =>
  call(`/api/galleries/${id}/unlock`, { method: 'POST', json: { pin }, ip: from });
const open = (id: string, pass: string) => call(`/api/galleries/${id}`, { cookie: pass });
const passOf = (res: Response) => (res.headers.get('Set-Cookie') ?? '').split(';')[0]!;

describe('opening a gallery with its PIN', () => {
  it('gives a cookie for that gallery only', async () => {
    const id = await gallery();
    const other = await gallery();
    const res = await unlock(id, '482913');
    expect(res.status).toBe(200);
    const set = res.headers.get('Set-Cookie')!;
    expect(set).toContain(`Path=/api/galleries/${id}`);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Lax');
    expect(set).not.toContain('482913');

    const seen = await open(id, passOf(res));
    expect(seen.status).toBe(200);
    expect(seen.headers.get('Cache-Control')).toBe('no-store');
    expect(await j(seen)).toMatchObject({ status: 'open', selectionLimit: 100, extraPrice: 5000 });
    expect(JSON.stringify(await j(await open(id, passOf(res))))).not.toContain('482913');

    expect((await open(other, passOf(res))).status).toBe(401); // the same PIN, another gallery
    expect((await open(id, '')).status).toBe(401);
    expect((await open(id, 'gallery=999999999999999.forged')).status).toBe(401);
    expect((await open('no-such-gallery', passOf(res))).status).toBe(404);
  });

  it('ends the pass when the owner changes the PIN, and hides a deleted gallery', async () => {
    const id = await gallery();
    const pass = passOf(await unlock(id, '482913'));
    const settings = { pin: '111222', selectionLimit: 100, extraPrice: 0, downloads: true };
    await api('PUT', `/galleries/${id}`, settings);
    expect((await open(id, pass)).status).toBe(401);
    const again = passOf(await unlock(id, '111222'));
    expect((await open(id, again)).status).toBe(200);
    await env.DB.prepare("UPDATE galleries SET status = 'deleted' WHERE id = ?").bind(id).run();
    expect((await open(id, again)).status).toBe(404);
    expect((await unlock(id, '111222')).status).toBe(404);
  });

  it('allows 5 tries a minute from an address', async () => {
    const id = await gallery();
    const from = ip();
    for (let i = 0; i < 5; i++) expect((await unlock(id, '000000', from)).status).toBe(401);
    const sixth = await unlock(id, '482913', from);
    expect(sixth.status).toBe(429);
    expect((await j(sixth)).error.code).toBe('GALLERIES_RATE_LIMITED');
  });

  it('locks an address after 10 wrong PINs, even for the right one', async () => {
    const id = await gallery();
    const from = ip();
    // 9 earlier failures from this address, without waiting out the per-minute limit
    await unlock(id, '000000', from);
    await env.DB.prepare("UPDATE rate_windows SET count = 9 WHERE key LIKE 'pin:' || ?1 || ':%'")
      .bind(id)
      .run();
    expect((await unlock(id, '000000', from)).status).toBe(401);
    const right = await unlock(id, '482913', from);
    expect(right.status).toBe(429);
    expect((await j(right)).error.code).toBe('GALLERIES_LOCKED');
    expect(right.headers.get('Retry-After')).toBeTruthy();
    expect((await unlock(id, '482913')).status).toBe(200); // someone else is not locked
    const kept = await env.DB.prepare('SELECT key FROM rate_windows').all<{ key: string }>();
    expect(kept.results.map((r) => r.key).join()).not.toContain(from); // no addresses stored
  });

  it('locks the gallery after 50 wrong PINs from anywhere', async () => {
    const id = await gallery();
    await unlock(id, '000000');
    await env.DB.prepare("UPDATE rate_windows SET count = 49 WHERE key = 'pins:' || ?1").bind(id).run();
    expect((await unlock(id, '000000')).status).toBe(401);
    expect((await unlock(id, '482913')).status).toBe(429);
  });

  it('a locked gallery keeps those already in, tells the owner, and can be unlocked', async () => {
    const id = await gallery();
    const pass = passOf(await unlock(id, '482913'));
    await unlock(id, '000000');
    await env.DB.prepare("UPDATE rate_windows SET count = 49 WHERE key = 'pins:' || ?1").bind(id).run();
    await unlock(id, '000000'); // the 50th

    expect((await unlock(id, '482913')).status).toBe(429); // no one new
    expect((await open(id, pass)).status).toBe(200); // the customer who is in carries on
    const saved = await call(`/api/galleries/${id}/selections`, {
      method: 'PUT',
      cookie: pass,
      json: { add: [], remove: [] },
      ip: ip(),
    });
    expect(saved.status).toBe(200);

    expect((await j(await api('GET', `/galleries/${id}`))).lockedUntil).toBeGreaterThan(Date.now());
    const locked = await j(await api('GET', '/galleries?locked=1'));
    expect(locked.items.map((g: { id: string }) => g.id)).toContain(id);

    expect((await j(await api('POST', `/galleries/${id}/unlock`))).lockedUntil).toBeNull();
    expect((await unlock(id, '482913')).status).toBe(200);
    expect(
      (await j(await api('GET', '/galleries?locked=1'))).items.map((g: { id: string }) => g.id),
    ).not.toContain(id);
  });

  it('a new PIN lifts the lock and signs out whoever was in', async () => {
    const id = await gallery();
    const pass = passOf(await unlock(id, '482913'));
    await unlock(id, '000000');
    await env.DB.prepare("UPDATE rate_windows SET locked_until = ?2 WHERE key = 'pins:' || ?1")
      .bind(id, Date.now() + 3_600_000)
      .run();
    const settings = { pin: '999000', selectionLimit: 100, extraPrice: 0, downloads: true };
    expect((await j(await api('PUT', `/galleries/${id}`, settings))).lockedUntil).toBeNull();
    expect((await open(id, pass)).status).toBe(401);
    expect((await unlock(id, '999000')).status).toBe(200);
  });

  it('refuses a request from another site', async () => {
    const id = await gallery();
    const res = await call(`/api/galleries/${id}/unlock`, {
      method: 'POST',
      json: { pin: '482913' },
      origin: 'https://elsewhere.example',
    });
    expect(res.status).toBe(403);
  });

  it('a pass runs out after 30 days', async () => {
    const secret = 'a-secret-of-sixteen-or-more';
    const pass = await makePass(secret, 'g1', 1, 0);
    expect(await passIsGood(secret, pass, 'g1', 1, 29 * 86_400_000)).toBe(true);
    expect(await passIsGood(secret, pass, 'g1', 1, 30 * 86_400_000)).toBe(false);
    expect(await passIsGood(secret, pass, 'g2', 1, 0)).toBe(false);
    expect(await passIsGood(secret, pass, 'g1', 2, 0)).toBe(false);
  });
});

describe('telling the customer', () => {
  it('emails the link and PIN once there are photos', async () => {
    const id = await gallery('135790');
    const empty = await api('POST', `/galleries/${id}/share`);
    expect(empty.status).toBe(409);
    expect((await j(empty)).error.code).toBe('GALLERIES_EMPTY');
    await addPhoto(id);
    const mails = outbox.length;
    const sent = await j(await api('POST', `/galleries/${id}/share`));
    const mail = outbox.slice(mails)[0]!;
    expect(mail.to).toBe(sent.sentTo);
    expect(mail.subject).toMatch(/^Your photos are ready to choose/);
    expect(mail.text).toContain(`/gallery/?g=${id}`);
    expect(mail.text).toContain('PIN: 135790');
    expect(mail.text).toContain('includes 100 photos');
    expect(mail.text).toContain('₹50');
  });

  it('says so when the booking has no email address', async () => {
    const id = await gallery();
    await addPhoto(id);
    await env.DB.prepare(
      "UPDATE bookings SET customer_email = '' WHERE id = (SELECT booking_id FROM galleries WHERE id = ?)",
    )
      .bind(id)
      .run();
    const res = await api('POST', `/galleries/${id}/share`);
    expect((await j(res)).error.code).toBe('GALLERIES_NO_EMAIL');
  });
});

describe("the customer's picks", () => {
  const picks = (id: string, pass: string, add: string[], remove: string[] = []) =>
    call(`/api/galleries/${id}/selections`, { method: 'PUT', cookie: pass, json: { add, remove }, ip: ip() });

  it('lists the photos and keeps what is picked', async () => {
    const id = await gallery();
    await addPhoto(id);
    const pass = passOf(await unlock(id, '482913'));
    const seen = await j(await open(id, pass));
    expect(seen.mediaBase).toBe('/media/g');
    expect(seen.photos).toEqual([
      { id: expect.any(String), key: expect.any(String), name: 'a.jpg', w: 100, h: 80, on: 0 },
    ]);
    const photo = seen.photos[0].id;
    expect(await j(await picks(id, pass, [photo, photo, 'not-a-photo']))).toEqual({ selected: 1 });
    expect((await j(await open(id, pass))).photos[0].on).toBe(1);
    expect((await j(await api('GET', `/galleries/${id}`))).selected).toBe(1);
    expect(await j(await picks(id, pass, [], [photo]))).toEqual({ selected: 0 });
  });

  it("cannot pick another gallery's photo, or change a sent selection", async () => {
    const mine = await gallery();
    const theirs = await gallery();
    await addPhoto(mine);
    await addPhoto(theirs);
    const pass = passOf(await unlock(mine, '482913'));
    const theirPass = passOf(await unlock(theirs, '482913'));
    const photo = (await j(await open(theirs, theirPass))).photos[0].id;
    expect(await j(await picks(mine, pass, [photo]))).toEqual({ selected: 0 });
    // and nothing was added to the other gallery through this one
    expect((await j(await open(theirs, theirPass))).photos[0].on).toBe(0);
    expect((await picks(theirs, pass, [photo])).status).toBe(401);

    await env.DB.prepare("UPDATE galleries SET status = 'submitted' WHERE id = ?").bind(theirs).run();
    const late = await picks(theirs, theirPass, [photo]);
    expect(late.status).toBe(409);
    expect((await j(late)).error.code).toBe('GALLERIES_SUBMITTED');
  });
});

describe('cases that must never slip through', () => {
  const save = (id: string, pass: string, add: string[], from = ip(), remove: string[] = []) =>
    call(`/api/galleries/${id}/selections`, { method: 'PUT', cookie: pass, json: { add, remove }, ip: from });

  it('refuses a pass whose end date or signature was altered', async () => {
    const id = await gallery();
    const pass = passOf(await unlock(id, '482913'));
    const [until, mac] = pass.replace('gallery=', '').split(/\.(.*)/s) as [string, string];
    for (const forged of [
      `${Number(until) + 86_400_000}.${mac}`, // lengthened
      `${until}.${mac.slice(0, -2)}`, // cut short
      `${until}.${mac}x`,
      `${until}.`,
      mac,
    ])
      expect((await open(id, `gallery=${forged}`)).status, forged).toBe(401);
    expect((await open(id, pass)).status).toBe(200);
  });

  it('never shows or lets anyone pick a half-uploaded photo', async () => {
    const id = await gallery();
    const [slot] = (await j(await api('POST', `/galleries/${id}/slots`, { paths: ['half.jpg'] }))).items;
    const pass = passOf(await unlock(id, '482913'));
    expect((await j(await open(id, pass))).photos).toEqual([]);
    expect(await j(await save(id, pass, [slot.id]))).toEqual({ selected: 0 });
  });

  it('the database itself refuses a save once the selection is sent', async () => {
    const id = await gallery();
    await addPhoto(id);
    const pass = passOf(await unlock(id, '482913'));
    const photo = (await j(await open(id, pass))).photos[0].id as string;
    const repo = createGalleriesRepository(env.DB);
    expect(await repo.select(id, [photo], [])).toBe(1);
    // the submit lands between the status check and the write
    await env.DB.prepare("UPDATE galleries SET status = 'submitted' WHERE id = ?").bind(id).run();
    expect(await repo.select(id, [], [photo])).toBe(1);
    await env.DB.prepare('DELETE FROM selections WHERE gallery_id = ?').bind(id).run();
    expect(await repo.select(id, [photo], [])).toBe(0);
  });

  it('allows 30 saves a minute and takes at most 500 photos in one', async () => {
    const id = await gallery();
    const pass = passOf(await unlock(id, '482913'));
    const many = Array.from({ length: 501 }, (_, i) => `p${i}`);
    expect((await save(id, pass, many)).status).toBe(400);
    expect((await save(id, pass, [], ip(), many)).status).toBe(400);
    const from = '76.9.9.9';
    for (let i = 0; i < 30; i++) expect((await save(id, pass, [], from)).status).toBe(200);
    const over = await save(id, pass, [], from);
    expect(over.status).toBe(429);
    expect(Number(over.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('tells the owner when the email could not be sent', async () => {
    const id = await gallery();
    await addPhoto(id);
    const res = await call(`/api/admin/galleries/${id}/share`, {
      method: 'POST',
      cookie,
      env: { ENV: 'production', EMAIL_MODE: 'off' },
    });
    expect(res.status).toBe(502);
    expect((await j(res)).error.code).toBe('GALLERIES_EMAIL_FAILED');
  });

  it('holds at most 5,000 photos', async () => {
    const id = await gallery();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4999)
       INSERT INTO gallery_photos (id, gallery_id, path, path_key, object_key)
       SELECT ?1 || i, ?1, i || '.jpg', i || '.jpg', ?1 || 'o' || i FROM n`,
    )
      .bind(id)
      .run();
    const slots = (paths: string[]) => api('POST', `/galleries/${id}/slots`, { paths });
    expect((await slots(['last.jpg', '1.jpg'])).status).toBe(200); // one new and one already there
    const full = await slots(['one-too-many.jpg']);
    expect(full.status).toBe(409);
    expect((await j(full)).error.code).toBe('GALLERIES_FULL');
  });

  it('takes no admin change from another site, even with the owner’s cookie', async () => {
    const id = await gallery();
    for (const path of [`/${id}/slots`, `/${id}/unlock`, `/${id}/share`]) {
      const res = await call(`/api/admin/galleries${path}`, {
        method: 'POST',
        cookie,
        json: { paths: ['a.jpg'] },
        origin: 'https://elsewhere.example',
      });
      expect(res.status, path).toBe(403);
    }
  });
});
