import { formatINR } from '@studio/booking-core';
import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login, webpBytes } from '../../../test/helpers';
import { outbox } from '../../lib/email';

let cookie: string;
let api: ReturnType<typeof adminApi>;
let packageId: string;
let offset = 220;
let ips = 0;
const ip = () => `76.4.${Math.floor(++ips / 250)}.${ips % 250}`;

beforeAll(async () => {
  cookie = (await login('76.4.200.1')).cookie;
  api = adminApi(cookie);
  await setupSettings(cookie);
  packageId = (await shop(cookie, 8)).pkg;
});

/** A confirmed booking, its gallery of `photos` photos (2 included, ₹50 each extra), and a signed-in customer. */
async function ready(photos = 5) {
  const made = await submitted(packageId, day(offset++));
  const bookingId = (await j(await api('GET', `/bookings?q=${made.code}`))).items[0].id as string;
  const pay = (await j(await api('GET', `/bookings/${bookingId}`))).payments[0];
  await api('POST', `/payments/${pay.id}/verify`, {});
  const body = { bookingId, pin: '482913', selectionLimit: 2, extraPrice: 5000, downloads: true };
  const id = (await j(await api('POST', '/galleries', body))).id as string;
  const paths = Array.from({ length: photos }, (_, i) => `${i}.jpg`);
  const slots = (await j(await api('POST', `/galleries/${id}/slots`, { paths }))).items;
  for (const slot of slots)
    for (const kind of ['preview', 'thumb?width=100&height=80']) {
      const bytes = webpBytes(64);
      await call(`/api/admin/galleries/${id}/photos/${slot.id}/${kind}`, {
        method: 'PUT',
        cookie,
        body: bytes,
        headers: { 'Content-Length': String(bytes.length) },
      });
    }
  const unlocked = await call(`/api/galleries/${id}/unlock`, {
    method: 'POST',
    json: { pin: '482913' },
    ip: ip(),
  });
  const pass = (unlocked.headers.get('Set-Cookie') ?? '').split(';')[0]!;
  const ids = slots.map((s: { id: string }) => s.id) as string[];
  const pick = (add: string[], remove: string[] = []) =>
    call(`/api/galleries/${id}/selections`, { method: 'PUT', cookie: pass, json: { add, remove }, ip: ip() });
  const send = (picked: string[], cost: number, withPass = pass) =>
    call(`/api/galleries/${id}/submit`, {
      method: 'POST',
      cookie: withPass,
      json: { ids: picked, cost },
      ip: ip(),
    });
  const booking = () =>
    env.DB.prepare(
      'SELECT COALESCE(final_total, estimate_total) AS total, advance_due AS advance FROM bookings WHERE id = ?',
    )
      .bind(bookingId)
      .first<{ total: number; advance: number }>();
  const logged = async () =>
    (
      await env.DB.prepare("SELECT reason FROM booking_changes WHERE booking_id = ? AND reason LIKE 'Photo%'")
        .bind(bookingId)
        .all()
    ).results.length;
  const view = async () => j(await call(`/api/galleries/${id}`, { cookie: pass }));
  return { id, bookingId, ids, pick, send, booking, logged, view };
}

