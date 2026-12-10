import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminApi, day, j, setupSettings, shop, submitted } from '../../../test/bookingKit';
import { call, login } from '../../../test/helpers';
import { seal, unseal } from '../../lib/secretbox';

let api: ReturnType<typeof adminApi>;
let packageId: string;
let offset = 40;
beforeAll(async () => {
  const { cookie } = await login('76.1.0.1');
  api = adminApi(cookie);
  await setupSettings(cookie);
  packageId = (await shop(cookie, 6)).pkg;
});

/** A booking whose advance has been checked. */
async function confirmed() {
  const made = await submitted(packageId, day(offset++));
  const list = await j(await api('GET', `/bookings?q=${made.code}`));
  const id = list.items[0].id as string;
  const detail = await j(await api('GET', `/bookings/${id}`));
  const pay = detail.payments[0];
  const res = await api('POST', `/payments/${pay.id}/verify`, {});
  expect(res.status).toBe(200);
  return id;
}

const body = { pin: '482913', selectionLimit: 100, extraPrice: 5000, downloads: true };

describe('creating a gallery', () => {
  it('stores the PIN encrypted and shows it to the owner again', async () => {
    const bookingId = await confirmed();
    const res = await api('POST', '/galleries', { bookingId, ...body });
    expect(res.status).toBe(201);
    const made = await j(res);
    expect(made).toMatchObject({ ...body, status: 'open', photos: 0, selected: 0 });
    expect(made.link).toContain(`/gallery/?g=${made.id}`);
    const row = await env.DB.prepare('SELECT pin_enc FROM galleries WHERE id = ?')
      .bind(made.id)
      .first<{ pin_enc: string }>();
    expect(row!.pin_enc).not.toContain(body.pin);
    expect((await j(await api('GET', `/galleries/${made.id}`))).pin).toBe(body.pin);
    // the list never carries PINs
    const list = await j(await api('GET', `/galleries?bookingId=${bookingId}`));
    expect(list.items).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(body.pin);
    expect(list.items[0].pin).toBeUndefined();
  });

  it('allows one gallery per booking', async () => {
    const bookingId = await confirmed();
    const both = await Promise.all([
      api('POST', '/galleries', { bookingId, ...body }),
      api('POST', '/galleries', { bookingId, ...body }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('refuses a booking that is not confirmed, a bad PIN and a limit of nothing', async () => {
    const waiting = await submitted(packageId, day(offset++));
    const id = (await j(await api('GET', `/bookings?q=${waiting.code}`))).items[0].id;
    const early = await api('POST', '/galleries', { bookingId: id, ...body });
    expect(early.status).toBe(409);
    expect((await j(early)).error.code).toBe('GALLERIES_BOOKING_NOT_READY');
    expect((await api('POST', '/galleries', { bookingId: 'nope', ...body })).status).toBe(404);
    expect((await api('POST', '/galleries', { bookingId: id, ...body, pin: '12345' })).status).toBe(400);
    expect((await api('POST', '/galleries', { bookingId: id, ...body, selectionLimit: 0 })).status).toBe(400);
    expect((await api('POST', '/galleries', { bookingId: id, ...body, extraPrice: 1.5 })).status).toBe(400);
  });

  it('keeps no extra price when the number is unlimited', async () => {
    const made = await j(
      await api('POST', '/galleries', { bookingId: await confirmed(), ...body, selectionLimit: null }),
    );
    expect(made).toMatchObject({ selectionLimit: null, extraPrice: 0 });
  });

  it('changes settings; only a new PIN ends old sessions', async () => {
    const made = await j(await api('POST', '/galleries', { bookingId: await confirmed(), ...body }));
    const version = async () =>
      (await env.DB.prepare('SELECT pin_version AS v FROM galleries WHERE id = ?')
        .bind(made.id)
        .first<{ v: number }>())!.v;
    await api('PUT', `/galleries/${made.id}`, { ...body, downloads: false, selectionLimit: 120 });
    expect(await version()).toBe(1);
    const changed = await j(await api('PUT', `/galleries/${made.id}`, { ...body, pin: '000111' }));
    expect(changed.pin).toBe('000111');
    expect(await version()).toBe(2);
  });

  it('is only for the signed-in owner', async () => {
    expect((await call('/api/admin/galleries')).status).toBe(401);
  });
});

describe('the PIN box', () => {
  it('opens only with the same secret, and differs each time', async () => {
    const a = await seal('one-secret-of-16-chars', '123456');
    expect(await seal('one-secret-of-16-chars', '123456')).not.toBe(a);
    expect(await unseal('one-secret-of-16-chars', a)).toBe('123456');
    expect(await unseal('another-secret-16-chars', a)).toBeNull();
    expect(await unseal('one-secret-of-16-chars', 'rubbish')).toBeNull();
  });
});
