import { Hono } from 'hono';
import { dayCapacity, todayIST } from '@studio/booking-core';
import {
  addonInput,
  dateLimitInput,
  packageInput,
  pricingSettingsInput,
  teamInput,
  tierInput,
} from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Env } from '../../env';
import { bumpPriceVersion, loadPricingSettings, parseList, shortfallFor, tierLoad } from '../../lib/catalog';
import { flag, nextSort } from '../../lib/db';
import { errorBody, readJson } from '../../lib/http';
import { execCtx, requestRebuild } from '../../lib/rebuild';

type App = { Bindings: Env; Variables: { adminId: string } };
export const catalog = new Hono<App>();
const notFound = (what: string) => errorBody('not_found', `${what} not found`);
const rebuild = (c: Parameters<typeof execCtx>[0]) => requestRebuild(c.env, { ctx: execCtx(c) });

async function exists(env: Env, table: 'tiers' | 'categories' | 'packages', id: string) {
  return Boolean(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).bind(id).first());
}

// ---------------------------------------------------------------- tiers
catalog.get('/tiers', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT t.id, t.name, t.sort_order AS sortOrder,
            (SELECT COUNT(*) FROM teams m WHERE m.tier_id = t.id AND m.active = 1) AS activeTeams,
            (SELECT COUNT(*) FROM packages p WHERE p.tier_id = t.id) AS packageCount
       FROM tiers t ORDER BY t.sort_order, t.rowid`,
  ).all();
  return c.json({ tiers: results });
});

catalog.post('/tiers', async (c) => {
  const p = await readJson(c, tierInput);
  if (!p.ok) return p.res;
  const id = nanoid();
  await c.env.DB.prepare('INSERT INTO tiers (id, name, sort_order) VALUES (?,?,?)')
    .bind(id, p.data.name, await nextSort(c.env, 'tiers'))
    .run();
  return c.json({ id }, 201);
});

catalog.put('/tiers/:id', async (c) => {
  const p = await readJson(c, tierInput);
  if (!p.ok) return p.res;
  const r = await c.env.DB.prepare('UPDATE tiers SET name = ? WHERE id = ?')
    .bind(p.data.name, c.req.param('id'))
    .run();
  if (!r.meta.changes) return c.json(notFound('Tier'), 404);
  return c.json({ ok: true });
});

catalog.delete('/tiers/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await exists(c.env, 'tiers', id))) return c.json(notFound('Tier'), 404);
  const use = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM teams WHERE tier_id = ?1) AS teams,
            (SELECT COUNT(*) FROM packages WHERE tier_id = ?1) AS packages`,
  )
    .bind(id)
    .first<{ teams: number; packages: number }>();
  if (use && (use.teams > 0 || use.packages > 0)) {
    return c.json(
      errorBody(
        'tier_in_use',
        'This tier still has teams or packages. Move them first; teams can be turned off, not deleted.',
      ),
      409,
    );
  }
  await c.env.DB.prepare('DELETE FROM tiers WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- teams (turned off, never deleted)
catalog.get('/teams', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, tier_id AS tierId, name, active FROM teams ORDER BY tier_id, rowid',
  ).all<{ active: number }>();
  return c.json({ teams: results.map((t) => ({ ...t, active: t.active === 1 })) });
});

catalog.post('/teams', async (c) => {
  const p = await readJson(c, teamInput);
  if (!p.ok) return p.res;
  if (!(await exists(c.env, 'tiers', p.data.tierId))) return c.json(notFound('Tier'), 404);
  const id = nanoid();
  await c.env.DB.prepare('INSERT INTO teams (id, tier_id, name, active) VALUES (?,?,?,?)')
    .bind(id, p.data.tierId, p.data.name, flag(p.data.active))
    .run();
  return c.json({ id }, 201);
});

