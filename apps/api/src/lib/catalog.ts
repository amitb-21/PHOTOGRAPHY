import {
  dayCapacity,
  shortfallDates,
  todayIST,
  type Advance,
  type PriceAddon,
  type PricePackage,
  type PricingType,
  type TierLoad,
  type TravelZone,
} from '@studio/booking-core';
import type { Env } from '../env';

export interface PricingSettings {
  minLeadDays: number;
  maxHorizonMonths: number;
  travelZones: TravelZone[];
  advance: Advance;
  priceVersion: number;
}

export function parseZones(raw: string): TravelZone[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as TravelZone[]) : [];
  } catch {
    return [];
  }
}

export function parseList(raw: string): string[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function loadPricingSettings(env: Env): Promise<PricingSettings> {
  const r = await env.DB.prepare(
    `SELECT min_lead_days AS minLeadDays, max_horizon_months AS maxHorizonMonths, travel_zones AS zones,
            advance_mode AS mode, advance_value AS value, price_version AS priceVersion FROM settings WHERE id = 1`,
  ).first<{
    minLeadDays: number;
    maxHorizonMonths: number;
    zones: string;
    mode: 'percent' | 'fixed';
    value: number;
    priceVersion: number;
  }>();
  return {
    minLeadDays: r?.minLeadDays ?? 7,
    maxHorizonMonths: r?.maxHorizonMonths ?? 18,
    travelZones: parseZones(r?.zones ?? '[]'),
    advance: { mode: r?.mode ?? 'percent', value: r?.value ?? 25 },
    priceVersion: r?.priceVersion ?? 1,
  };
}

/** Anything that can change a price calls this in the same request (SPEC §3, rule 3). */
export const bumpPriceVersion = (env: Env) =>
  env.DB.prepare('UPDATE settings SET price_version = price_version + 1 WHERE id = 1').run();

export interface PackageRow extends PricePackage {
  id: string;
  name: string;
  tierId: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  inclusions: string[];
}

interface RawPackage {
  id: string;
  name: string;
  tierId: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  basePrice: number;
  extraDayPrice: number;
  extraHourPrice: number;
  includedHours: number;
  inclusions: string;
  advanceMode: 'percent' | 'fixed' | null;
  advanceValue: number | null;
}

const PACKAGE_SELECT = `SELECT p.id, p.name, p.tier_id AS tierId, p.category_id AS categoryId, c.slug AS categorySlug,
  c.name AS categoryName, p.base_price AS basePrice, p.extra_day_price AS extraDayPrice,
  p.extra_hour_price AS extraHourPrice, p.included_hours AS includedHours, p.inclusions,
  p.advance_mode_override AS advanceMode, p.advance_value_override AS advanceValue
  FROM packages p JOIN categories c ON c.id = p.category_id`;

const toPackage = (r: RawPackage): PackageRow => ({ ...r, inclusions: parseList(r.inclusions) });

/** Bookable packages: visible, in a visible category. */
export async function visiblePackages(env: Env): Promise<PackageRow[]> {
  const { results } = await env.DB.prepare(
    `${PACKAGE_SELECT} WHERE p.visible = 1 AND c.visible = 1 ORDER BY c.sort_order, p.sort_order, p.rowid`,
  ).all<RawPackage>();
  return results.map(toPackage);
}

export async function visiblePackage(env: Env, id: string): Promise<PackageRow | null> {
  const r = await env.DB.prepare(`${PACKAGE_SELECT} WHERE p.id = ? AND p.visible = 1 AND c.visible = 1`)
    .bind(id)
    .first<RawPackage>();
  return r ? toPackage(r) : null;
}

export interface AddonRow extends PriceAddon {
  description: string;
}

/** Add-ons offered with a package: visible, and either linked to it or linked to nothing (= every package). */
export async function addonsFor(env: Env, packageId: string | null): Promise<AddonRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.name, a.description, a.pricing_type AS pricingType, a.unit_price AS unitPrice
       FROM addons a
      WHERE a.visible = 1
        AND (NOT EXISTS (SELECT 1 FROM package_addons x WHERE x.addon_id = a.id)
             OR EXISTS (SELECT 1 FROM package_addons x WHERE x.addon_id = a.id AND x.package_id = ?1))
      ORDER BY a.sort_order, a.rowid`,
  )
    .bind(packageId ?? '')
    .all<{ id: string; name: string; description: string; pricingType: PricingType; unitPrice: number }>();
  return results;
}

/** Counts of days already taken in a tier. A hold only counts while it has not expired (DATA_MODEL.md). */
export async function tierLoad(
  env: Env,
  tierId: string,
  range: { from: string; to?: string },
  now: Date,
  teamsOverride?: number,
): Promise<TierLoad> {
  const to = range.to ?? '9999-12-31';
  const [teams, taken, limits] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare('SELECT COUNT(*) AS n FROM teams WHERE tier_id = ? AND active = 1').bind(tierId),
    env.DB.prepare(
      `SELECT d.date AS date, COUNT(*) AS n FROM booking_days d JOIN bookings b ON b.id = d.booking_id
        WHERE d.tier_id = ?1 AND d.date >= ?2 AND d.date <= ?3
          AND (d.state = 'confirmed' OR (d.state = 'held' AND b.hold_expires_at > ?4))
        GROUP BY d.date`,
    ).bind(tierId, range.from, to, now.toISOString()),
    env.DB.prepare(
      'SELECT date, max_bookings AS maxBookings FROM date_blocks WHERE tier_id = ? AND date >= ? AND date <= ?',
    ).bind(tierId, range.from, to),
  ]);
  return {
    teams: teamsOverride ?? (teams!.results[0] as { n: number }).n ?? 0,
    taken: new Map((taken!.results as { date: string; n: number }[]).map((r) => [r.date, r.n])),
    limits: new Map(
      (limits!.results as { date: string; maxBookings: number | null }[]).map((r) => [r.date, r.maxBookings]),
    ),
  };
}

/**
 * Future dates in a tier where the days already held or confirmed would exceed what the tier could take
 * with `teams` active teams (and the owner's limit for the date).
 */
export async function shortfallFor(env: Env, tierId: string, teams: number, now: Date) {
  const load = await tierLoad(env, tierId, { from: todayIST(now) }, now, teams);
  return shortfallDates([...load.taken.keys()].sort(), load);
}

export { dayCapacity };
