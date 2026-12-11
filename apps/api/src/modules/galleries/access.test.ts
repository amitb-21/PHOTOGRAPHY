import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login, webpBytes } from '../../../test/helpers';
import { outbox } from '../../lib/email';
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
