import type { Estimate } from '@studio/booking-core';

/** What the estimator hands on when the customer chooses to continue (Phase 3's /book starts from this). */
export interface Selection {
  packageId: string;
  days: { date: string; label: string }[];
  hours: number;
  addons: { id: string; qty: number }[];
  travelZone: string | null;
  estimate: Estimate & { priceVersion: number };
}

export const EVENT_LABELS = [
  'Haldi',
  'Mehendi',
  'Sangeet',
  'Wedding',
  'Reception',
  'Engagement',
  'Pre-wedding',
  'Other',
] as const;

/** Where a chosen estimate waits until the booking page exists. */
export const SELECTION_KEY = 'studio-estimate';