describe('sending the selection', () => {
  it('locks the gallery, adds the extra photos to the booking once, and tells the owner', async () => {
    const g = await ready();
    const before = (await g.booking())!.total;
    const four = g.ids.slice(0, 4);
    await g.pick(four);
    const mails = outbox.length;
    expect((await g.send(four, 10_000)).status).toBe(200);
    expect((await g.booking())!.total).toBe(before + 10_000);
    expect(await g.logged()).toBe(1);
    expect(await g.view()).toMatchObject({ status: 'submitted', charged: 10_000 });
    const mail = outbox.slice(mails).find((m) => m.subject.startsWith('Selection received: 4 photos'))!;
    expect(mail.text).toContain('Extra photos: 2 (₹100');
    expect(mail.text).toContain(`/galleries/${g.id}`);

    const again = await g.send(four, 10_000);
    expect((await j(again)).error.code).toBe('GALLERIES_SUBMITTED');
    expect((await g.pick([g.ids[4]!])).status).toBe(409);
    expect((await g.booking())!.total).toBe(before + 10_000);
  });

  it('charges once when two sends arrive together', async () => {
    const g = await ready();
    const before = (await g.booking())!.total;
    const three = g.ids.slice(0, 3);
    await g.pick(three);
    const both = await Promise.all([g.send(three, 5000), g.send(three, 5000)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await g.booking())!.total).toBe(before + 5000);
    expect(await g.logged()).toBe(1);
  });

  it('after reopening, moves the total by the difference only, up or down', async () => {
    const g = await ready();
    const before = (await g.booking())!.total;
    const reopen = () => api('POST', `/galleries/${g.id}/reopen`);
    expect((await reopen()).status).toBe(409); // nothing sent yet
    await g.pick(g.ids.slice(0, 3));
    await g.send(g.ids.slice(0, 3), 5000);
    expect((await reopen()).status).toBe(200);
    await g.pick([g.ids[3]!, g.ids[4]!]);
    expect((await g.send(g.ids, 15_000)).status).toBe(200);
    expect((await g.booking())!.total).toBe(before + 15_000);
    await reopen();
    await g.pick([], g.ids.slice(2));
    expect((await g.send(g.ids.slice(0, 2), 0)).status).toBe(200);
    expect((await g.booking())!.total).toBe(before);
    expect((await g.view()).charged).toBe(0);
    expect(await g.logged()).toBe(3);
  });

  it('charges nothing when what was confirmed is no longer true', async () => {
    const g = await ready();
    const before = (await g.booking())!.total;
    const three = g.ids.slice(0, 3);
    await g.pick(three);
    // the price shown was an old one
    expect((await j(await g.send(three, 4000))).error.code).toBe('GALLERIES_CHANGED');
    // another device swapped one pick for another: the same number, different photos
    await g.pick([g.ids[3]!], [g.ids[0]!]);
    expect((await j(await g.send(three, 5000))).error.code).toBe('GALLERIES_CHANGED');
    // or added one
    expect((await j(await g.send(g.ids.slice(1, 3), 0))).error.code).toBe('GALLERIES_CHANGED');
    expect((await g.booking())!.total).toBe(before);
    expect(await g.logged()).toBe(0);
    expect((await g.view()).status).toBe('open');
  });

  it('needs the pass, and at least one photo', async () => {
    const g = await ready();
    await g.pick([g.ids[0]!]);
    expect((await g.send([g.ids[0]!], 0, '')).status).toBe(401);
    expect((await g.send([], 0)).status).toBe(400);
  });

  it('sends but does not bill a cancelled booking', async () => {
    const g = await ready();
    const before = (await g.booking())!.total;
    await env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(g.bookingId).run();
    await g.pick(g.ids.slice(0, 4));
    expect((await g.send(g.ids.slice(0, 4), 10_000)).status).toBe(200);
    expect((await g.booking())!.total).toBe(before);
    expect((await g.view()).charged).toBe(0);
  });
});