catalog.put('/teams/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, teamInput);
  if (!p.ok) return p.res;
  const old = await c.env.DB.prepare('SELECT tier_id AS tierId, active FROM teams WHERE id = ?')
    .bind(id)
    .first<{ tierId: string; active: number }>();
  if (!old) return c.json(notFound('Team'), 404);
  if (!(await exists(c.env, 'tiers', p.data.tierId))) return c.json(notFound('Tier'), 404);

  // Taking a team out of a tier (turning it off, or moving it) lowers that tier's capacity.
  const leaving = old.active === 1 && (!p.data.active || p.data.tierId !== old.tierId);
  if (leaving && !p.data.confirm) {
    const now = new Date();
    const left = (await tierLoad(c.env, old.tierId, { from: todayIST(now) }, now)).teams - 1;
    const dates = await shortfallFor(c.env, old.tierId, left, now);
    if (dates.length) {
      return c.json(
        {
          error: {
            code: 'capacity_below_booked',
            message: `With one team fewer, ${dates.length} date${dates.length === 1 ? ' has' : 's have'} more bookings than teams.`,
          },
          dates,
        },
        409,
      );
    }
  }
  await c.env.DB.prepare('UPDATE teams SET tier_id = ?, name = ?, active = ? WHERE id = ?')
    .bind(p.data.tierId, p.data.name, flag(p.data.active), id)
    .run();
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- packages
interface PackageOut {
  id: string;
  categoryId: string;
  tierId: string;
  name: string;
  basePrice: number;
  extraDayPrice: number;
  extraHourPrice: number;
  includedHours: number;
  inclusions: string;
  advanceMode: string | null;
  advanceValue: number | null;
  visible: number;
  sortOrder: number;
}

catalog.get('/packages', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, category_id AS categoryId, tier_id AS tierId, name, base_price AS basePrice,
            extra_day_price AS extraDayPrice, extra_hour_price AS extraHourPrice, included_hours AS includedHours,
            inclusions, advance_mode_override AS advanceMode, advance_value_override AS advanceValue,
            visible, sort_order AS sortOrder
       FROM packages ORDER BY category_id, sort_order, rowid`,
  ).all<PackageOut>();
  return c.json({
    packages: results.map((p) => ({ ...p, inclusions: parseList(p.inclusions), visible: p.visible === 1 })),
  });
});

async function packageRefs(env: Env, categoryId: string, tierId: string) {
  if (!(await exists(env, 'categories', categoryId))) return 'categoryId: category not found';
  if (!(await exists(env, 'tiers', tierId))) return 'tierId: tier not found';
  return null;
}

const advancePair = (mode?: string | null, value?: number | null) =>
  mode && value != null ? ([mode, value] as const) : ([null, null] as const);

catalog.post('/packages', async (c) => {
  const p = await readJson(c, packageInput);
  if (!p.ok) return p.res;
  const bad = await packageRefs(c.env, p.data.categoryId, p.data.tierId);
  if (bad) return c.json(errorBody('invalid_request', bad), 400);
  const id = nanoid();
  const [mode, value] = advancePair(p.data.advanceMode, p.data.advanceValue);
  await c.env.DB.prepare(
    `INSERT INTO packages (id, category_id, tier_id, name, base_price, extra_day_price, extra_hour_price, included_hours,
       inclusions, advance_mode_override, advance_value_override, visible, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  )
    .bind(
      id,
      p.data.categoryId,
      p.data.tierId,
      p.data.name,
      p.data.basePrice,
      p.data.extraDayPrice,
      p.data.extraHourPrice,
      p.data.includedHours,
      JSON.stringify(p.data.inclusions),
      mode,
      value,
      flag(p.data.visible),
      await nextSort(c.env, 'packages', 'category_id = ?', p.data.categoryId),
    )
    .run();
  await bumpPriceVersion(c.env);
  await rebuild(c);
  return c.json({ id }, 201);
});

catalog.put('/packages/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, packageInput);
  if (!p.ok) return p.res;
  if (!(await exists(c.env, 'packages', id))) return c.json(notFound('Package'), 404);
  const bad = await packageRefs(c.env, p.data.categoryId, p.data.tierId);
  if (bad) return c.json(errorBody('invalid_request', bad), 400);
  const [mode, value] = advancePair(p.data.advanceMode, p.data.advanceValue);
  await c.env.DB.prepare(
    `UPDATE packages SET category_id = ?, tier_id = ?, name = ?, base_price = ?, extra_day_price = ?, extra_hour_price = ?,
       included_hours = ?, inclusions = ?, advance_mode_override = ?, advance_value_override = ?, visible = ? WHERE id = ?`,
  )
    .bind(
      p.data.categoryId,
      p.data.tierId,
      p.data.name,
      p.data.basePrice,
      p.data.extraDayPrice,
      p.data.extraHourPrice,
      p.data.includedHours,
      JSON.stringify(p.data.inclusions),
      mode,
      value,
      flag(p.data.visible),
      id,
    )
    .run();
  await bumpPriceVersion(c.env);
  await rebuild(c);
  return c.json({ ok: true });
});

