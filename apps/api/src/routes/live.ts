import { Hono } from 'hono';
import {
  availability,
  bookingWindow,
  dayRange,
  estimate,
  EstimateError,
  inWindow,
  todayIST,
} from '@studio/booking-core';
import { MAX_AVAILABILITY_DAYS, availabilityQuery, estimateBody } from '@studio/shared';
import type { Env } from '../env';
import { addonsFor, loadPricingSettings, tierLoad, visiblePackage, visiblePackages } from '../lib/catalog';
import { errorBody, readJson } from '../lib/http';

/**
 * Live endpoints (docs/API.md): prices, free dates and the estimate. Never cached anywhere, so a customer
 * never sees an old price or an old free date.
 */
export const live = new Hono<{ Bindings: Env }>();
live.use('*', async (c, next) => {
  await next();
  c.res.headers.set('Cache-Control', 'no-store');
});

live.get('/prices', async (c) => {
  const [settings, packages] = await Promise.all([loadPricingSettings(c.env), visiblePackages(c.env)]);
  const { results: addons } = await c.env.DB.prepare(
    'SELECT id, unit_price AS unitPrice FROM addons WHERE visible = 1',
  ).all();
  return c.json({
    priceVersion: settings.priceVersion,
    packages: packages.map((p) => ({
      id: p.id,
      basePrice: p.basePrice,
      extraDayPrice: p.extraDayPrice,
      extraHourPrice: p.extraHourPrice,
      includedHours: p.includedHours,
    })),
    addons,
    travelZones: settings.travelZones,
    advance: settings.advance,
  });
});

live.get('/availability', async (c) => {
  const q = availabilityQuery.safeParse(c.req.query());
  if (!q.success) {
    const issue = q.error.issues[0];
    return c.json(
      errorBody('invalid_request', `${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'invalid'}`),
      400,
    );
  }
  const { package: packageId, from, to } = q.data;
  const dates = from <= to ? dayRange(from, to) : [];
  if (!dates.length) return c.json(errorBody('invalid_request', 'from must not be after to'), 400);
  if (dates.length > MAX_AVAILABILITY_DAYS)
    return c.json(
      errorBody('range_too_long', `Ask for at most ${MAX_AVAILABILITY_DAYS} days at a time`),
      400,
    );
  const pkg = await visiblePackage(c.env, packageId);
  if (!pkg) return c.json(errorBody('not_found', 'Package not found'), 404);

  const now = new Date();
  const settings = await loadPricingSettings(c.env);
  const window = bookingWindow(todayIST(now), settings.minLeadDays, settings.maxHorizonMonths);
  const load = await tierLoad(c.env, pkg.tierId, { from, to }, now);
  // Dates outside the booking window are never free.
  const rows = availability(dates, load).map((r) => (inWindow(r.date, window) ? r : { ...r, free: 0 }));
  return c.json({ dates: rows, window });
});

live.post('/estimate', async (c) => {
  const p = await readJson(c, estimateBody);
  if (!p.ok) return p.res;
  const pkg = await visiblePackage(c.env, p.data.packageId);
  if (!pkg) return c.json(errorBody('not_found', 'Package not found'), 404);

  const settings = await loadPricingSettings(c.env);
  const window = bookingWindow(todayIST(), settings.minLeadDays, settings.maxHorizonMonths);
  const dates = [...new Set(p.data.days.map((d) => d.date))];
  const outside = dates.find((d) => !inWindow(d, window));
  if (outside) {
    return c.json(
      errorBody(
        'date_out_of_window',
        `Dates can be booked from ${window.first} to ${window.last}. ${outside} is outside that.`,
      ),
      400,
    );
  }
  try {
    const e = estimate(pkg, await addonsFor(c.env, pkg.id), settings.travelZones, settings.advance, {
      dates,
      hours: p.data.hours,
      addons: p.data.addons,
      travelZone: p.data.travelZone ?? null,
    });
    return c.json({ ...e, priceVersion: settings.priceVersion });
  } catch (err) {
    if (err instanceof EstimateError) return c.json(errorBody(err.code, err.message), 400);
    throw err;
  }
});
