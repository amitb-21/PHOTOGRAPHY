import { z } from 'zod';
import { chapterSchema } from './schemas';

/** Shapes of GET /api/public/* responses (docs/API.md). Used by the Astro build to validate what it receives. */

export const publicPhotoSchema = z.object({
  id: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  alt: z.string(),
  src: z.string(),
  srcset: z.string(),
  focalX: z.number(),
  focalY: z.number(),
  chapter: chapterSchema.nullable(),
});

export const publicSiteSchema = z.object({
  studioName: z.string(),
  tagline: z.string(),
  address: z.string(),
  phone: z.string(),
  email: z.string(),
  whatsapp: z.string(),
  instagram: z.string(),
  aboutTitle: z.string(),
  aboutBody: z.string(),
  mapsUrl: z.string(),
  aboutPhoto: publicPhotoSchema.nullable(),
  mediaBase: z.string(),
});

export const publicCategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  storyCount: z.number().int(),
  /** The owner's chosen photo for the category, or null. */
  cover: publicPhotoSchema.nullable(),
});

export const publicStorySchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  venue: z.string().nullable(),
  eventDate: z.string().nullable(),
  description: z.string().nullable(),
  featured: z.boolean(),
  category: z.object({ slug: z.string(), name: z.string() }),
  photoCount: z.number().int(),
  cover: publicPhotoSchema.nullable(),
});

export const publicVideoSchema = z.object({
  id: z.string(),
  provider: z.enum(['youtube', 'vimeo']),
  url: z.string(),
  title: z.string(),
  storySlug: z.string().nullable().optional(),
});

export const publicStoryDetailSchema = publicStorySchema.extend({
  photos: z.array(publicPhotoSchema),
  videos: z.array(publicVideoSchema.omit({ storySlug: true })),
});

export const publicTestimonialSchema = z.object({
  id: z.string(),
  name: z.string(),
  text: z.string(),
  eventType: z.string().nullable(),
});

export const categoriesResponse = z.object({ categories: z.array(publicCategorySchema) });
export const storiesResponse = z.object({ stories: z.array(publicStorySchema) });
export const testimonialsResponse = z.object({ testimonials: z.array(publicTestimonialSchema) });
export const videosResponse = z.object({ videos: z.array(publicVideoSchema) });

export type PublicPhoto = z.infer<typeof publicPhotoSchema>;
export type PublicSite = z.infer<typeof publicSiteSchema>;
export type PublicCategory = z.infer<typeof publicCategorySchema>;
export type PublicStory = z.infer<typeof publicStorySchema>;
export type PublicStoryDetail = z.infer<typeof publicStoryDetailSchema>;
export type PublicVideo = z.infer<typeof publicVideoSchema>;
export type PublicTestimonial = z.infer<typeof publicTestimonialSchema>;

// ---- packages (build-time list for /packages; live prices come from /api/prices)
export const publicPackageSchema = z.object({
  id: z.string(),
  name: z.string(),
  category: z.object({ slug: z.string(), name: z.string() }),
  basePrice: z.number().int(),
  extraDayPrice: z.number().int(),
  extraHourPrice: z.number().int(),
  includedHours: z.number().int(),
  inclusions: z.array(z.string()),
  addonIds: z.array(z.string()),
});
export const publicAddonSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  pricingType: z.enum(['flat', 'per_hour', 'per_unit', 'per_day']),
  unitPrice: z.number().int(),
});
export const publicPackagesResponse = z.object({
  packages: z.array(publicPackageSchema),
  addons: z.array(publicAddonSchema),
  travelZones: z.array(z.object({ name: z.string(), price: z.number().int().nullable() })),
  advance: z.object({ mode: z.enum(['percent', 'fixed']), value: z.number().int() }),
  minLeadDays: z.number().int(),
  maxHorizonMonths: z.number().int(),
  priceVersion: z.number().int(),
});
export type PublicPackage = z.infer<typeof publicPackageSchema>;
export type PublicAddon = z.infer<typeof publicAddonSchema>;
export type PublicPackages = z.infer<typeof publicPackagesResponse>;
