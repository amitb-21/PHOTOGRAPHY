import {
  type Advance,
  type Estimate,
  availability,
  bookingWindow,
  dayCapacity,
  dayRange,
  estimate,
  EstimateError,
  inWindow,
  shortfallDates,
  todayIST,
} from '@studio/booking-core';
import {
  MAX_AVAILABILITY_DAYS,
  type AddonInput,
  type DateLimitInput,
  type PackageInput,
  type PricingSettingsInput,
  type TeamInput,
} from '@studio/shared';
import { nanoid } from 'nanoid';
import type { Clock } from '../../lib/clock';
import { ApiError } from '../../lib/http';
import type { DomainEvents, EventBus } from '../events';
import {
  PACKAGES_CAPACITY_BELOW_BOOKED,
  PACKAGES_DATE_OUT_OF_WINDOW,
  PACKAGES_NOT_FOUND,
  PACKAGES_PACKAGE_IN_USE,
  PACKAGES_RANGE_TOO_LONG,
  PACKAGES_TIER_IN_USE,
  pricingCode,
} from './errors';
import type { PackagesRepository } from './repository';

const flag = (v: boolean | undefined | null): 0 | 1 => (v ? 1 : 0);
const invalid = (message: string) => new ApiError(400, 'COMMON_INVALID_REQUEST', message);
const notFound = (what: string) => new ApiError(404, PACKAGES_NOT_FOUND, `${what} not found`);
const advancePair = (mode?: string | null, value?: number | null) =>
  mode && value != null ? ([mode, value] as const) : ([null, null] as const);

/** A priced selection, with everything a booking freezes: the package, the add-on lines, the advance, the totals. */
export interface BookingQuote {
  priceVersion: number;
  package: { id: string; name: string; tierId: string; basePrice: number };
  estimate: Estimate;
  /** The advance that applies: the package's own, or the studio's. */
  advance: Advance;
  addons: { id: string; name: string; qty: number; unitPrice: number; lineTotal: number }[];
  travelZone: string | null;
  dates: string[];
}

export interface PackagesServiceDeps {
  repo: PackagesRepository;
  events: EventBus<DomainEvents>;
  clock: Clock;
}

