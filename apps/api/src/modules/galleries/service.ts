import type { GalleryCreateBody, GallerySettingsBody } from '@studio/shared';
import { nanoid } from 'nanoid';
import { ApiError } from '../../lib/http';
import type { GalleriesRepository, GalleryRow } from './repository';

/** Photos exist only once the shoot is on: a gallery is for a confirmed or completed booking. */
const GALLERY_BOOKINGS = ['confirmed', 'completed'];

export function createGalleriesService(deps: {
  repo: GalleriesRepository;
  seal: (pin: string) => Promise<string>;
  unseal: (sealed: string) => Promise<string | null>;
  siteUrl: string;
  now?: () => Date;
}) {
  const { repo, seal, unseal, siteUrl, now = () => new Date() } = deps;

  const view = async ({ pinEnc, pinVersion: _v, downloads, ...g }: GalleryRow) => ({
    ...g,
    downloads: downloads === 1,
    link: `${siteUrl}/gallery/?g=${g.id}`,
    /** null when the secret was changed since: the owner then sets a new PIN. */
    pin: await unseal(pinEnc),
  });

  const found = async (id: string) => {
    const g = await repo.byId(id);
    if (!g) throw new ApiError(404, 'COMMON_NOT_FOUND', 'Gallery not found.');
    return g;
  };

  return {
    /** The list leaves the PINs out: only one gallery's own screen shows its PIN. */
    async list(bookingId?: string) {
      const rows = await repo.list(bookingId);
      return {
        items: rows.map(({ pinEnc: _p, pinVersion: _v, downloads, ...g }) => ({
          ...g,
          downloads: downloads === 1,
        })),
      };
    },

    get: async (id: string) => view(await found(id)),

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
      if (g.status === 'deleted')
        throw new ApiError(409, 'GALLERIES_DELETED', 'This gallery has been deleted.');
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
      return view(await found(id));
    },
  };
}