describe('telling the customer, and the studio allowing more', () => {
  const settings = (g: { id: string }, selectionLimit: number, extraPrice = 5000) =>
    api('PUT', `/galleries/${g.id}`, { pin: '482913', selectionLimit, extraPrice, downloads: true });
  const toCustomer = (since: number) =>
    outbox.slice(since).filter((m) => /We received your selection|charge has changed/.test(m.subject));

  it('emails the numbers on every send, updated after a reopen', async () => {
    const g = await ready();
    const before = (await g.booking())!.total;
    await g.pick(g.ids.slice(0, 4));
    let since = outbox.length;
    await g.send(g.ids.slice(0, 4), 10_000);
    const [first] = toCustomer(since);
    expect(first!.text).toContain('We received your selection of 4 photos.');
    expect(first!.text).toContain('Included at no extra cost: 2');
    expect(first!.text).toContain('Extra: 2 × ₹50 = ₹100');
    expect(first!.text).toContain(
      `Booking total: ${formatINR(before + 10_000)} (it was ${formatINR(before)})`,
    );
    expect(first!.text).toMatch(/Balance due: ₹[\d,]+/);
    expect(first!.text).toContain('/booking/?c=');

    await api('POST', `/galleries/${g.id}/reopen`);
    await g.pick([], g.ids.slice(2, 4));
    since = outbox.length;
    await g.send(g.ids.slice(0, 2), 0);
    const [second] = toCustomer(since);
    expect(second!.text).toContain('selection of 2 photos');
    expect(second!.text).toContain('Extra photos: none');
    expect(second!.text).toContain(
      `Booking total: ${formatINR(before)} (it was ${formatINR(before + 10_000)})`,
    );
  });

  it('says only that it arrived when there is nothing to pay', async () => {
    const g = await ready();
    await g.pick(g.ids.slice(0, 2));
    const since = outbox.length;
    await g.send(g.ids.slice(0, 2), 0);
    const [mail] = toCustomer(since);
    expect(mail!.text).toContain('selection of 2 photos');
    expect(mail!.text).not.toContain('Booking total');
  });

  it('takes the charge off when the studio allows more, and never adds one by itself', async () => {
    const g = await ready();
    const before = (await g.booking())!.total;
    await g.pick(g.ids.slice(0, 4));
    await g.send(g.ids.slice(0, 4), 10_000);

    // a lower number or a higher price after sending changes nothing
    await settings(g, 1, 9000);
    expect((await g.booking())!.total).toBe(before + 10_000);

    const since = outbox.length;
    await settings(g, 4); // "their package says 2, we agreed 4"
    expect((await g.booking())!.total).toBe(before);
    expect((await g.view()).charged).toBe(0);
    expect(await g.logged()).toBe(2);
    expect(toCustomer(since)[0]!.subject).toContain('charge has changed');
    expect(outbox.slice(since).some((m) => m.subject.startsWith('Selection received'))).toBe(false);

    // the bill shows no extra photos any more
    const detail = await j(await api('GET', `/bookings/${g.bookingId}`));
    expect(detail.extraPhotos).toBe(0);
  });

  it('starts a gallery with the number the package includes, and keeps extra photos on their own bill line', async () => {
    const g = await ready();
    await env.DB.prepare(
      'UPDATE packages SET photos_included = 120 WHERE id = (SELECT package_id FROM bookings WHERE id = ?)',
    )
      .bind(g.bookingId)
      .run();
    const list = await j(await api('GET', `/galleries?bookingId=${g.bookingId}`));
    expect(list.photosIncluded).toBe(120);
    await g.pick(g.ids.slice(0, 3));
    await g.send(g.ids.slice(0, 3), 5000);
    expect((await j(await api('GET', `/bookings/${g.bookingId}`))).extraPhotos).toBe(5000);
    await env.DB.prepare('UPDATE packages SET photos_included = NULL').run();
  });
});

describe("the owner's view of the selection", () => {
  it('lists the picks and keeps print sizes for the picked ones only', async () => {
    const g = await ready();
    await g.pick(g.ids.slice(0, 2));
    const prints = (ids: string[], printSize: string, quantity: number) =>
      api('PUT', `/galleries/${g.id}/prints`, { ids, printSize, quantity });
    expect((await prints([g.ids[1]!, g.ids[4]!], '4x6', 2)).status).toBe(200);
    const seen = await j(await api('GET', `/galleries/${g.id}/selection`));
    expect(seen.mediaBase).toBe('/media/g');
    expect(seen.items.map((i: Record<string, unknown>) => [i.path, i.printSize, i.quantity])).toEqual([
      ['0.jpg', '', 1],
      ['1.jpg', '4x6', 2],
    ]);
    expect((await prints([g.ids[0]!], '..\\x', 1)).status).toBe(400);
    expect((await prints([g.ids[0]!], '4x6', 100)).status).toBe(400);
    expect((await call(`/api/admin/galleries/${g.id}/selection`)).status).toBe(401);
  });
});