export function createPackagesService({ repo, events, clock }: PackagesServiceDeps) {
  const changed = () => events.emit('site.changed', { reason: 'catalog change' });
  /** A change that can alter a price: bump the version, then ask for a rebuild (SPEC §3). */
  const priceChanged = async () => {
    await repo.bumpPriceVersion();
    await changed();
  };

  async function shortfallFor(tierId: string, teams: number, now: Date) {
    const load = await repo.tierLoad(tierId, { from: todayIST(now) }, now, teams);
    return shortfallDates([...load.taken.keys()].sort(), load);
  }

  type EstimateSelection = {
    packageId: string;
    days: { date: string }[];
    hours: number;
    addons: { id: string; qty: number }[];
    travelZone?: string | null;
  };

  async function price(body: EstimateSelection, admin: boolean) {
    const pkg = admin ? await repo.anyPackage(body.packageId) : await repo.visiblePackage(body.packageId);
    if (!pkg) throw notFound('Package');
    const settings = await repo.pricingSettings();
    const dates = [...new Set(body.days.map((d) => d.date))];
    if (!admin) {
      const window = bookingWindow(todayIST(clock.now()), settings.minLeadDays, settings.maxHorizonMonths);
      const outside = dates.find((d) => !inWindow(d, window));
      if (outside)
        throw new ApiError(
          400,
          PACKAGES_DATE_OUT_OF_WINDOW,
          `Dates can be booked from ${window.first} to ${window.last}. ${outside} is outside that.`,
        );
    }
    const addonRows = await repo.addonsFor(pkg.id);
    try {
      const e = estimate(pkg, addonRows, settings.travelZones, settings.advance, {
        dates,
        hours: body.hours,
        addons: body.addons,
        travelZone: body.travelZone ?? null,
      });
      const advance: Advance =
        pkg.advanceMode && pkg.advanceValue != null
          ? { mode: pkg.advanceMode, value: pkg.advanceValue }
          : settings.advance;
      return {
        settings,
        priced: {
          priceVersion: settings.priceVersion,
          package: { id: pkg.id, name: pkg.name, tierId: pkg.tierId, basePrice: pkg.basePrice },
          estimate: e,
          advance,
          addons: body.addons.map((pick) => {
            const a = addonRows.find((x) => x.id === pick.id)!;
            const line = e.lines.find((l) => l.key === `addon:${a.id}`)!;
            return { id: a.id, name: a.name, qty: pick.qty, unitPrice: a.unitPrice, lineTotal: line.amount };
          }),
          travelZone: body.travelZone ?? null,
          dates,
        },
      };
    } catch (err) {
      if (err instanceof EstimateError) throw new ApiError(400, pricingCode(err.code), err.message);
      throw err;
    }
  }

  return {
    // ---------------------------------------------------------------- tiers and teams
    listTiers: () => repo.listTiers(),
    async createTier(name: string) {
      const id = nanoid();
      await repo.insertTier(id, name);
      return { id };
    },
    async renameTier(id: string, name: string) {
      if (!(await repo.renameTier(id, name))) throw notFound('Tier');
    },
    async deleteTier(id: string) {
      if (!(await repo.exists('tiers', id))) throw notFound('Tier');
      const use = await repo.tierUse(id);
      if (use && (use.teams > 0 || use.packages > 0))
        throw new ApiError(
          409,
          PACKAGES_TIER_IN_USE,
          'This tier still has teams or packages. Move them first; teams can be turned off, not deleted.',
        );
      await repo.deleteTier(id);
    },
    async listTeams() {
      return (await repo.listTeams()).map((t) => ({ ...t, active: t.active === 1 }));
    },
    async createTeam(p: TeamInput) {
      if (!(await repo.exists('tiers', p.tierId))) throw notFound('Tier');
      const id = nanoid();
      await repo.insertTeam(id, { tierId: p.tierId, name: p.name, active: flag(p.active) });
      return { id };
    },
    async updateTeam(id: string, p: TeamInput) {
      const old = await repo.teamById(id);
      if (!old) throw notFound('Team');
      if (!(await repo.exists('tiers', p.tierId))) throw notFound('Tier');
      // Taking a team out of a tier (turning it off, or moving it) lowers that tier's capacity.
      const leaving = old.active === 1 && (!p.active || p.tierId !== old.tierId);
      if (leaving && !p.confirm) {
        const now = clock.now();
        const left = (await repo.tierLoad(old.tierId, { from: todayIST(now) }, now)).teams - 1;
        const dates = await shortfallFor(old.tierId, left, now);
        if (dates.length)
          throw new ApiError(
            409,
            PACKAGES_CAPACITY_BELOW_BOOKED,
            `With one team fewer, ${dates.length} date${dates.length === 1 ? ' has' : 's have'} more bookings than teams.`,
            { dates },
          );
      }
      await repo.updateTeam(id, { tierId: p.tierId, name: p.name, active: flag(p.active) });
    },

    // ---------------------------------------------------------------- packages
    adminPackages: () => repo.adminPackages().then((packages) => ({ packages })),
    async createPackage(p: PackageInput) {
      await this.checkPackageRefs(p);
      const id = nanoid();
      await repo.insertPackage(id, packageRow(p));
      await priceChanged();
      return { id };
    },
    async updatePackage(id: string, p: PackageInput) {
      if (!(await repo.exists('packages', id))) throw notFound('Package');
      await this.checkPackageRefs(p);
      await repo.updatePackage(id, packageRow(p));
      await priceChanged();
    },
    async deletePackage(id: string) {
      if (!(await repo.exists('packages', id))) throw notFound('Package');
      if ((await repo.bookingsUsingPackage(id)) > 0)
        throw new ApiError(409, PACKAGES_PACKAGE_IN_USE, 'Bookings use this package. Hide it instead.');
      await repo.deletePackage(id);
      await priceChanged();
    },
    async checkPackageRefs(p: { categoryId: string; tierId: string }) {
      if (!(await repo.exists('categories', p.categoryId))) throw invalid('categoryId: category not found');
      if (!(await repo.exists('tiers', p.tierId))) throw invalid('tierId: tier not found');
    },

    // ---------------------------------------------------------------- add-ons
    async adminAddons() {
      const { addons, links } = await repo.adminAddons();
      const by = new Map<string, string[]>();
      for (const l of links) by.set(l.addonId, [...(by.get(l.addonId) ?? []), l.packageId]);
      return {
        addons: addons.map((a) => ({ ...a, visible: a.visible === 1, packageIds: by.get(a.id) ?? [] })),
      };
    },
    async createAddon(p: AddonInput) {
      const id = nanoid();
      await repo.insertAddon(id, addonRow(p));
      const unique = [...new Set(p.packageIds)];
      if (!(await repo.packagesExist(unique))) {
        await repo.deleteAddon(id);
        throw invalid('packageIds: package not found');
      }
      await repo.setAddonPackages(id, unique);
      await priceChanged();
      return { id };
    },
    async updateAddon(id: string, p: AddonInput) {
      if (!(await repo.updateAddon(id, addonRow(p)))) throw notFound('Add-on');
      const unique = [...new Set(p.packageIds)];
      if (!(await repo.packagesExist(unique))) throw invalid('packageIds: package not found');
      await repo.setAddonPackages(id, unique);
      await priceChanged();
    },
    async deleteAddon(id: string) {
      if (!(await repo.deleteAddon(id))) throw notFound('Add-on');
      await priceChanged();
    },

    // ---------------------------------------------------------------- date limits
    dateBlocks: () => repo.dateBlocks(todayIST(clock.now())).then((blocks) => ({ blocks })),
    async setDateLimit(p: DateLimitInput) {
      const { tierId, date, reason, maxBookings, confirm } = p;
      if (!(await repo.exists('tiers', tierId))) throw notFound('Tier');
      if (!confirm) {
        // Lowering a day below what is already held or confirmed: say so before doing it.
        const load = await repo.tierLoad(tierId, { from: date, to: date }, clock.now());
        const taken = load.taken.get(date) ?? 0;
        if (taken > dayCapacity(load.teams, maxBookings))
          throw new ApiError(
            409,
            PACKAGES_CAPACITY_BELOW_BOOKED,
            `${taken} booking${taken === 1 ? ' is' : 's are'} already held or confirmed on that date.`,
            { dates: [date] },
          );
      }
      await repo.upsertDateBlock(nanoid(), tierId, date, reason, maxBookings);
    },
    async deleteDateBlock(id: string) {
      if (!(await repo.deleteDateBlock(id))) throw notFound('Date block');
    },

    // ---------------------------------------------------------------- pricing settings
    async pricingSettings() {
      const [s, inProgress] = await Promise.all([repo.pricingSettings(), repo.bookingsInProgress()]);
      return {
        minLeadDays: s.minLeadDays,
        maxHorizonMonths: s.maxHorizonMonths,
        travelZones: s.travelZones,
        advanceMode: s.advance.mode,
        advanceValue: s.advance.value,
        priceVersion: s.priceVersion,
        bookingsInProgress: inProgress,
      };
    },
    async savePricingSettings(p: PricingSettingsInput) {
      const names = p.travelZones.map((z) => z.name.toLowerCase());
      if (new Set(names).size !== names.length) throw invalid('travelZones: each zone needs its own name');
      const before = await repo.pricingSettings();
      const priceChanged =
        before.advance.mode !== p.advanceMode ||
        before.advance.value !== p.advanceValue ||
        JSON.stringify(before.travelZones) !== JSON.stringify(p.travelZones);
      await repo.savePricingSettings(
        {
          minLeadDays: p.minLeadDays,
          maxHorizonMonths: p.maxHorizonMonths,
          travelZones: p.travelZones,
          advance: { mode: p.advanceMode, value: p.advanceValue },
        },
        priceChanged,
      );
      await changed();
      return { ok: true, priceChanged };
    },

    // ---------------------------------------------------------------- live (never cached)
    async prices() {
      const [settings, packages, addons] = await Promise.all([
        repo.pricingSettings(),
        repo.visiblePackages(),
        repo.visibleAddonPrices(),
      ]);
      return {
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
      };
    },
    /** The dates that can be booked right now (lead days and horizon), for checks made by other modules. */
    async bookingWindow() {
      const s = await repo.pricingSettings();
      return bookingWindow(todayIST(clock.now()), s.minLeadDays, s.maxHorizonMonths);
    },
    async availability(q: { package: string; from: string; to: string }) {
      const dates = q.from <= q.to ? dayRange(q.from, q.to) : [];
      if (!dates.length) throw invalid('from must not be after to');
      if (dates.length > MAX_AVAILABILITY_DAYS)
        throw new ApiError(
          400,
          PACKAGES_RANGE_TOO_LONG,
          `Ask for at most ${MAX_AVAILABILITY_DAYS} days at a time`,
        );
      const pkg = await repo.visiblePackage(q.package);
      if (!pkg) throw notFound('Package');
      const now = clock.now();
      const settings = await repo.pricingSettings();
      const window = bookingWindow(todayIST(now), settings.minLeadDays, settings.maxHorizonMonths);
      const load = await repo.tierLoad(pkg.tierId, { from: q.from, to: q.to }, now);
      // Dates outside the booking window are never free.
      const rows = availability(dates, load).map((r) => (inWindow(r.date, window) ? r : { ...r, free: 0 }));
      return { dates: rows, window };
    },
    async estimate(body: EstimateSelection) {
      const { priced, settings } = await price(body, false);
      return { ...priced.estimate, priceVersion: settings.priceVersion };
    },
    /**
     * The same price as `estimate`, with what a booking freezes. `admin` lets the owner book any package (even a
     * hidden one) on any date: the booking window protects customers, not the owner.
     */
    async quote(body: EstimateSelection, options: { admin?: boolean } = {}): Promise<BookingQuote> {
      const { priced, settings } = await price(body, options.admin === true);
      return { ...priced, priceVersion: settings.priceVersion };
    },

    // ---------------------------------------------------------------- public (for the static build)
    /** Packages for the static /packages page. The page replaces its prices from /api/prices after load. */
    async publicPackages() {
      const [settings, packages, addons, links] = await Promise.all([
        repo.pricingSettings(),
        repo.visiblePackages(),
        repo.publicAddons(),
        repo.allLinks(),
      ]);
      const linked = new Map<string, Set<string>>();
      for (const l of links) linked.set(l.addonId, (linked.get(l.addonId) ?? new Set()).add(l.packageId));
      return {
        packages: packages.map((p) => ({
          id: p.id,
          name: p.name,
          category: { slug: p.categorySlug, name: p.categoryName },
          basePrice: p.basePrice,
          extraDayPrice: p.extraDayPrice,
          extraHourPrice: p.extraHourPrice,
          includedHours: p.includedHours,
          inclusions: p.inclusions,
          addonIds: addons.filter((a) => !linked.has(a.id) || linked.get(a.id)!.has(p.id)).map((a) => a.id),
        })),
        addons,
        travelZones: settings.travelZones,
        advance: settings.advance,
        minLeadDays: settings.minLeadDays,
        maxHorizonMonths: settings.maxHorizonMonths,
        priceVersion: settings.priceVersion,
      };
    },
  };

  function packageRow(p: PackageInput) {
    const [advanceMode, advanceValue] = advancePair(p.advanceMode, p.advanceValue);
    return {
      categoryId: p.categoryId,
      tierId: p.tierId,
      name: p.name,
      basePrice: p.basePrice,
      extraDayPrice: p.extraDayPrice,
      extraHourPrice: p.extraHourPrice,
      includedHours: p.includedHours,
      photosIncluded: p.photosIncluded ?? null,
      inclusions: p.inclusions,
      advanceMode,
      advanceValue,
      visible: flag(p.visible),
    };
  }
  function addonRow(p: AddonInput) {
    return {
      name: p.name,
      description: p.description,
      pricingType: p.pricingType,
      unitPrice: p.unitPrice,
      visible: flag(p.visible),
    };
  }
}
export type PackagesService = ReturnType<typeof createPackagesService>;
