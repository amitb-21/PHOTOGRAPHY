/**
 * Photo selection (SPEC 8): the gallery's states and what picking more than the included number costs.
 * Money is integer paise.
 */
import { assertPaise } from './money';

/** `open`: the customer may pick. `submitted`: locked until the owner reopens it. `deleted`: previews are gone. */
export const GALLERY_STATUSES = ['open', 'submitted', 'deleted'] as const;
export type GalleryStatus = (typeof GALLERY_STATUSES)[number];
export type GalleryAction = 'submit' | 'reopen' | 'delete';

const MOVES: Record<GalleryStatus, Partial<Record<GalleryAction, GalleryStatus>>> = {
  open: { submit: 'submitted', delete: 'deleted' },
  submitted: { reopen: 'open', delete: 'deleted' },
  deleted: {},
};

/** The status after an action, or null when the action is not allowed from here. */
export const galleryTransition = (from: GalleryStatus, action: GalleryAction): GalleryStatus | null =>
  MOVES[from][action] ?? null;

/** Photos beyond the included number. `limit` null means unlimited. */
export function extraPhotos(picked: number, limit: number | null): number {
  if (!Number.isInteger(picked) || picked < 0) throw new RangeError('picked must be a count');
  return limit === null ? 0 : Math.max(0, picked - limit);
}

export const extraCost = (picked: number, limit: number | null, pricePerExtra: number): number => {
  assertPaise(pricePerExtra);
  return extraPhotos(picked, limit) * pricePerExtra;
};

/**
 * What a submit does to the booking. A booking carries ONE extra-photo charge per gallery (`charged`, already in its
 * total). Submitting again moves the total by the difference, never below what has been paid (DECISIONS #43).
 */
export function galleryCharge(input: {
  picked: number;
  limit: number | null;
  pricePerExtra: number;
  charged: number;
  total: number;
  paid: number;
}): { extra: number; cost: number; total: number; charged: number } {
  const { picked, limit, pricePerExtra, charged, total, paid } = input;
  [charged, total, paid].forEach(assertPaise);
  const cost = extraCost(picked, limit, pricePerExtra);
  const wanted = total + cost - charged;
  const next = wanted >= total ? wanted : Math.max(wanted, Math.min(paid, total));
  return {
    extra: extraPhotos(picked, limit),
    cost,
    total: next,
    charged: Math.max(0, charged + next - total),
  };
}
