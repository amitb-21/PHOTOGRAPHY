import { assertPaise, percentOf } from './money';

/**
 * The estimate. Every amount is integer paise (CLAUDE.md rule 3). The API recomputes this on the server;
 * a client total is never trusted (SPEC §3).
 *
 *  - Package base price covers the FIRST event day and the package's included hours on it.
 *  - Each further event day (distinct date) adds the package's extraDayPrice.
 *  - Hours are per event day: each hour beyond includedHours costs extraHourPrice, on every day.
 *  - Add-ons: flat = once; per_unit = unit x qty; per_hour = unit x hours x days; per_day = unit x days.
 *  - Travel: a zone with a price adds it; a zone with price null is "quoted by the studio" and adds nothing,
 *    and the estimate says so (travelQuoted) so the total is shown as "+ travel", never as a final figure.
 */
export type PricingType = 'flat' | 'per_hour' | 'per_unit' | 'per_day';
export const PRICING_TYPES: readonly PricingType[] = ['flat', 'per_hour', 'per_unit', 'per_day'];
export type AdvanceMode = 'percent' | 'fixed';

export interface PricePackage {
  basePrice: number;
  extraDayPrice: number;
  extraHourPrice: number;
  includedHours: number;
  advanceMode?: AdvanceMode | null;
  advanceValue?: number | null;
}
export interface PriceAddon {
  id: string;
  name: string;
  pricingType: PricingType;
  unitPrice: number;
}
export interface TravelZone {
  name: string;
  /** Paise, or null when the studio quotes this zone by hand. */
  price: number | null;
}
export interface Advance {
  mode: AdvanceMode;
  value: number;
}
export interface EstimateInput {
  /** Distinct event dates (callers dedupe; the same date twice is one team day). */
  dates: string[];
  /** Hours per event day. Below the included hours counts as the included hours. */
  hours: number;
  addons: { id: string; qty: number }[];
  travelZone?: string | null;
}
export interface EstimateLine {
  key: string;
  label: string;
  detail: string;
  amount: number;
}
export interface Estimate {
  lines: EstimateLine[];
  total: number;
  advanceDue: number;
  days: number;
  hours: number;
  extraHours: number;
  travelQuoted: boolean;
}

export class EstimateError extends Error {
  constructor(
    readonly code: 'no_days' | 'unknown_addon' | 'bad_qty' | 'unknown_zone' | 'bad_hours',
    message: string,
  ) {
    super(message);
  }
}

const times = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

export function advanceFor(
  total: number,
  pkg: Pick<PricePackage, 'advanceMode' | 'advanceValue'>,
  site: Advance,
) {
  const a: Advance =
    pkg.advanceMode && pkg.advanceValue != null ? { mode: pkg.advanceMode, value: pkg.advanceValue } : site;
  if (a.mode === 'fixed') return Math.min(total, Math.max(0, a.value));
  return percentOf(total, Math.min(100, Math.max(0, a.value)));
}

export function estimate(
  pkg: PricePackage,
  addons: PriceAddon[],
  zones: TravelZone[],
  advance: Advance,
  input: EstimateInput,
): Estimate {
  const days = new Set(input.dates).size;
  if (days < 1) throw new EstimateError('no_days', 'Pick at least one event day');
  if (!Number.isInteger(input.hours) || input.hours < 1 || input.hours > 24)
    throw new EstimateError('bad_hours', 'Hours per day must be a whole number from 1 to 24');
  const hours = Math.max(input.hours, pkg.includedHours);
  const extraHours = hours - pkg.includedHours;

  const lines: EstimateLine[] = [
    {
      key: 'package',
      label: 'Package',
      detail: `First day, ${times(pkg.includedHours, 'hour')} included`,
      amount: pkg.basePrice,
    },
  ];
  if (days > 1 && pkg.extraDayPrice > 0) {
    lines.push({
      key: 'days',
      label: 'More event days',
      detail: `${times(days - 1, 'day')} at the day rate`,
      amount: (days - 1) * pkg.extraDayPrice,
    });
  }
  if (extraHours > 0 && pkg.extraHourPrice > 0) {
    lines.push({
      key: 'hours',
      label: 'Extra hours',
      detail: `${times(extraHours, 'hour')} a day, ${times(days, 'day')}`,
      amount: extraHours * days * pkg.extraHourPrice,
    });
  }

  const seen = new Set<string>();
  for (const pick of input.addons) {
    if (seen.has(pick.id)) throw new EstimateError('bad_qty', 'An add-on was listed twice');
    seen.add(pick.id);
    const a = addons.find((x) => x.id === pick.id);
    if (!a) throw new EstimateError('unknown_addon', 'That add-on is not offered with this package');
    if (!Number.isInteger(pick.qty) || pick.qty < 1 || pick.qty > 99)
      throw new EstimateError('bad_qty', 'Quantity must be a whole number from 1 to 99');
    if (pick.qty !== 1 && a.pricingType !== 'per_unit')
      throw new EstimateError('bad_qty', `${a.name} is not priced per unit`);
    if (a.pricingType === 'flat') {
      lines.push({ key: `addon:${a.id}`, label: a.name, detail: 'Once', amount: a.unitPrice });
    } else if (a.pricingType === 'per_unit') {
      lines.push({
        key: `addon:${a.id}`,
        label: a.name,
        detail: `${pick.qty} ×`,
        amount: a.unitPrice * pick.qty,
      });
    } else if (a.pricingType === 'per_hour') {
      lines.push({
        key: `addon:${a.id}`,
        label: a.name,
        detail: `${times(hours, 'hour')} a day, ${times(days, 'day')}`,
        amount: a.unitPrice * hours * days,
      });
    } else {
      lines.push({
        key: `addon:${a.id}`,
        label: a.name,
        detail: times(days, 'day'),
        amount: a.unitPrice * days,
      });
    }
  }

  let travelQuoted = false;
  if (input.travelZone) {
    const z = zones.find((x) => x.name === input.travelZone);
    if (!z) throw new EstimateError('unknown_zone', 'Choose one of the travel zones');
    if (z.price === null) {
      travelQuoted = true;
      lines.push({ key: 'travel', label: 'Travel', detail: 'Quoted by the studio', amount: 0 });
    } else if (z.price > 0) {
      lines.push({ key: 'travel', label: 'Travel', detail: z.name, amount: z.price });
    }
  }

  const total = lines.reduce((sum, l) => sum + assertPaise(l.amount), 0);
  return {
    lines,
    total,
    advanceDue: advanceFor(total, pkg, advance),
    days,
    hours,
    extraHours,
    travelQuoted,
  };
}
