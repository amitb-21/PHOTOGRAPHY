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
