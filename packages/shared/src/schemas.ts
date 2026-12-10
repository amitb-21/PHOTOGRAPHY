import { z } from 'zod';
import { isDay } from '@studio/booking-core';

/** nanoid default alphabet and length. Used for ids and for upload "photoBase" names. */
export const NANOID_RE = /^[A-Za-z0-9_-]{21}$/;
export const photoBase = z.string().regex(NANOID_RE, 'invalid id');
export const id = z.string().regex(NANOID_RE, 'invalid id');

export const UPLOAD_SIZES = [640, 960, 1280, 2048] as const;
export const uploadSize = z.coerce
  .number()
  .int()
  .refine(
    (n): n is (typeof UPLOAD_SIZES)[number] => (UPLOAD_SIZES as readonly number[]).includes(n),
    'size must be 640, 960, 1280 or 2048',
  );

const text = (max: number) => z.string().trim().max(max);
const requiredText = (max: number) => z.string().trim().min(1, 'required').max(max);
const day = z.string().refine(isDay, 'must be a real YYYY-MM-DD day');
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((u) => {
    try {
      return new URL(u).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'must be an https URL');

export const PASSWORD_MIN = 16;
export const password = z.string().min(PASSWORD_MIN, `at least ${PASSWORD_MIN} characters`).max(200);

// ---- auth
export const loginBody = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
});
export const resetRequestBody = z.object({ email: z.string().trim().toLowerCase().email().max(200) });
export const resetConfirmBody = z.object({ token: z.string().min(20).max(200), newPassword: password });

// ---- portfolio
export const categoryInput = z.object({
  name: requiredText(60),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(80)
    .optional(),
  visible: z.boolean().default(true),
  /** undefined leaves the cover as it is; null removes it. */
  coverPhotoId: id.nullish(),
});
export const storyInput = z.object({
  categoryId: id,
  title: requiredText(120),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(80)
    .optional(),
  venue: text(120).nullish(),
  eventDate: day.nullish(),
  description: text(4000).nullish(),
  coverPhotoId: id.nullish(),
  published: z.boolean().default(false),
  featured: z.boolean().default(false),
});
/** Step 1 of an upload: the server issues a slot (photos row, status 'pending') and returns its base id. */
export const pendingPhotoInput = z.object({ storyId: id.nullish() });
/** Step 3: after every size is uploaded, register dimensions and alt text; the photo becomes 'ready'. */
export const photoCompleteInput = z.object({
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
  alt: text(200).default(''),
});
/** The parts of a wedding a photo can belong to, in the order they happen. */
export const CHAPTERS = ['haldi', 'mehendi', 'sangeet', 'pheras', 'reception'] as const;
export const CHAPTER_NAMES: Record<(typeof CHAPTERS)[number], string> = {
  haldi: 'Haldi',
  mehendi: 'Mehendi',
  sangeet: 'Sangeet',
  pheras: 'Pheras',
  reception: 'Reception',
};
export const chapterSchema = z.enum(CHAPTERS);
export type Chapter = z.infer<typeof chapterSchema>;
const share = z.number().min(0).max(1);
export const photoUpdateInput = z.object({
  storyId: id.nullish(),
  alt: text(200),
  /** Left out = unchanged. */
  focalX: share.optional(),
  focalY: share.optional(),
  chapter: chapterSchema.nullish(),
});
export const storyPatch = z
  .object({ published: z.boolean(), featured: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'nothing to change');
export const videoInput = z
  .object({
    storyId: id.nullish(),
    categoryId: id.nullish(),
    provider: z.enum(['youtube', 'vimeo']),
    url: httpsUrl,
    title: requiredText(120),
  })
  .refine((v) => {
    const host = new URL(v.url).hostname.replace(/^www\./, '');
    return v.provider === 'youtube'
      ? ['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)
      : host === 'vimeo.com' || host === 'player.vimeo.com';
  }, 'URL does not match the provider');
export const testimonialInput = z.object({
  name: requiredText(80),
  text: requiredText(1500),
  eventType: text(60).nullish(),
  visible: z.boolean().default(true),
});

export const REORDER_TABLES = ['categories', 'stories', 'photos', 'videos', 'testimonials'] as const;
export const reorderBody = z.object({
  table: z.enum(REORDER_TABLES),
  ids: z
    .array(id)
    .min(1)
    .max(500)
    .refine((a) => new Set(a).size === a.length, 'duplicate ids'),
});

// ---- settings (Phase 1 columns; later phases add their own)
export const settingsInput = z.object({
  studioName: requiredText(80),
  tagline: text(160).default(''),
  address: text(300).default(''),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/, 'phone number')
    .or(z.literal(''))
    .default(''),
  email: z.string().trim().email().max(200).or(z.literal('')).default(''),
  whatsapp: z
    .string()
    .trim()
    .regex(/^[0-9]{8,15}$/, 'digits only, with country code, e.g. 919876543210')
    .or(z.literal(''))
    .default(''),
  instagram: text(100).default(''),
  aboutTitle: text(120).default(''),
  aboutBody: text(6000).default(''),
  aboutPhotoId: id.nullish(),
  mapsUrl: httpsUrl.or(z.literal('')).default(''),
});

export type LoginBody = z.infer<typeof loginBody>;
export type CategoryInput = z.infer<typeof categoryInput>;
export type StoryInput = z.infer<typeof storyInput>;
export type PhotoCompleteInput = z.infer<typeof photoCompleteInput>;
export type VideoInput = z.infer<typeof videoInput>;
export type TestimonialInput = z.infer<typeof testimonialInput>;
export type SettingsInput = z.infer<typeof settingsInput>;
export type ReorderBody = z.infer<typeof reorderBody>;

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: password,
});

export type PasswordStrength = {
  score: 0 | 1 | 2 | 3;
  label: 'Too short' | 'Okay' | 'Good' | 'Strong';
  hint: string;
};

/** Length-based hint for the admin UI (a hint only; the server rule is just PASSWORD_MIN). Passphrases score well. */
export function passwordStrength(pw: string): PasswordStrength {
  if (pw.length < PASSWORD_MIN) {
    const n = PASSWORD_MIN - pw.length;
    return {
      score: 0,
      label: 'Too short',
      hint: `${n} more character${n === 1 ? '' : 's'} needed. A few random words work well.`,
    };
  }
  const words = pw
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2).length;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  const distinct = new Set(pw.toLowerCase()).size;
  if (distinct < 6 || /^(.)\1+$/.test(pw))
    return { score: 1, label: 'Okay', hint: 'Too repetitive. Try different words.' };
  if (pw.length >= 24 || words >= 4) return { score: 3, label: 'Strong', hint: 'Long and hard to guess.' };
  if (pw.length >= 20 || classes >= 3)
    return { score: 2, label: 'Good', hint: 'Good. Adding another word makes it stronger.' };
  return { score: 1, label: 'Okay', hint: 'Meets the minimum. Longer is safer: add another word.' };
}
