import { z } from 'zod';

export const galleryPin = z.string().regex(/^\d{6}$/, 'The PIN is 6 digits');

const settings = {
  pin: galleryPin,
  /** How many photos the package includes; null = any number. */
  selectionLimit: z.number().int().min(1).max(20_000).nullable(),
  /** Paise for each photo over the limit; 0 = no charge. */
  extraPrice: z.number().int().min(0).max(10_000_000),
  downloads: z.boolean(),
};

export const galleryCreateBody = z.object({ bookingId: z.string().min(1).max(40), ...settings });
export type GalleryCreateBody = z.infer<typeof galleryCreateBody>;

export const gallerySettingsBody = z.object(settings);
export type GallerySettingsBody = z.infer<typeof gallerySettingsBody>;

/** The stored copies of a gallery photo: long edge in pixels. */
export const GALLERY_PREVIEW = 2048;
export const GALLERY_THUMB = 400;
export const GALLERY_MAX_PHOTOS = 5000;

/** Folder and file name as the owner picked them: relative, and usable as a Windows path by the selection kit. */
export const galleryPath = z
  .string()
  .transform((p) => p.normalize('NFC').replace(/\\/g, '/'))
  .pipe(
    z
      .string()
      .min(1)
      .max(240)
      .refine(
        (p) =>
          p
            .split('/')
            .every((part) => part !== '' && !/^\.\.?$/.test(part) && !/[<>:"|?*\p{Cc}]|[. ]$/u.test(part)),
        'That file or folder name cannot be used',
      ),
  );

export const gallerySlotsBody = z.object({ paths: z.array(galleryPath).min(1).max(100) });

export const galleryThumbQuery = z.object({
  width: z.coerce.number().int().min(1).max(GALLERY_PREVIEW),
  height: z.coerce.number().int().min(1).max(GALLERY_PREVIEW),
});

export const galleryUnlockBody = z.object({ pin: galleryPin });

const photoIds = z.array(z.string().min(1).max(40)).max(500);
/** What changed since the last save. */
export const gallerySelectionsBody = z.object({ add: photoIds, remove: photoIds });
export type GallerySelectionsBody = z.infer<typeof gallerySelectionsBody>;

/** The picks the customer saw on the confirm screen, and the extra cost shown with them (paise). */
export const gallerySubmitBody = z.object({
  ids: z.array(z.string().min(1).max(40)).min(1).max(GALLERY_MAX_PHOTOS),
  cost: z.number().int().min(0),
});

/** A print size and number of copies for some of the picked photos. An empty size takes it off. */
export const galleryPrintsBody = z.object({
  ids: z.array(z.string().min(1).max(40)).min(1).max(GALLERY_MAX_PHOTOS),
  printSize: z
    .string()
    .trim()
    .max(20)
    .regex(/^[A-Za-z0-9 .×-]*$/, 'A size like 4x6 or A4'),
  quantity: z.number().int().min(1).max(99),
});
export type GalleryPrintsBody = z.infer<typeof galleryPrintsBody>;

/** Where the finished photos are (Google Drive or any other https link). */
export const galleryDeliverBody = z.object({
  url: z.url({ protocol: /^https$/, error: 'Paste the full link, starting with https://' }).max(500),
});
