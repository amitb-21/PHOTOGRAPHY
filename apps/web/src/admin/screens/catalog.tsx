import { rupeesToPaise } from '@studio/booking-core';
import { Link, useLocation } from 'wouter';
import { api } from '../api';

// ---------------------------------------------------------------- shapes of the admin API (docs/API.md)
export type Tier = { id: string; name: string; activeTeams: number; packageCount: number };
export type Team = { id: string; tierId: string; name: string; active: boolean };
export type Pkg = {
  id: string;
  categoryId: string;
  tierId: string;
  name: string;
  basePrice: number;
  extraDayPrice: number;
  extraHourPrice: number;
  includedHours: number;
  photosIncluded: number | null;
  inclusions: string[];
  advanceMode: 'percent' | 'fixed' | null;
  advanceValue: number | null;
  visible: boolean;
};
export type Addon = {
  id: string;
  name: string;
  description: string;
  pricingType: 'flat' | 'per_hour' | 'per_unit' | 'per_day';
  unitPrice: number;
  visible: boolean;
  packageIds: string[];
};
export type Block = { id: string; tierId: string; date: string; reason: string; maxBookings: number | null };
export type Rules = {
  minLeadDays: number;
  maxHorizonMonths: number;
  travelZones: { name: string; price: number | null }[];
  advanceMode: 'percent' | 'fixed';
  advanceValue: number;
  priceVersion: number;
  bookingsInProgress: number;
};

export const getTiers = () => api<{ tiers: Tier[] }>('GET', '/tiers').then((r) => r.tiers);
export const getTeams = () => api<{ teams: Team[] }>('GET', '/teams').then((r) => r.teams);
export const getPackages = () => api<{ packages: Pkg[] }>('GET', '/packages').then((r) => r.packages);
export const getAddons = () => api<{ addons: Addon[] }>('GET', '/addons').then((r) => r.addons);
export const getBlocks = () => api<{ blocks: Block[] }>('GET', '/date-blocks').then((r) => r.blocks);
export const getRules = () => api<Rules>('GET', '/pricing-settings');

/** What the studio starts with (SPEC §3, DECISIONS.md). The owner can go back to these in one tap. */
export const DEFAULT_RULES = {
  minLeadDays: 7,
  maxHorizonMonths: 18,
  advanceMode: 'percent' as const,
  advanceValue: 25,
};

// ---------------------------------------------------------------- money typed in rupees, stored in paise
export const toRupeeText = (paise: number) =>
  paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
export function toPaise(text: string): number | null {
  try {
    return rupeesToPaise(text);
  } catch {
    return null;
  }
}

export const PRICING_LABEL = {
  flat: 'A fixed price, once',
  per_unit: 'A price for each one (for example album pages)',
  per_hour: 'A price per hour, for every day',
  per_day: 'A price per event day',
} as const;

const SECTIONS = [
  { href: '/packages', label: 'Packages' },
  { href: '/addons', label: 'Add-ons' },
  { href: '/teams', label: 'Teams' },
  { href: '/dates', label: 'Dates' },
  { href: '/pricing', label: 'Rules' },
];

/** Packages, add-ons, teams, dates and rules are five screens of one job: what the studio sells and when. */
export function PricingNav() {
  const [location] = useLocation();
  return (
    <nav className="a-subnav" aria-label="Packages and availability">
      {SECTIONS.map((s) => (
        <Link key={s.href} href={s.href} aria-current={location === s.href ? 'page' : undefined}>
          {s.label}
        </Link>
      ))}
    </nav>
  );
}
