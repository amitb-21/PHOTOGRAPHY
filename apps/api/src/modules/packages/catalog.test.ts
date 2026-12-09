import { env } from 'cloudflare:test';
import { addDays, todayIST } from '@studio/booking-core';
import { nanoid } from 'nanoid';
import { beforeAll, describe, expect, it } from 'vitest';
import { call, login } from '../../../test/helpers';

const j = async <T = any>(r: Response) => (await r.json()) as T;
let cookie = '';
beforeAll(async () => {
  cookie = (await login('12.1.1.1')).cookie;
});
const api = (method: string, path: string, json?: unknown) =>
  call('/api/admin' + path, { method, json, cookie });
const version = async () =>
  (await env.DB.prepare('SELECT price_version AS v FROM settings WHERE id = 1').first<{ v: number }>())!.v;
const rnd = () => Math.random().toString(36).slice(2, 7);
/** A date inside the booking window (7 to 18 months): 30 days from today. */
const soon = (n = 30) => addDays(todayIST(), n);

async function setup(teams = 2) {
  const cat = await j(await api('POST', '/categories', { name: 'Weddings ' + rnd() }));
  const tier = await j(await api('POST', '/tiers', { name: 'Premium ' + rnd() }));
  const team: string[] = [];
  for (let i = 0; i < teams; i++) {
    team.push((await j(await api('POST', '/teams', { tierId: tier.id, name: `Team ${i + 1}` }))).id);
  }
  const pkg = await j(
    await api('POST', '/packages', {
      categoryId: cat.id,
      tierId: tier.id,
      name: 'Gold',
      basePrice: 100_000_00,
      extraDayPrice: 60_000_00,
      extraHourPrice: 5_000_00,
      includedHours: 6,
      inclusions: ['Two photographers', 'Edited gallery'],
    }),
  );
  return { cat, tier, team, pkg };
}

