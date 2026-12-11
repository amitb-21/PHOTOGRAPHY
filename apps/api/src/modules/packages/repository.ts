import type {
  Advance,
  PriceAddon,
  PricePackage,
  PricingType,
  TierLoad,
  TravelZone,
} from '@studio/booking-core';
import { nextSort } from '../../lib/db';

/** All SQL for tiers, teams, packages, add-ons, date limits and the pricing settings. */
export interface PricingSettings {
  minLeadDays: number;
  maxHorizonMonths: number;
  travelZones: TravelZone[];
  advance: Advance;
  priceVersion: number;
}
export interface PackageRow extends PricePackage {
  id: string;
  name: string;
  tierId: string;
  categoryId: string;
  categorySlug: string;
  categoryName: string;
  inclusions: string[];
}
export interface AddonRow extends PriceAddon {
  description: string;
}
export interface PackageWrite {
  categoryId: string;
  tierId: string;
  name: string;
  basePrice: number;
  extraDayPrice: number;
  extraHourPrice: number;
  includedHours: number;
  photosIncluded: number | null;
  inclusions: string[];
  advanceMode: string | null;
  advanceValue: number | null;
  visible: 0 | 1;
}
export interface AddonWrite {
  name: string;
  description: string;
  pricingType: string;
  unitPrice: number;
  visible: 0 | 1;
}

