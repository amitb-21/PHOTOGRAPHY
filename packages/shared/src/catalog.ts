import { z } from 'zod';
import { isDay } from '@studio/booking-core';
import { id } from './schemas';

/** Phase 2 request shapes (docs/API.md). Money is integer paise. */
const name = (max: number) => z.string().trim().min(1, 'required').max(max);
const paise = z.number().int().min(0).max(10_000_000_000);
const day = z.string().refine(isDay, 'must be a real YYYY-MM-DD day');

export const tierInput = z.object({ name: name(60) });
export const teamInput = z.object({
  tierId: id,
  name: name(60),
  active: z.boolean().default(true),
  /** Sent again after the warning about dates that would be over capacity. */
  confirm: z.boolean().default(false),
});

export const packageInput = z.object({
  categoryId: id,
  tierId: id,
  name: name(80),
  basePrice: paise,
  extraDayPrice: paise.default(0),
  extraHourPrice: paise.default(0),
  includedHours: z.number().int().min(1).max(24),
  photosIncluded: z.number().int().min(1).max(5000).nullish(),
  inclusions: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  advanceMode: z.enum(['percent', 'fixed']).nullish(),
  advanceValue: z.number().int().min(0).max(10_000_000_000).nullish(),
  visible: z.boolean().default(true),
});

export const addonInput = z.object({
  name: name(80),
  description: z.string().trim().max(200).default(''),
  pricingType: z.enum(['flat', 'per_hour', 'per_unit', 'per_day']),
  unitPrice: paise,
  visible: z.boolean().default(true),
  /** Packages that offer it. Empty = offered with every package. */
  packageIds: z.array(id).max(100).default([]),
});

export const dateLimitInput = z.object({
  tierId: id,
  date: day,
  reason: z.string().trim().max(120).default(''),
  /** null closes the tier that day; a number caps bookings for that day. */
  maxBookings: z.number().int().min(0).max(50).nullable().default(null),
  confirm: z.boolean().default(false),
});

export const travelZoneSchema = z.object({ name: name(60), price: paise.nullable() });
export const pricingSettingsInput = z.object({
  minLeadDays: z.number().int().min(0).max(365),
  maxHorizonMonths: z.number().int().min(1).max(36),
  travelZones: z.array(travelZoneSchema).max(12),
  advanceMode: z.enum(['percent', 'fixed']),
  advanceValue: z.number().int().min(0).max(10_000_000_000),
});

export const MAX_EVENT_DAYS = 10;
export const estimateBody = z.object({
  packageId: id,
  days: z
    .array(z.object({ date: day, label: z.string().trim().max(40).default('') }))
    .min(1, 'pick at least one day')
    .max(MAX_EVENT_DAYS * 2),
  hours: z.number().int().min(1).max(24),
  addons: z
    .array(z.object({ id, qty: z.number().int().min(1).max(99).default(1) }))
    .max(30)
    .default([]),
  travelZone: z.string().trim().max(60).nullish(),
});

export const availabilityQuery = z.object({
  package: id,
  from: day,
  to: day,
});
export const MAX_AVAILABILITY_DAYS = 120;

export type TierInput = z.infer<typeof tierInput>;
export type TeamInput = z.infer<typeof teamInput>;
export type PackageInput = z.infer<typeof packageInput>;
export type AddonInput = z.infer<typeof addonInput>;
export type DateLimitInput = z.infer<typeof dateLimitInput>;
export type PricingSettingsInput = z.infer<typeof pricingSettingsInput>;
export type EstimateBody = z.infer<typeof estimateBody>;
