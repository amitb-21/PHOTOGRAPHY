import { galleryCharge } from '@studio/booking-core';
import {
  GALLERY_MAX_PHOTOS,
  type GalleryCreateBody,
  type GalleryPrintsBody,
  type GallerySettingsBody,
} from '@studio/shared';
import { nanoid } from 'nanoid';
import { ApiError } from '../../lib/http';
import type { DomainEvents, EventBus } from '../events';
import type { Billing } from './billing';
import type { Mailer } from '../../lib/email';
import { STORAGE_TOTAL, type StorageUsage } from '../../lib/storageUsage';
import type { GalleryCleanup } from './cleanup';
import { galleryReady, photosReady } from './mails';
import type { GalleriesRepository, GalleryRow } from './repository';
import type { GalleryStorage } from './storage';

type Upload = { body: ReadableStream<Uint8Array> | null; length: string | undefined };

/** Photos exist only once the shoot is on: a gallery is for a confirmed or completed booking. */
const GALLERY_BOOKINGS = ['confirmed', 'completed'];

export function createGalleriesService(deps: {
  repo: GalleriesRepository;
  seal: (pin: string) => Promise<string>;
  unseal: (sealed: string) => Promise<string | null>;
  siteUrl: string;
  mediaBase: string;
  storage: GalleryStorage;
  mailer: Mailer;
  billing: Billing;
  usage: StorageUsage;
  cleanup: GalleryCleanup;
  events: EventBus<DomainEvents>;
  now?: () => Date;
}) {
  const { repo, seal, unseal, siteUrl, storage, mailer, now = () => new Date() } = deps;

  const linkOf = (id: string) => `${siteUrl}/gallery/?g=${id}`;

  /** A lock that has run out is no lock. */
  const stillLocked = (until: number | null) => (until && until > now().getTime() ? until : null);

  const view = async ({ pinEnc, pinVersion: _v, downloads, lockedUntil, ...g }: GalleryRow) => ({
    ...g,
    lockedUntil: stillLocked(lockedUntil),
    downloads: downloads === 1,
    link: linkOf(g.id),
    /** null when the secret was changed since: the owner then sets a new PIN. */
    pin: await unseal(pinEnc),
  });

  const found = async (id: string) => {
    const g = await repo.byId(id);
    if (!g) throw new ApiError(404, 'COMMON_NOT_FOUND', 'Gallery not found.');
    return g;
  };

  const open = (status: string) => {
    if (status === 'deleted') throw new ApiError(409, 'GALLERIES_DELETED', 'This gallery has been deleted.');
  };

  const slot = async (galleryId: string, photoId: string) => {
    const p = await repo.photo(galleryId, photoId);
    if (!p) throw new ApiError(404, 'COMMON_NOT_FOUND', 'Photo not found.');
    open(p.gallery);
    return p;
  };

  /**
   * After the owner changes the numbers of a sent selection: what is owed can only come DOWN by itself. A higher
   * charge is one the customer never saw, so it waits until they send again.
   */
  async function lowerCharge(id: string) {
    const g = await found(id);
    if (g.status !== 'submitted' || !g.extraCharged) return;
    const money = (await deps.billing.money(g.bookingId))!;
    if (!deps.billing.canCharge(money.status)) return;
    const charge = galleryCharge({
      picked: g.selected,
      limit: g.selectionLimit,
      pricePerExtra: g.extraPrice,
      charged: g.extraCharged,
      total: money.total,
      paid: Math.max(0, money.paid),
    });
    if (charge.total >= money.total) return;
    const reason = `Photo selection: the studio changed what is included (${g.selected} photos, ${charge.extra} extra)`;
    const moved = await repo.rebill(
      id,
      g.extraCharged,
      charge.charged,
      deps.billing.charge(money, charge.total, reason, now()),
    );
    if (moved)
      await deps.events.emit('gallery.submitted', {
        galleryId: id,
        bookingId: g.bookingId,
        picked: g.selected,
        extra: charge.extra,
        cost: charge.cost,
        added: charge.total - money.total,
        price: g.extraPrice,
        paid: money.paid,
        billed: true,
        byStudio: true,
      });
  }

  return {
    /**
     * One slot per file, asked for in batches. A path already uploaded says so (that is how an upload resumes and
     * duplicates are skipped); one that was started but not finished gets its old slot back.
     */
    async slots(galleryId: string, paths: string[]) {
      open((await found(galleryId)).status);
      await deps.usage.countGalleries();
      await deps.usage.refuseWhenFull();
      const byKey = new Map(paths.map((path) => [path.toLowerCase(), path]));
      const room = await repo.room(galleryId, [...byKey.keys()]);
      if (room.held + room.fresh > GALLERY_MAX_PHOTOS)
        throw new ApiError(409, 'GALLERIES_FULL', `A gallery holds at most ${GALLERY_MAX_PHOTOS} photos.`);
      const rows = await repo.slots(
        galleryId,
        [...byKey].map(([key, path]) => ({ id: nanoid(), path, key, object: nanoid(32) })), // 192 random bits
      );
      const have = new Map(rows.map((r) => [r.pathKey, r]));
      return {
        items: paths.map((path) => {
          const row = have.get(path.toLowerCase())!;
          return { path, id: row.id, uploaded: row.status === 'ready' };
        }),
      };
    },

    async putPreview(galleryId: string, photoId: string, file: Upload) {
      const p = await slot(galleryId, photoId);
      if (p.status !== 'ready') await storage.putPreview(p.objectKey, file.body, file.length);
      return { ok: true };
    },

    /** The thumbnail goes last: with both files there the photo is ready. Sending it again changes nothing. */
    async putThumb(
      galleryId: string,
      photoId: string,
      file: Upload,
      size: { width: number; height: number },
    ) {
      const p = await slot(galleryId, photoId);
      if (p.status === 'ready') return { ok: true };
      const preview = await storage.previewBytes(p.objectKey);
      if (preview === null)
        throw new ApiError(409, 'GALLERIES_PREVIEW_MISSING', 'Upload the larger copy first.');
      const thumb = await storage.putThumb(p.objectKey, file.body, file.length);
      await repo.ready(photoId, size.width, size.height, preview + thumb);
      return { ok: true };
    },

    /** The list leaves the PINs out: only one gallery's own screen shows its PIN. */
    async list(bookingId?: string, lockedOnly = false) {
      const rows = lockedOnly ? await repo.locked(now().getTime()) : await repo.list(bookingId);
      return {
        ...(bookingId ? { photosIncluded: await repo.packagePhotos(bookingId) } : {}),
        items: rows.map(
          ({ pinEnc: _p, pinVersion: _v, phone: _t, customerEmail: _e, downloads, lockedUntil, ...g }) => ({
            ...g,
            downloads: downloads === 1,
            lockedUntil: stillLocked(lockedUntil),
          }),
        ),
      };
    },

    async selection(id: string) {
      await found(id);
      return { mediaBase: deps.mediaBase, items: await repo.picks(id) };
    },

    async setPrints(id: string, body: GalleryPrintsBody) {
      await found(id);
      await repo.setPrints(id, body.ids, body.printSize, body.quantity);
      return { ok: true };
    },

    /** "Work done": the online photos go; names and picks stay. Deleting twice is harmless. */
    async remove(id: string) {
      await found(id);
      await deps.cleanup.remove(id);
      return view(await found(id));
    },

    /** Saves where the finished photos are and emails the customer. Saved even when the email cannot go. */
    async deliver(id: string, url: string) {
      const g = await found(id);
      await repo.deliver(id, url, now());
      if (!g.customerEmail) return { sentTo: null };
      const facts = {
        studio: await repo.studioName(),
        customerName: g.customerName,
        code: g.code,
        link: url,
      };
      try {
        await mailer.send({ to: g.customerEmail, ...photosReady(facts, url) });
      } catch (err) {
        console.error('mail "photos ready" failed:', err instanceof Error ? err.message : err);
        return { sentTo: null };
      }
      return { sentTo: g.customerEmail };
    },

    alerts: () => deps.cleanup.alerts(),

    /** Measures afresh: the owner is looking at the meter. */
    async storageUse() {
      return { used: await deps.usage.measure(), total: STORAGE_TOTAL };
    },

    async reopen(id: string) {
      await found(id);
      if (!(await repo.reopen(id, now())))
        throw new ApiError(409, 'GALLERIES_NOT_SENT', 'There is no sent selection to reopen.');
      return view(await found(id));
    },

    async unlockPins(id: string) {
      await found(id);
      await repo.clearLocks(id);
      return view(await found(id));
    },

    get: async (id: string) => view(await found(id)),

    /** Emails the link and PIN. The owner pressed the button, so a failure is said, not just logged. */
    async share(id: string) {
      const g = await found(id);
      open(g.status);
      if (!g.photos) throw new ApiError(409, 'GALLERIES_EMPTY', 'Upload the photos first.');
      if (!g.customerEmail)
        throw new ApiError(409, 'GALLERIES_NO_EMAIL', 'This booking has no email address. Use WhatsApp.');
      const pin = await unseal(g.pinEnc);
      if (pin === null) throw new ApiError(409, 'GALLERIES_NO_PIN', 'Set a new PIN in the settings first.');
      const mail = galleryReady(
        { studio: await repo.studioName(), customerName: g.customerName, code: g.code, link: linkOf(id) },
        { pin, selectionLimit: g.selectionLimit, extraPrice: g.extraPrice },
      );
      try {
        await mailer.send({ to: g.customerEmail, ...mail });
      } catch (err) {
        console.error('mail "gallery ready" failed:', err instanceof Error ? err.message : err);
        throw new ApiError(502, 'GALLERIES_EMAIL_FAILED', 'The email could not be sent. Use WhatsApp.');
      }
      return { sentTo: g.customerEmail };
    },

    async create(body: GalleryCreateBody) {
      const booking = await repo.booking(body.bookingId);
      if (!booking) throw new ApiError(404, 'COMMON_NOT_FOUND', 'Booking not found.');
      if (!GALLERY_BOOKINGS.includes(booking.status))
        throw new ApiError(
          409,
          'GALLERIES_BOOKING_NOT_READY',
          'A gallery needs a confirmed or completed booking.',
        );
      const id = nanoid();
      const made = await repo.insert({
        id,
        bookingId: body.bookingId,
        pinEnc: await seal(body.pin),
        selectionLimit: body.selectionLimit,
        extraPrice: body.selectionLimit === null ? 0 : body.extraPrice,
        downloads: body.downloads,
      });
      if (!made) throw new ApiError(409, 'GALLERIES_EXISTS', 'This booking already has a gallery.');
      return view(await found(id));
    },

    async update(id: string, body: GallerySettingsBody) {
      const g = await found(id);
      open(g.status);
      // a new PIN also ends the sessions made with the old one
      const samePin = (await unseal(g.pinEnc)) === body.pin;
      await repo.update({
        id,
        pinEnc: samePin ? g.pinEnc : await seal(body.pin),
        pinVersion: samePin ? g.pinVersion : g.pinVersion + 1,
        selectionLimit: body.selectionLimit,
        extraPrice: body.selectionLimit === null ? 0 : body.extraPrice,
        downloads: body.downloads,
        now: now(),
      });
      // a new PIN starts with a clean count
      if (!samePin) await repo.clearLocks(id);
      await lowerCharge(id);
      return view(await found(id));
    },
  };
}