catalog.delete('/packages/:id', async (c) => {
  const id = c.req.param('id');
  if (!(await exists(c.env, 'packages', id))) return c.json(notFound('Package'), 404);
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM bookings WHERE package_id = ?')
    .bind(id)
    .first<{ n: number }>();
  if ((n?.n ?? 0) > 0) {
    return c.json(errorBody('package_in_use', 'Bookings use this package. Hide it instead.'), 409);
  }
  await c.env.DB.prepare('DELETE FROM packages WHERE id = ?').bind(id).run();
  await bumpPriceVersion(c.env);
  await rebuild(c);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- add-ons
catalog.get('/addons', async (c) => {
  const [addons, links] = await c.env.DB.batch<Record<string, unknown>>([
    c.env.DB.prepare(
      `SELECT id, name, description, pricing_type AS pricingType, unit_price AS unitPrice, visible, sort_order AS sortOrder
         FROM addons ORDER BY sort_order, rowid`,
    ),
    c.env.DB.prepare('SELECT addon_id AS addonId, package_id AS packageId FROM package_addons'),
  ]);
  const by = new Map<string, string[]>();
  for (const l of links!.results as { addonId: string; packageId: string }[])
    by.set(l.addonId, [...(by.get(l.addonId) ?? []), l.packageId]);
  return c.json({
    addons: (addons!.results as { id: string; visible: number }[]).map((a) => ({
      ...a,
      visible: a.visible === 1,
      packageIds: by.get(a.id) ?? [],
    })),
  });
});

async function linkPackages(env: Env, addonId: string, packageIds: string[]) {
  const unique = [...new Set(packageIds)];
  if (unique.length) {
    const marks = unique.map(() => '?').join(',');
    const found = await env.DB.prepare(`SELECT COUNT(*) AS n FROM packages WHERE id IN (${marks})`)
      .bind(...unique)
      .first<{ n: number }>();
    if (found?.n !== unique.length) return 'packageIds: package not found';
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM package_addons WHERE addon_id = ?').bind(addonId),
    ...unique.map((pid) =>
      env.DB.prepare('INSERT INTO package_addons (package_id, addon_id) VALUES (?,?)').bind(pid, addonId),
    ),
  ]);
  return null;
}

catalog.post('/addons', async (c) => {
  const p = await readJson(c, addonInput);
  if (!p.ok) return p.res;
  const id = nanoid();
  await c.env.DB.prepare(
    'INSERT INTO addons (id, name, description, pricing_type, unit_price, visible, sort_order) VALUES (?,?,?,?,?,?,?)',
  )
    .bind(
      id,
      p.data.name,
      p.data.description,
      p.data.pricingType,
      p.data.unitPrice,
      flag(p.data.visible),
      await nextSort(c.env, 'addons'),
    )
    .run();
  const bad = await linkPackages(c.env, id, p.data.packageIds);
  if (bad) {
    await c.env.DB.prepare('DELETE FROM addons WHERE id = ?').bind(id).run();
    return c.json(errorBody('invalid_request', bad), 400);
  }
  await bumpPriceVersion(c.env);
  await rebuild(c);
  return c.json({ id }, 201);
});

catalog.put('/addons/:id', async (c) => {
  const id = c.req.param('id');
  const p = await readJson(c, addonInput);
  if (!p.ok) return p.res;
  const r = await c.env.DB.prepare(
    'UPDATE addons SET name = ?, description = ?, pricing_type = ?, unit_price = ?, visible = ? WHERE id = ?',
  )
    .bind(p.data.name, p.data.description, p.data.pricingType, p.data.unitPrice, flag(p.data.visible), id)
    .run();
  if (!r.meta.changes) return c.json(notFound('Add-on'), 404);
  const bad = await linkPackages(c.env, id, p.data.packageIds);
  if (bad) return c.json(errorBody('invalid_request', bad), 400);
  await bumpPriceVersion(c.env);
  await rebuild(c);
  return c.json({ ok: true });
});

catalog.delete('/addons/:id', async (c) => {
  const r = await c.env.DB.prepare('DELETE FROM addons WHERE id = ?').bind(c.req.param('id')).run();
  if (!r.meta.changes) return c.json(notFound('Add-on'), 404);
  await bumpPriceVersion(c.env);
  await rebuild(c);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- date blocks and limits
catalog.get('/date-blocks', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT id, tier_id AS tierId, date, reason, max_bookings AS maxBookings FROM date_blocks
      WHERE date >= ? ORDER BY date, tier_id`,
  )
    .bind(todayIST())
    .all();
  return c.json({ blocks: results });
});

catalog.post('/date-blocks', async (c) => {
  const p = await readJson(c, dateLimitInput);
  if (!p.ok) return p.res;
  const { tierId, date, reason, maxBookings, confirm } = p.data;
  if (!(await exists(c.env, 'tiers', tierId))) return c.json(notFound('Tier'), 404);
  if (!confirm) {
    // Lowering a day below what is already held or confirmed: say so before doing it.
    const now = new Date();
    const load = await tierLoad(c.env, tierId, { from: date, to: date }, now);
    const taken = load.taken.get(date) ?? 0;
    if (taken > dayCapacity(load.teams, maxBookings)) {
      return c.json(
        {
          error: {
            code: 'capacity_below_booked',
            message: `${taken} booking${taken === 1 ? ' is' : 's are'} already held or confirmed on that date.`,
          },
          dates: [date],
        },
        409,
      );
    }
  }
  // One row per tier and date: setting it again replaces it.
  await c.env.DB.prepare(
    `INSERT INTO date_blocks (id, tier_id, date, reason, max_bookings) VALUES (?,?,?,?,?)
     ON CONFLICT (tier_id, date) DO UPDATE SET reason = excluded.reason, max_bookings = excluded.max_bookings`,
  )
    .bind(nanoid(), tierId, date, reason, maxBookings)
    .run();
  return c.json({ ok: true }, 201);
});

catalog.delete('/date-blocks/:id', async (c) => {
  const r = await c.env.DB.prepare('DELETE FROM date_blocks WHERE id = ?').bind(c.req.param('id')).run();
  if (!r.meta.changes) return c.json(notFound('Date block'), 404);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- pricing settings
catalog.get('/pricing-settings', async (c) => {
  const s = await loadPricingSettings(c.env);
  const bookings = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM bookings WHERE status IN ('pending_payment','payment_submitted','confirmed')",
  ).first<{ n: number }>();
  return c.json({
    minLeadDays: s.minLeadDays,
    maxHorizonMonths: s.maxHorizonMonths,
    travelZones: s.travelZones,
    advanceMode: s.advance.mode,
    advanceValue: s.advance.value,
    priceVersion: s.priceVersion,
    bookingsInProgress: bookings?.n ?? 0,
  });
});

catalog.put('/pricing-settings', async (c) => {
  const p = await readJson(c, pricingSettingsInput);
  if (!p.ok) return p.res;
  const names = p.data.travelZones.map((z) => z.name.toLowerCase());
  if (new Set(names).size !== names.length)
    return c.json(errorBody('invalid_request', 'travelZones: each zone needs its own name'), 400);
  const before = await loadPricingSettings(c.env);
  const priceChanged =
    before.advance.mode !== p.data.advanceMode ||
    before.advance.value !== p.data.advanceValue ||
    JSON.stringify(before.travelZones) !== JSON.stringify(p.data.travelZones);
  await c.env.DB.prepare(
    `UPDATE settings SET min_lead_days = ?, max_horizon_months = ?, travel_zones = ?, advance_mode = ?, advance_value = ?,
       price_version = price_version + ? WHERE id = 1`,
  )
    .bind(
      p.data.minLeadDays,
      p.data.maxHorizonMonths,
      JSON.stringify(p.data.travelZones),
      p.data.advanceMode,
      p.data.advanceValue,
      priceChanged ? 1 : 0,
    )
    .run();
  await rebuild(c);
  return c.json({ ok: true, priceChanged });
});
