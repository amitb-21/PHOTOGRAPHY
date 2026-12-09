import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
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
  /** Phase 2. Booking window (SPEC §3). */
  minLeadDays: integer('min_lead_days').notNull().default(7),
  maxHorizonMonths: integer('max_horizon_months').notNull().default(18),
  /** JSON [{ name, price }]; price is integer paise, or null for a zone the studio quotes by hand. */
  travelZones: text('travel_zones').notNull().default('[]'),
  /** +1 on any change that can alter a price (packages, add-ons, advance, travel zones, extra-hour and extra-day rates). */
  priceVersion: integer('price_version').notNull().default(1),
  /** 'percent' (advanceValue = whole percent) or 'fixed' (advanceValue = paise). Default 25 percent. */
  advanceMode: text('advance_mode').notNull().default('percent'),
  advanceValue: integer('advance_value').notNull().default(25),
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
  /** A photo of one of this category's stories. No FK (photos reference stories); cleared in code when the photo is deleted. */
  coverPhotoId: text('cover_photo_id'),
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

// ---------------------------------------------------------------- Phase 2: tiers, teams, packages, add-ons, blocks

/** A team tier (e.g. Premium, Standard). Capacity per date = active teams in the tier. */
export const tiers = sqliteTable('tiers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

/** Teams are deactivated, never deleted: old bookings may point at them. */
export const teams = sqliteTable(
  'teams',
  {
    id: text('id').primaryKey(),
    tierId: text('tier_id')
      .notNull()
      .references(() => tiers.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    active: integer('active').notNull().default(1),
  },
  (t) => [index('teams_tier_idx').on(t.tierId, t.active)],
);

/** Money columns are integer paise. The base price covers the first event day and includedHours on it. */
export const packages = sqliteTable(
  'packages',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    tierId: text('tier_id')
      .notNull()
      .references(() => tiers.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    basePrice: integer('base_price').notNull(),
    /** Price of each further event day (same included hours). */
    extraDayPrice: integer('extra_day_price').notNull().default(0),
    /** Price of each hour beyond includedHours, per event day. */
    extraHourPrice: integer('extra_hour_price').notNull().default(0),
    includedHours: integer('included_hours').notNull(),
    inclusions: text('inclusions').notNull().default('[]'), // JSON string[]
    advanceModeOverride: text('advance_mode_override'),
    advanceValueOverride: integer('advance_value_override'),
    visible: integer('visible').notNull().default(1),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('packages_category_idx').on(t.categoryId, t.visible, t.sortOrder)],
);

/** pricingType: flat | per_hour | per_unit | per_day (see packages/shared/src/pricing.ts). */
export const addons = sqliteTable('addons', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  pricingType: text('pricing_type').notNull(),
  unitPrice: integer('unit_price').notNull(),
  visible: integer('visible').notNull().default(1),
  sortOrder: integer('sort_order').notNull().default(0),
});

/** Which packages offer an add-on. An add-on with no rows here is offered with every package. */
export const packageAddons = sqliteTable(
  'package_addons',
  {
    packageId: text('package_id')
      .notNull()
      .references(() => packages.id, { onDelete: 'cascade' }),
    addonId: text('addon_id')
      .notNull()
      .references(() => addons.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.packageId, t.addonId] })],
);

/** The owner closes a tier on a date (holiday, own event), or lowers how many bookings it takes that day. */
export const dateBlocks = sqliteTable(
  'date_blocks',
  {
    id: text('id').primaryKey(),
    tierId: text('tier_id')
      .notNull()
      .references(() => tiers.id, { onDelete: 'cascade' }),
    date: text('date').notNull(), // YYYY-MM-DD (IST)
    reason: text('reason').notNull().default(''),
    /** null = the tier is closed that day. A number = at most this many bookings that day (never above the active teams). */
    maxBookings: integer('max_bookings'),
  },
  (t) => [uniqueIndex('date_blocks_unique').on(t.tierId, t.date)],
);

// ---------------------------------------------------------------- Phase 2: tables that capacity reads (Phase 3 writes them)

export const customers = sqliteTable('customers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  createdAt: createdAt(),
});

export const bookings = sqliteTable(
  'bookings',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    packageId: text('package_id')
      .notNull()
      .references(() => packages.id, { onDelete: 'restrict' }),
    packagePrice: integer('package_price').notNull(), // frozen at creation
    priceVersion: integer('price_version').notNull(),
    status: text('status').notNull().default('pending_payment'),
    estimateTotal: integer('estimate_total').notNull(),
    finalTotal: integer('final_total'),
    advanceDue: integer('advance_due').notNull(),
    paymentMethod: text('payment_method'),
    holdExpiresAt: text('hold_expires_at'),
    refundPolicySnapshot: text('refund_policy_snapshot'),
    statusBeforeCancelRequest: text('status_before_cancel_request'),
    cancelReason: text('cancel_reason'),
    cancelRequestedAt: text('cancel_requested_at'),
    cancelledAt: text('cancelled_at'),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [index('bookings_status_hold_idx').on(t.status, t.holdExpiresAt)],
);

/** One row per distinct date per booking = one team slot (DATA_MODEL.md). */
export const bookingDays = sqliteTable(
  'booking_days',
  {
    id: text('id').primaryKey(),
    bookingId: text('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    eventLabels: text('event_labels').notNull().default('[]'),
    hours: integer('hours').notNull(),
    tierId: text('tier_id')
      .notNull()
      .references(() => tiers.id, { onDelete: 'restrict' }),
    teamId: text('team_id').references(() => teams.id, { onDelete: 'set null' }),
    state: text('state').notNull().default('held'), // held | confirmed | released
  },
  (t) => [
    uniqueIndex('booking_days_booking_date').on(t.bookingId, t.date),
    index('booking_days_slot_idx').on(t.date, t.tierId, t.state),
  ],
);

/** Atomic capacity check (DATA_MODEL.md): a batch inserts 0 here when a date is over capacity, the CHECK fails, the batch rolls back. */
export const capacityGuard = sqliteTable('capacity_guard', { ok: integer('ok').notNull() }, () => [
  check('capacity_guard_ok', sql`ok = 1`),
]);