/** A booking that holds or confirms one team day (Phase 3 writes these; Phase 2 only reads them). */
async function bookDay(
  packageId: string,
  tierId: string,
  date: string,
  state = 'confirmed',
  holdExpires?: string,
) {
  const customer = nanoid();
  const booking = nanoid();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO customers (id, name, phone, email) VALUES (?,?,?,?)').bind(
      customer,
      'A',
      '9999999999',
      'a@x.in',
    ),
    env.DB.prepare(
      `INSERT INTO bookings (id, code, customer_id, package_id, package_price, price_version, status, estimate_total, advance_due, hold_expires_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).bind(booking, 'C' + nanoid(8), customer, packageId, 100, 1, 'confirmed', 100, 25, holdExpires ?? null),
    env.DB.prepare(
      'INSERT INTO booking_days (id, booking_id, date, hours, tier_id, state) VALUES (?,?,?,?,?,?)',
    ).bind(nanoid(), booking, date, 6, tierId, state),
  ]);
}
const free = async (pkg: string, date: string) => {
  const r = await call(`/api/availability?package=${pkg}&from=${date}&to=${date}`);
  expect(r.status).toBe(200);
  return (await j(r)).dates[0].free as number;
};

describe('access', () => {
  it('every catalog admin route needs a session', async () => {
    for (const [m, p] of [
      ['GET', '/tiers'],
      ['POST', '/teams'],
      ['PUT', '/packages/x'],
      ['DELETE', '/addons/x'],
      ['GET', '/date-blocks'],
      ['PUT', '/pricing-settings'],
    ]) {
      expect(
        (await call('/api/admin' + p!, { method: m!, json: m === 'GET' ? undefined : {} })).status,
        `${m} ${p}`,
      ).toBe(401);
    }
  });
});

describe('price version', () => {
  it('goes up on every price-affecting change and on nothing else', async () => {
    const { cat, tier, team, pkg } = await setup(1);
    const v0 = await version();
    expect(v0).toBeGreaterThan(1); // creating the package already bumped it

    const body = {
      categoryId: cat.id,
      tierId: tier.id,
      name: 'Gold',
      basePrice: 110_000_00,
      includedHours: 6,
    };
    expect((await api('PUT', `/packages/${pkg.id}`, body)).status).toBe(200);
    expect(await version()).toBe(v0 + 1);

    const addon = await j(
      await api('POST', '/addons', { name: 'Drone', pricingType: 'flat', unitPrice: 8_000_00 }),
    );
    expect(await version()).toBe(v0 + 2);
    await api('PUT', `/addons/${addon.id}`, { name: 'Drone', pricingType: 'flat', unitPrice: 9_000_00 });
    expect(await version()).toBe(v0 + 3);
    await api('DELETE', `/addons/${addon.id}`);
    expect(await version()).toBe(v0 + 4);

    const put = async (extra: object) =>
      api('PUT', '/pricing-settings', { ...(await j(await api('GET', '/pricing-settings'))), ...extra });
    await put({ advanceValue: 30 });
    expect(await version()).toBe(v0 + 5);
    await put({ travelZones: [{ name: 'Within city', price: 0 }] });
    expect(await version()).toBe(v0 + 6);
    await put({ minLeadDays: 10 }); // the booking window only
    expect(await version()).toBe(v0 + 6);
    await put({ minLeadDays: 7 });
    expect(await version()).toBe(v0 + 6);

    // not price-affecting
    await api('POST', '/tiers', { name: 'Standard' });
    await api('PUT', `/teams/${team[0]}`, { tierId: tier.id, name: 'Renamed', active: true });
    await api('POST', '/date-blocks', { tierId: tier.id, date: soon(40), maxBookings: null });
    expect(await version()).toBe(v0 + 6);

    await api('DELETE', `/packages/${pkg.id}`);
    expect(await version()).toBe(v0 + 7);
  });
});

describe('teams and tiers', () => {
  it('teams are turned off, never deleted', async () => {
    const { team } = await setup(1);
    expect((await api('DELETE', `/teams/${team[0]}`)).status).toBe(404);
  });

  it('warns and lists the dates when turning a team off would leave bookings without a team', async () => {
    const { tier, team, pkg } = await setup(2);
    const d1 = soon(20);
    const d2 = soon(21);
    await bookDay(pkg.id, tier.id, d1);
    await bookDay(pkg.id, tier.id, d1);
    await bookDay(pkg.id, tier.id, d2);
    const body = { tierId: tier.id, name: 'Team 1', active: false };

    const warn = await api('PUT', `/teams/${team[0]}`, body);
    expect(warn.status).toBe(409);
    const w = await j(warn);
    expect(w.error.code).toBe('PACKAGES_CAPACITY_BELOW_BOOKED');
    expect(w.dates).toEqual([d1]); // d2 has one booking, one team is enough
    expect((await j(await api('GET', '/teams'))).teams.find((t: any) => t.id === team[0]).active).toBe(true);

    expect((await api('PUT', `/teams/${team[0]}`, { ...body, confirm: true })).status).toBe(200);
    expect((await j(await api('GET', '/teams'))).teams.find((t: any) => t.id === team[0]).active).toBe(false);
    expect(await free(pkg.id, d2)).toBe(0);
  });

  it('turns a team off without a warning when nothing is booked', async () => {
    const { tier, team } = await setup(2);
    expect(
      (await api('PUT', `/teams/${team[1]}`, { tierId: tier.id, name: 'Team 2', active: false })).status,
    ).toBe(200);
  });

  it('keeps a tier that has teams or packages', async () => {
    const { tier } = await setup(1);
    const r = await api('DELETE', `/tiers/${tier.id}`);
    expect(r.status).toBe(409);
    expect((await j(r)).error.code).toBe('PACKAGES_TIER_IN_USE');
    const empty = await j(await api('POST', '/tiers', { name: 'Spare' }));
    expect((await api('DELETE', `/tiers/${empty.id}`)).status).toBe(200);
  });

  it('keeps a package that bookings use', async () => {
    const { tier, pkg } = await setup(1);
    await bookDay(pkg.id, tier.id, soon(25));
    const r = await api('DELETE', `/packages/${pkg.id}`);
    expect(r.status).toBe(409);
    expect((await j(r)).error.code).toBe('PACKAGES_PACKAGE_IN_USE');
  });
});

describe('availability', () => {
  it('is teams minus confirmed and live-held days, and ignores an expired hold', async () => {
    const { tier, pkg } = await setup(2);
    const d = soon(30);
    expect(await free(pkg.id, d)).toBe(2);
    await bookDay(pkg.id, tier.id, d, 'confirmed');
    expect(await free(pkg.id, d)).toBe(1);
    await bookDay(pkg.id, tier.id, d, 'held', new Date(Date.now() + 3_600_000).toISOString());
    expect(await free(pkg.id, d)).toBe(0);

    const e = soon(31);
    await bookDay(pkg.id, tier.id, e, 'held', new Date(Date.now() - 3_600_000).toISOString());
    await bookDay(pkg.id, tier.id, e, 'released');
    expect(await free(pkg.id, e)).toBe(2);
  });

  it('a closed date is never free, and a limit caps a day below the teams', async () => {
    const { tier, pkg } = await setup(3);
    const closed = soon(40);
    const capped = soon(41);
    await api('POST', '/date-blocks', {
      tierId: tier.id,
      date: closed,
      reason: 'Holiday',
      maxBookings: null,
    });
    await api('POST', '/date-blocks', { tierId: tier.id, date: capped, maxBookings: 1 });
    expect(await free(pkg.id, closed)).toBe(0);
    expect(await free(pkg.id, capped)).toBe(1);
    await bookDay(pkg.id, tier.id, capped);
    expect(await free(pkg.id, capped)).toBe(0);
    // a limit above the teams never adds capacity
    await api('POST', '/date-blocks', { tierId: tier.id, date: capped, maxBookings: 9 });
    expect(await free(pkg.id, capped)).toBe(2);
  });

  it('warns before a limit drops below what is already booked', async () => {
    const { tier, pkg } = await setup(2);
    const d = soon(45);
    await bookDay(pkg.id, tier.id, d);
    await bookDay(pkg.id, tier.id, d);
    const r = await api('POST', '/date-blocks', { tierId: tier.id, date: d, maxBookings: null });
    expect(r.status).toBe(409);
    expect((await j(r)).dates).toEqual([d]);
    expect(
      (await api('POST', '/date-blocks', { tierId: tier.id, date: d, maxBookings: null, confirm: true }))
        .status,
    ).toBe(201);
  });

  it('is never free outside the booking window (7 days to 18 months)', async () => {
    const { pkg } = await setup(2);
    expect(await free(pkg.id, soon(3))).toBe(0);
    expect(await free(pkg.id, soon(7))).toBe(2);
    expect(await free(pkg.id, addDays(todayIST(), 700))).toBe(0);
  });

  it('is never cached, and rejects a long range, a reversed range and a hidden package', async () => {
    const { pkg, cat, tier } = await setup(1);
    const d = soon(30);
    const ok = await call(`/api/availability?package=${pkg.id}&from=${d}&to=${d}`);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    const long = await call(`/api/availability?package=${pkg.id}&from=${d}&to=${addDays(d, 120)}`);
    expect(long.status).toBe(400);
    expect((await j(long)).error.code).toBe('PACKAGES_RANGE_TOO_LONG');
    expect(
      (await call(`/api/availability?package=${pkg.id}&from=${addDays(d, 120 - 1)}&to=${d}`)).status,
    ).toBe(400);
    expect((await call(`/api/availability?package=${pkg.id}&from=${d}&to=${addDays(d, 119)}`)).status).toBe(
      200,
    );
    await api('PUT', `/packages/${pkg.id}`, {
      categoryId: cat.id,
      tierId: tier.id,
      name: 'Gold',
      basePrice: 1,
      includedHours: 6,
      visible: false,
    });
    expect((await call(`/api/availability?package=${pkg.id}&from=${d}&to=${d}`)).status).toBe(404);
  });
});

describe('estimate and prices', () => {
  const est = (json: unknown) => call('/api/estimate', { method: 'POST', json });

  it('recomputes on the server, with the price version', async () => {
    const { pkg } = await setup(1);
    await api('PUT', '/pricing-settings', {
      minLeadDays: 7,
      maxHorizonMonths: 18,
      travelZones: [
        { name: 'Within city', price: 0 },
        { name: 'Up to 50 km', price: 2_000_00 },
        { name: 'Outstation', price: null },
      ],
      advanceMode: 'percent',
      advanceValue: 25,
    });
    const addon = await j(
      await api('POST', '/addons', { name: 'Film crew', pricingType: 'per_day', unitPrice: 25_000_00 }),
    );
    const body = {
      packageId: pkg.id,
      days: [
        { date: soon(30), label: 'Haldi' },
        { date: soon(30), label: 'Sangeet' },
        { date: soon(31), label: 'Wedding' },
      ],
      hours: 8,
      addons: [{ id: addon.id, qty: 1 }],
      travelZone: 'Up to 50 km',
    };
    const r = await est(body);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    const e = await j(r);
    // 100,000 + 1 more day 60,000 + 2 extra hours x 2 days x 5,000 + film 2 days 50,000 + travel 2,000
    expect(e.total).toBe((100_000 + 60_000 + 20_000 + 50_000 + 2_000) * 100);
    expect(e.days).toBe(2);
    expect(e.advanceDue).toBe(Math.floor((e.total * 25) / 100));
    expect(e.priceVersion).toBe(await version());
    expect(e.travelQuoted).toBe(false);

    const quoted = await j(await est({ ...body, travelZone: 'Outstation' }));
    expect(quoted.travelQuoted).toBe(true);
    expect(quoted.total).toBe(e.total - 2_000_00);
  });

  it('rejects dates outside the window, unknown add-ons and zones, and a package that is not offered', async () => {
    const { pkg } = await setup(1);
    const base = { packageId: pkg.id, days: [{ date: soon(30) }], hours: 6 };
    const early = await est({ ...base, days: [{ date: soon(2) }] });
    expect(early.status).toBe(400);
    expect((await j(early)).error.code).toBe('PACKAGES_DATE_OUT_OF_WINDOW');
    expect((await est({ ...base, days: [{ date: addDays(todayIST(), 700) }] })).status).toBe(400);
    expect((await j(await est({ ...base, addons: [{ id: nanoid(), qty: 1 }] }))).error.code).toBe(
      'PACKAGES_UNKNOWN_ADDON',
    );
    expect((await j(await est({ ...base, travelZone: 'Moon' }))).error.code).toBe('PACKAGES_UNKNOWN_ZONE');
    expect((await est({ ...base, packageId: nanoid() })).status).toBe(404);
    expect((await est({ ...base, hours: 0 })).status).toBe(400);
  });

  it('only offers an add-on with the packages it is linked to; no links means every package', async () => {
    const a = await setup(1);
    const b = await setup(1);
    const all = await j(await api('POST', '/addons', { name: 'Drone', pricingType: 'flat', unitPrice: 100 }));
    const only = await j(
      await api('POST', '/addons', {
        name: 'Reel',
        pricingType: 'flat',
        unitPrice: 200,
        packageIds: [a.pkg.id],
      }),
    );
    const ask = (pkg: string, id: string) =>
      est({ packageId: pkg, days: [{ date: soon(30) }], hours: 6, addons: [{ id, qty: 1 }] });
    expect((await ask(a.pkg.id, all.id)).status).toBe(200);
    expect((await ask(b.pkg.id, all.id)).status).toBe(200);
    expect((await ask(a.pkg.id, only.id)).status).toBe(200);
    expect((await j(await ask(b.pkg.id, only.id))).error.code).toBe('PACKAGES_UNKNOWN_ADDON');
  });

  it('serves live prices with no-store, and only visible packages', async () => {
    const { pkg, cat, tier } = await setup(1);
    const r = await call('/api/prices');
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    const p = await j(r);
    expect(p.packages.find((x: any) => x.id === pkg.id).basePrice).toBe(100_000_00);
    expect(p.priceVersion).toBe(await version());
    await api('PUT', `/packages/${pkg.id}`, {
      categoryId: cat.id,
      tierId: tier.id,
      name: 'Gold',
      basePrice: 1,
      includedHours: 6,
      visible: false,
    });
    expect((await j(await call('/api/prices'))).packages.some((x: any) => x.id === pkg.id)).toBe(false);
  });

  it('lists packages for the static page: visible only, with their inclusions and add-on ids', async () => {
    const { pkg } = await setup(1);
    const addon = await j(
      await api('POST', '/addons', { name: 'Album', pricingType: 'per_unit', unitPrice: 100_00 }),
    );
    const r = await call('/api/public/packages');
    expect(r.status).toBe(200);
    const body = await j(r);
    const p = body.packages.find((x: any) => x.id === pkg.id);
    expect(p.inclusions).toEqual(['Two photographers', 'Edited gallery']);
    expect(p.addonIds).toContain(addon.id);
    expect(p).not.toHaveProperty('tierId');
    expect(body.priceVersion).toBe(await version());
  });
});
