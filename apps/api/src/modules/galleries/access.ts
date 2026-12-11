/** The customer's way in: the PIN, then a pass for that one gallery. */
import { galleryCharge } from '@studio/booking-core';
import { ApiError } from '../../lib/http';
import type { AttemptGuard, Limiter } from '../../lib/ratelimit';
import type { Billing } from './billing';
import type { DomainEvents, EventBus } from '../events';
import type { GalleriesRepository } from './repository';
import { makePass, passIsGood, sameText } from './session';

/** As the admin sign-in: 10 wrong in 15 minutes from one address locks that address out of this gallery. */
export const PIN_TRIES = { max: 10, seconds: 900, lockSeconds: 900 } as const;
/** And whatever the addresses: a 6-digit PIN cannot be worked through. */
export const GALLERY_TRIES = { max: 50, seconds: 3600, lockSeconds: 3600 } as const;

const tooMany = (code: string, retryAfter: number, message: string) =>
  new ApiError(429, code, message, {}, { 'Retry-After': String(retryAfter) });

export function createGalleryAccess(deps: {
  repo: GalleriesRepository;
  unseal: (sealed: string) => Promise<string | null>;
  secret: () => string;
  hashIp: (ip: string) => Promise<string>;
  limiter: Limiter;
  byAddress: AttemptGuard;
  byGallery: AttemptGuard;
  saving: Limiter;
  mediaBase: string;
  billing: Billing;
  events: EventBus<DomainEvents>;
  now?: () => number;
}) {
  const { repo, unseal, secret, hashIp, limiter, byAddress, byGallery, saving, mediaBase } = deps;
  const { billing, events } = deps;
  const sent = () => new ApiError(409, 'GALLERIES_SUBMITTED', 'This selection has been sent and is locked.');
  const changed = () =>
    new ApiError(409, 'GALLERIES_CHANGED', 'Your selection or its price has changed. Please check it again.');
  const now = deps.now ?? Date.now;

  /** A deleted gallery looks like one that never was. */
  const live = async (id: string) => {
    const g = await repo.byId(id);
    if (!g || g.status === 'deleted') throw new ApiError(404, 'COMMON_NOT_FOUND', 'Gallery not found.');
    return g;
  };

  /** The gallery, when the pass is good for it. */
  const enter = async (id: string, pass: string | undefined) => {
    const g = await live(id);
    if (!(await passIsGood(secret(), pass, id, g.pinVersion, now())))
      throw new ApiError(401, 'GALLERIES_PIN_NEEDED', 'Enter the PIN to open this gallery.');
    return g;
  };

  return {
    async unlock(id: string, pin: string, ip: string) {
      const burst = await limiter.hit(ip);
      if (!burst.ok)
        throw tooMany('GALLERIES_RATE_LIMITED', burst.retryAfter, 'Too many tries. Wait a minute.');
      const g = await live(id);
      const address = `${id}:${await hashIp(ip)}`;
      const locked = Math.max(await byAddress.lockedFor(address), await byGallery.lockedFor(id));
      if (locked)
        throw tooMany(
          'GALLERIES_LOCKED',
          locked,
          `Too many wrong PINs. Try again in ${Math.ceil(locked / 60)} minutes.`,
        );
      const right = await unseal(g.pinEnc);
      if (right === null || !sameText(right, pin)) {
        await byAddress.fail(address);
        await byGallery.fail(id);
        throw new ApiError(401, 'GALLERIES_WRONG_PIN', 'That PIN is not right.');
      }
      return makePass(secret(), id, g.pinVersion, now());
    },

    /** What the customer sees, as the JSON text to send: the photo list is already JSON. */
    async view(id: string, pass: string | undefined) {
      const g = await enter(id, pass);
      const head = JSON.stringify({
        customerName: g.customerName,
        status: g.status,
        selectionLimit: g.selectionLimit,
        extraPrice: g.extraPrice,
        downloads: g.downloads === 1,
        submittedAt: g.submittedAt,
        charged: g.extraCharged,
        mediaBase,
      });
      return `${head.slice(0, -1)},"photos":${await repo.photosJson(id)}}`;
    },

    async save(id: string, pass: string | undefined, add: string[], remove: string[], ip: string) {
      const g = await enter(id, pass);
      const rl = await saving.hit(`${id}:${ip}`);
      if (!rl.ok)
        throw tooMany('GALLERIES_RATE_LIMITED', rl.retryAfter, 'Saving too fast. It will carry on.');
      if (g.status !== 'open') throw sent();
      return { selected: await repo.select(id, add, remove) };
    },

    /**
     * Sends the selection: the gallery locks and the extra photos go on the booking's total, in one transaction.
     * A resubmit after reopening moves the total by the difference only (DECISIONS #43).
     */
    async submit(id: string, pass: string | undefined, ids: string[], cost: number, ip: string) {
      const g = await enter(id, pass);
      const rl = await saving.hit(`${id}:${ip}`);
      if (!rl.ok) throw tooMany('GALLERIES_RATE_LIMITED', rl.retryAfter, 'Too many tries. Wait a minute.');
      if (g.status !== 'open') throw sent();
      const picks = [...new Set(ids)];
      const money = (await billing.money(g.bookingId))!;
      const charge = galleryCharge({
        picked: picks.length,
        limit: g.selectionLimit,
        pricePerExtra: g.extraPrice,
        charged: g.extraCharged,
        total: money.total,
        paid: Math.max(0, money.paid),
      });
      if (charge.cost !== cost) throw changed();
      const billed = billing.canCharge(money.status);
      const added = billed ? charge.total - money.total : 0;
      const at = new Date(now());
      const done = await repo.submit(
        {
          id,
          ids: picks,
          selectionLimit: g.selectionLimit,
          extraPrice: g.extraPrice,
          chargedBefore: g.extraCharged,
          charged: billed ? charge.charged : g.extraCharged,
          total: money.total,
          now: at,
        },
        added
          ? billing.charge(
              money,
              charge.total,
              `Photo selection: ${picks.length} photos, ${charge.extra} extra`,
              at,
            )
          : [],
      );
      if (!done) throw (await live(id)).status === 'open' ? changed() : sent();
      await events.emit('gallery.submitted', {
        galleryId: id,
        bookingId: g.bookingId,
        picked: picks.length,
        extra: charge.extra,
        cost: charge.cost,
        added,
        price: g.extraPrice,
        paid: money.paid,
        billed,
        byStudio: false,
      });
      return { ok: true };
    },
  };
}
export type GalleryAccess = ReturnType<typeof createGalleryAccess>;