function parseZones(raw: string): TravelZone[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as TravelZone[]) : [];
  } catch {
    return [];
  }
}
function parseList(raw: string): string[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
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

export function createPackagesRepository(db: D1Database) {
  const one = <T>(sql: string, ...binds: unknown[]) =>
    db
      .prepare(sql)
      .bind(...binds)
      .first<T>();
  const all = async <T>(sql: string, ...binds: unknown[]) =>
    (
      await db
        .prepare(sql)
        .bind(...binds)
        .all<T>()
    ).results;
  const exists = async (table: 'tiers' | 'categories' | 'packages', id: string) =>
    (await one(`SELECT 1 FROM ${table} WHERE id = ?`, id)) !== null;

  return {
    exists,

    // ---------------------------------------------------------------- pricing settings
    async pricingSettings(): Promise<PricingSettings> {
      const r = await one<{
        minLeadDays: number;
        maxHorizonMonths: number;
        zones: string;
        mode: 'percent' | 'fixed';
        value: number;
        priceVersion: number;
      }>(
        `SELECT min_lead_days AS minLeadDays, max_horizon_months AS maxHorizonMonths, travel_zones AS zones,
                advance_mode AS mode, advance_value AS value, price_version AS priceVersion FROM settings WHERE id = 1`,
      );
      return {
        minLeadDays: r?.minLeadDays ?? 7,
        maxHorizonMonths: r?.maxHorizonMonths ?? 18,
        travelZones: parseZones(r?.zones ?? '[]'),
        advance: { mode: r?.mode ?? 'percent', value: r?.value ?? 25 },
        priceVersion: r?.priceVersion ?? 1,
      };
    },
    /** Anything that can change a price calls this in the same request (SPEC §3, rule 3). */
    async bumpPriceVersion() {
      await db.prepare('UPDATE settings SET price_version = price_version + 1 WHERE id = 1').run();
    },
    async savePricingSettings(s: Omit<PricingSettings, 'priceVersion'>, bump: boolean) {
      await db
        .prepare(
          `UPDATE settings SET min_lead_days = ?, max_horizon_months = ?, travel_zones = ?, advance_mode = ?, advance_value = ?,
             price_version = price_version + ? WHERE id = 1`,
        )
        .bind(
          s.minLeadDays,
          s.maxHorizonMonths,
          JSON.stringify(s.travelZones),
          s.advance.mode,
          s.advance.value,
          bump ? 1 : 0,
        )
        .run();
    },
    async bookingsInProgress() {
      return (
        (
          await one<{ n: number }>(
            "SELECT COUNT(*) AS n FROM bookings WHERE status IN ('pending_payment','payment_submitted','confirmed')",
          )
        )?.n ?? 0
      );
    },

    // ---------------------------------------------------------------- tiers and teams
    listTiers: () =>
      all(
        `SELECT t.id, t.name, t.sort_order AS sortOrder,
                (SELECT COUNT(*) FROM teams m WHERE m.tier_id = t.id AND m.active = 1) AS activeTeams,
                (SELECT COUNT(*) FROM packages p WHERE p.tier_id = t.id) AS packageCount
           FROM tiers t ORDER BY t.sort_order, t.rowid`,
      ),
    async insertTier(id: string, name: string) {
      await db
        .prepare('INSERT INTO tiers (id, name, sort_order) VALUES (?,?,?)')
        .bind(id, name, await nextSort({ DB: db }, 'tiers'))
        .run();
    },
    async renameTier(id: string, name: string) {
      return Boolean(
        (await db.prepare('UPDATE tiers SET name = ? WHERE id = ?').bind(name, id).run()).meta.changes,
      );
    },
    tierUse: (id: string) =>
      one<{ teams: number; packages: number }>(
        `SELECT (SELECT COUNT(*) FROM teams WHERE tier_id = ?1) AS teams, (SELECT COUNT(*) FROM packages WHERE tier_id = ?1) AS packages`,
        id,
      ),
    async deleteTier(id: string) {
      await db.prepare('DELETE FROM tiers WHERE id = ?').bind(id).run();
    },
    listTeams: () =>
      all<{ active: number }>(
        'SELECT id, tier_id AS tierId, name, active FROM teams ORDER BY tier_id, rowid',
      ),
    async insertTeam(id: string, t: { tierId: string; name: string; active: 0 | 1 }) {
      await db
        .prepare('INSERT INTO teams (id, tier_id, name, active) VALUES (?,?,?,?)')
        .bind(id, t.tierId, t.name, t.active)
        .run();
    },
    teamById: (id: string) =>
      one<{ tierId: string; active: number }>('SELECT tier_id AS tierId, active FROM teams WHERE id = ?', id),
    async updateTeam(id: string, t: { tierId: string; name: string; active: 0 | 1 }) {
      await db
        .prepare('UPDATE teams SET tier_id = ?, name = ?, active = ? WHERE id = ?')
        .bind(t.tierId, t.name, t.active, id)
        .run();
    },

    // ---------------------------------------------------------------- capacity
    /** Counts of days already taken in a tier. A hold only counts while it has not expired (DATA_MODEL.md). */
    async tierLoad(
      tierId: string,
      range: { from: string; to?: string },
      now: Date,
      teamsOverride?: number,
    ): Promise<TierLoad> {
      const to = range.to ?? '9999-12-31';
      const [teams, taken, limits] = await db.batch<Record<string, unknown>>([
        db.prepare('SELECT COUNT(*) AS n FROM teams WHERE tier_id = ? AND active = 1').bind(tierId),
        db
          .prepare(
            `SELECT d.date AS date, COUNT(*) AS n FROM booking_days d JOIN bookings b ON b.id = d.booking_id
              WHERE d.tier_id = ?1 AND d.date >= ?2 AND d.date <= ?3
                AND (d.state = 'confirmed' OR (d.state = 'held' AND (b.status = 'payment_submitted' OR b.hold_expires_at > ?4)))
              GROUP BY d.date`,
          )
          .bind(tierId, range.from, to, now.toISOString()),
        db
          .prepare(
            'SELECT date, max_bookings AS maxBookings FROM date_blocks WHERE tier_id = ? AND date >= ? AND date <= ?',
          )
          .bind(tierId, range.from, to),
      ]);
      return {
        teams: teamsOverride ?? (teams!.results[0] as { n: number }).n ?? 0,
        taken: new Map((taken!.results as { date: string; n: number }[]).map((r) => [r.date, r.n])),
        limits: new Map(
          (limits!.results as { date: string; maxBookings: number | null }[]).map((r) => [
            r.date,
            r.maxBookings,
          ]),
        ),
      };
    },

    // ---------------------------------------------------------------- packages
    adminPackages: () =>
      all<{ inclusions: string; visible: number } & Record<string, unknown>>(
        `SELECT id, category_id AS categoryId, tier_id AS tierId, name, base_price AS basePrice,
                extra_day_price AS extraDayPrice, extra_hour_price AS extraHourPrice, included_hours AS includedHours,
                photos_included AS photosIncluded, inclusions, advance_mode_override AS advanceMode, advance_value_override AS advanceValue,
                visible, sort_order AS sortOrder
           FROM packages ORDER BY category_id, sort_order, rowid`,
      ).then((rows) =>
        rows.map((p) => ({ ...p, inclusions: parseList(p.inclusions), visible: p.visible === 1 })),
      ),
    async insertPackage(id: string, p: PackageWrite) {
      await db
        .prepare(
          `INSERT INTO packages (id, category_id, tier_id, name, base_price, extra_day_price, extra_hour_price, included_hours,
             photos_included, inclusions, advance_mode_override, advance_value_override, visible, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .bind(
          id,
          p.categoryId,
          p.tierId,
          p.name,
          p.basePrice,
          p.extraDayPrice,
          p.extraHourPrice,
          p.includedHours,
          p.photosIncluded,
          JSON.stringify(p.inclusions),
          p.advanceMode,
          p.advanceValue,
          p.visible,
          await nextSort({ DB: db }, 'packages', 'category_id = ?', p.categoryId),
        )
        .run();
    },
    async updatePackage(id: string, p: PackageWrite) {
      await db
        .prepare(
          `UPDATE packages SET category_id = ?, tier_id = ?, name = ?, base_price = ?, extra_day_price = ?, extra_hour_price = ?,
             included_hours = ?, photos_included = ?, inclusions = ?, advance_mode_override = ?, advance_value_override = ?, visible = ? WHERE id = ?`,
        )
        .bind(
          p.categoryId,
          p.tierId,
          p.name,
          p.basePrice,
          p.extraDayPrice,
          p.extraHourPrice,
          p.includedHours,
          p.photosIncluded,
          JSON.stringify(p.inclusions),
          p.advanceMode,
          p.advanceValue,
          p.visible,
          id,
        )
        .run();
    },
    async bookingsUsingPackage(id: string) {
      return (
        (await one<{ n: number }>('SELECT COUNT(*) AS n FROM bookings WHERE package_id = ?', id))?.n ?? 0
      );
    },
    async deletePackage(id: string) {
      await db.prepare('DELETE FROM packages WHERE id = ?').bind(id).run();
    },
    /** Bookable packages: visible, in a visible category. */
    async visiblePackages(): Promise<PackageRow[]> {
      return (
        await all<RawPackage>(
          `${PACKAGE_SELECT} WHERE p.visible = 1 AND c.visible = 1 ORDER BY c.sort_order, p.sort_order, p.rowid`,
        )
      ).map(toPackage);
    },
    /** Any package, hidden or not: the owner may book one that is not on the site (a custom package). */
    async anyPackage(id: string): Promise<PackageRow | null> {
      const r = await one<RawPackage>(`${PACKAGE_SELECT} WHERE p.id = ?`, id);
      return r ? toPackage(r) : null;
    },
    async visiblePackage(id: string): Promise<PackageRow | null> {
      const r = await one<RawPackage>(
        `${PACKAGE_SELECT} WHERE p.id = ? AND p.visible = 1 AND c.visible = 1`,
        id,
      );
      return r ? toPackage(r) : null;
    },

    // ---------------------------------------------------------------- add-ons
    async adminAddons() {
      const [addons, links] = await db.batch<Record<string, unknown>>([
        db.prepare(
          `SELECT id, name, description, pricing_type AS pricingType, unit_price AS unitPrice, visible, sort_order AS sortOrder
             FROM addons ORDER BY sort_order, rowid`,
        ),
        db.prepare('SELECT addon_id AS addonId, package_id AS packageId FROM package_addons'),
      ]);
      return {
        addons: addons!.results as ({ id: string; visible: number } & Record<string, unknown>)[],
        links: links!.results as { addonId: string; packageId: string }[],
      };
    },
    async packagesExist(ids: string[]) {
      if (!ids.length) return true;
      const r = await one<{ n: number }>(
        `SELECT COUNT(*) AS n FROM packages WHERE id IN (${ids.map(() => '?').join(',')})`,
        ...ids,
      );
      return r?.n === ids.length;
    },
    async setAddonPackages(addonId: string, packageIds: string[]) {
      await db.batch([
        db.prepare('DELETE FROM package_addons WHERE addon_id = ?').bind(addonId),
        ...packageIds.map((pid) =>
          db.prepare('INSERT INTO package_addons (package_id, addon_id) VALUES (?,?)').bind(pid, addonId),
        ),
      ]);
    },
    async insertAddon(id: string, a: AddonWrite) {
      await db
        .prepare(
          'INSERT INTO addons (id, name, description, pricing_type, unit_price, visible, sort_order) VALUES (?,?,?,?,?,?,?)',
        )
        .bind(
          id,
          a.name,
          a.description,
          a.pricingType,
          a.unitPrice,
          a.visible,
          await nextSort({ DB: db }, 'addons'),
        )
        .run();
    },
    async updateAddon(id: string, a: AddonWrite) {
      return Boolean(
        (
          await db
            .prepare(
              'UPDATE addons SET name = ?, description = ?, pricing_type = ?, unit_price = ?, visible = ? WHERE id = ?',
            )
            .bind(a.name, a.description, a.pricingType, a.unitPrice, a.visible, id)
            .run()
        ).meta.changes,
      );
    },
    async deleteAddon(id: string) {
      return Boolean((await db.prepare('DELETE FROM addons WHERE id = ?').bind(id).run()).meta.changes);
    },
    /** Add-ons offered with a package: visible, and either linked to it or linked to nothing (= every package). */
    addonsFor: (packageId: string | null) =>
      all<{ id: string; name: string; description: string; pricingType: PricingType; unitPrice: number }>(
        `SELECT a.id, a.name, a.description, a.pricing_type AS pricingType, a.unit_price AS unitPrice
           FROM addons a
          WHERE a.visible = 1
            AND (NOT EXISTS (SELECT 1 FROM package_addons x WHERE x.addon_id = a.id)
                 OR EXISTS (SELECT 1 FROM package_addons x WHERE x.addon_id = a.id AND x.package_id = ?1))
          ORDER BY a.sort_order, a.rowid`,
        packageId ?? '',
      ) as Promise<AddonRow[]>,
    publicAddons: () =>
      all<{ id: string }>(
        `SELECT id, name, description, pricing_type AS pricingType, unit_price AS unitPrice FROM addons
          WHERE visible = 1 ORDER BY sort_order, rowid`,
      ),
    allLinks: () =>
      all<{ addonId: string; packageId: string }>(
        'SELECT addon_id AS addonId, package_id AS packageId FROM package_addons',
      ),
    visibleAddonPrices: () => all('SELECT id, unit_price AS unitPrice FROM addons WHERE visible = 1'),

    // ---------------------------------------------------------------- date limits
    dateBlocks: (fromDay: string) =>
      all(
        `SELECT id, tier_id AS tierId, date, reason, max_bookings AS maxBookings FROM date_blocks
          WHERE date >= ? ORDER BY date, tier_id`,
        fromDay,
      ),
    /** One row per tier and date: setting it again replaces it. */
    async upsertDateBlock(
      id: string,
      tierId: string,
      date: string,
      reason: string,
      maxBookings: number | null,
    ) {
      await db
        .prepare(
          `INSERT INTO date_blocks (id, tier_id, date, reason, max_bookings) VALUES (?,?,?,?,?)
           ON CONFLICT (tier_id, date) DO UPDATE SET reason = excluded.reason, max_bookings = excluded.max_bookings`,
        )
        .bind(id, tierId, date, reason, maxBookings)
        .run();
    },
    async deleteDateBlock(id: string) {
      return Boolean((await db.prepare('DELETE FROM date_blocks WHERE id = ?').bind(id).run()).meta.changes);
    },
  };
}
export type PackagesRepository = ReturnType<typeof createPackagesRepository>;
