import { GALLERY_MAX_PHOTOS, type GalleryCreateBody, type GallerySettingsBody } from '@studio/shared';
import { nanoid } from 'nanoid';
import { ApiError } from '../../lib/http';
import type { Mailer } from '../../lib/email';
import { galleryReady } from './mails';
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
  storage: GalleryStorage;
  mailer: Mailer;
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

  return {
    /**
     * One slot per file, asked for in batches. A path already uploaded says so (that is how an upload resumes and
     * duplicates are skipped); one that was started but not finished gets its old slot back.
     */
    async slots(galleryId: string, paths: string[]) {
      open((await found(galleryId)).status);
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
        items: rows.map(
          ({ pinEnc: _p, pinVersion: _v, phone: _t, customerEmail: _e, downloads, lockedUntil, ...g }) => ({
            ...g,
            downloads: downloads === 1,
            lockedUntil: stillLocked(lockedUntil),
          }),
        ),
      };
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
      return view(await found(id));
    },
  };
}
