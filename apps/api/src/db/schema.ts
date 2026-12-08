import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/** Conventions (docs/DATA_MODEL.md): ids = nanoid text, timestamps = UTC ISO text, event days = 'YYYY-MM-DD' text, booleans = 0/1, money = integer paise. */

const createdAt = () =>
  text('created_at')
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`);

/** Single row (id = 1). Phase 1 columns only; later phases add theirs by migration. */
export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  studioName: text('studio_name').notNull().default('Aarambh Studio'),
  tagline: text('tagline').notNull().default(''),
  address: text('address').notNull().default(''),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  whatsapp: text('whatsapp').notNull().default(''),
  instagram: text('instagram').notNull().default(''),
  aboutTitle: text('about_title').notNull().default(''),
  aboutBody: text('about_body').notNull().default(''),
  aboutPhotoId: text('about_photo_id'),
  mapsUrl: text('maps_url').notNull().default(''),
  rebuildPending: integer('rebuild_pending').notNull().default(0),
  lastRebuildAt: text('last_rebuild_at'),
});

export const adminUsers = sqliteTable('admin_users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(), // base64 PBKDF2-SHA256 output
  passwordSalt: text('password_salt').notNull(), // base64
  /** Stored per user so the cost can change later without invalidating old hashes. */
  iterations: integer('iterations').notNull(),
  createdAt: createdAt(),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
});

/** The cookie holds a random token; only its SHA-256 is stored, so a DB leak can't be replayed. */
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(), // sha256(token) hex
    adminId: text('admin_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    expiresAt: text('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_expires_idx').on(t.expiresAt), index('sessions_admin_idx').on(t.adminId)],
);

export const passwordResetTokens = sqliteTable(
  'password_reset_tokens',
  {
    id: text('id').primaryKey(),
    adminId: text('admin_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(), // sha256(token) hex; the token itself is only in the emailed link
    expiresAt: text('expires_at').notNull(), // 30 min
    usedAt: text('used_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('reset_token_hash_idx').on(t.tokenHash)],
);

/** Failed logins only (bounded by the per-minute limiter). Cleared on success; old rows deleted by the hourly cron. */
export const loginFailures = sqliteTable(
  'login_failures',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    subject: text('subject').notNull(), // 'ip:<addr>' or 'email:<addr>'
    at: text('at').notNull(),
  },
  (t) => [index('login_failures_subject_idx').on(t.subject, t.at)],
);

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  sortOrder: integer('sort_order').notNull().default(0),
  visible: integer('visible').notNull().default(1),
});

export const stories = sqliteTable(
  'stories',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    venue: text('venue'),
    eventDate: text('event_date'), // YYYY-MM-DD (IST)
    description: text('description'),
    coverPhotoId: text('cover_photo_id'), // no FK (photos reference stories); cleared in code when the photo is deleted
    sortOrder: integer('sort_order').notNull().default(0),
    published: integer('published').notNull().default(0),
    featured: integer('featured').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [
    index('stories_category_idx').on(t.categoryId, t.published, t.sortOrder),
    index('stories_featured_idx').on(t.featured, t.published, t.sortOrder),
  ],
);

/** id doubles as the upload "photoBase": object keys are `photos/<id>-<640|1280|2048>.webp`. */
export const photos = sqliteTable(
  'photos',
  {
    id: text('id').primaryKey(),
    storyId: text('story_id').references(() => stories.id, { onDelete: 'cascade' }),
    r2KeyBase: text('r2_key_base').notNull(), // 'photos/<id>'
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    alt: text('alt').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    /** 'pending' = slot issued, uploads allowed; 'ready' = registered, uploads refused. Pending rows older than 24 h are purged. */
    status: text('status').notNull().default('ready'),
    /** Focal point (0 to 1 from the left and top): what stays in view when a fixed-shape slot crops. */
    focalX: real('focal_x').notNull().default(0.5),
    focalY: real('focal_y').notNull().default(0.35),
    /** Wedding ceremony this photo belongs to (CHAPTERS in packages/shared), or null. */
    chapter: text('chapter'),
    createdAt: createdAt(),
  },
  (t) => [
    index('photos_story_idx').on(t.storyId, t.sortOrder),
    index('photos_status_idx').on(t.status, t.createdAt),
  ],
);

export const videos = sqliteTable(
  'videos',
  {
    id: text('id').primaryKey(),
    storyId: text('story_id').references(() => stories.id, { onDelete: 'cascade' }),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(), // 'youtube' | 'vimeo'
    url: text('url').notNull(),
    title: text('title').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('videos_order_idx').on(t.sortOrder)],
);

export const testimonials = sqliteTable('testimonials', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  text: text('text').notNull(),
  eventType: text('event_type'),
  sortOrder: integer('sort_order').notNull().default(0),
  visible: integer('visible').notNull().default(1),
});
