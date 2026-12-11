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

  // ---- Phase 3: payments and bookings (DATA_MODEL.md). Every value below is a placeholder until the owner sets it.
  upiId: text('upi_id').notNull().default(''),
  upiName: text('upi_name').notNull().default(''),
  bankAccountName: text('bank_account_name').notNull().default(''),
  bankAccountNo: text('bank_account_no').notNull().default(''),
  ifsc: text('ifsc').notNull().default(''),
  bankName: text('bank_name').notNull().default(''),
  /** JSON array of 'upi' | 'bank' | 'cash'. Customers choose among these; cash is recorded by the owner. */
  enabledMethods: text('enabled_methods').notNull().default('["upi","bank","cash"]'),
  /** JSON { upi, bank, cash, admin } in hours. `admin` is the hold on a booking the owner creates. */
  holdHours: text('hold_hours').notNull().default('{"upi":24,"bank":48,"cash":48,"admin":48}'),
  /** JSON [{ minDays, pct }]; copied onto each booking when it is made. */
  refundPolicy: text('refund_policy')
    .notNull()
    .default('[{"minDays":60,"pct":100},{"minDays":30,"pct":50},{"minDays":0,"pct":0}]'),
  /** Prefix of booking codes (2 to 4 characters) and of receipt and refund-note numbers (1 to 3, keeps them within 16 characters). */
  bookingPrefix: text('booking_prefix').notNull().default('AS'),
  receiptPrefix: text('receipt_prefix').notNull().default('AS'),
  refundPrefix: text('refund_prefix').notNull().default('RN'),
  /** Counters of the two number series: the financial year they belong to and the next number. */
  receiptFy: text('receipt_fy'),
  nextReceiptNo: integer('next_receipt_no').notNull().default(1),
  refundFy: text('refund_fy'),
  nextRefundNo: integer('next_refund_no').notNull().default(1),
  /** Empty = "Payment receipt". A valid GSTIN = "Tax invoice". Rate in basis points (1800 = 18%). */
  gstin: text('gstin').notNull().default(''),
  gstRateBp: integer('gst_rate_bp').notNull().default(1800),
  gstInclusive: integer('gst_inclusive').notNull().default(1),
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

/** id doubles as the upload "photoBase": object keys are `photos/<id>-<640|960|1280|2048>.webp`. */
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
    /** Photos a customer may pick for free; null when the package does not say. */
    photosIncluded: integer('photos_included'),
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

export const customers = sqliteTable(
  'customers',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    /** Normalised (see normalizePhone in booking-core): 10 digits, or + and digits from abroad. */
    phone: text('phone').notNull(),
    email: text('email').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('customers_phone_idx').on(t.phone)],
);

export const bookings = sqliteTable(
  'bookings',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    /** Who booked, as typed for this booking: frozen like the price. The customer row only holds the latest. */
    customerName: text('customer_name').notNull().default(''),
    customerEmail: text('customer_email').notNull().default(''),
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
    /** 'public' (the customer booked) or 'admin' (the owner made it, e.g. from a quote request or a phone call). */
    source: text('source').notNull().default('public'),
    /** Quote requests are never deleted (they are marked booked or declined), so deleting one a booking points to is refused. */
    quoteRequestId: text('quote_request_id').references(() => quoteRequests.id),
    /** How the advance was worked out (settings, package override or the owner's custom advance); advance_due follows it. */
    advanceMode: text('advance_mode').notNull().default('percent'),
    advanceValue: integer('advance_value').notNull().default(25),
    /** JSON of the estimate lines shown to the customer, for receipts. */
    linesSnapshot: text('lines_snapshot'),
    /** SHA-256 of the booking IP, for the 2-unpaid limit; the address itself is never stored. */
    ipHash: text('ip_hash'),
    createdAt: createdAt(),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [
    index('bookings_status_hold_idx').on(t.status, t.holdExpiresAt),
    index('bookings_ip_status_idx').on(t.ipHash, t.status),
  ],
);

/** Prices frozen at booking time (SPEC §3 rule 5). */
export const bookingAddons = sqliteTable(
  'booking_addons',
  {
    id: text('id').primaryKey(),
    bookingId: text('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    addonId: text('addon_id').references(() => addons.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    qty: integer('qty').notNull(),
    unitPrice: integer('unit_price').notNull(),
    lineTotal: integer('line_total').notNull(),
    travelZone: text('travel_zone'),
  },
  (t) => [index('booking_addons_booking_idx').on(t.bookingId)],
);

/** Who changed what on a booking, and why: custom advance, billing adjustments, hold changes. */
export const bookingChanges = sqliteTable(
  'booking_changes',
  {
    id: text('id').primaryKey(),
    bookingId: text('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // advance | price
    adminId: text('admin_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    before: text('before').notNull(), // JSON
    after: text('after').notNull(), // JSON
    reason: text('reason').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('booking_changes_booking_idx').on(t.bookingId, t.createdAt)],
);

/** A custom-quote request from /book. It holds no capacity and takes no payment. */
export const quoteRequests = sqliteTable(
  'quote_requests',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    email: text('email').notNull(),
    eventType: text('event_type').notNull(),
    dates: text('dates').notNull().default('[]'), // JSON array of YYYY-MM-DD
    location: text('location').notNull().default(''),
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('new'), // new | booked | declined
    bookingId: text('booking_id'),
    ipHash: text('ip_hash'),
    createdAt: createdAt(),
    handledAt: text('handled_at'),
  },
  (t) => [index('quote_requests_status_idx').on(t.status, t.createdAt)],
);

/** The contact page's form (SPEC 1, 7). */
export const enquiries = sqliteTable(
  'enquiries',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    email: text('email').notNull().default(''),
    eventType: text('event_type').notNull(),
    date: text('date').notNull().default(''), // YYYY-MM-DD, or empty when not known
    venue: text('venue').notNull().default(''),
    budget: text('budget').notNull().default(''),
    message: text('message').notNull().default(''),
    status: text('status').notNull().default('new'), // new | contacted | converted
    ipHash: text('ip_hash'),
    createdAt: createdAt(),
  },
  (t) => [index('enquiries_status_idx').on(t.status, t.createdAt)],
);

export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(),
    bookingId: text('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    method: text('method').notNull(), // upi | bank | cash | razorpay
    kind: text('kind').notNull(), // advance | balance
    amount: integer('amount').notNull(),
    utr: text('utr'),
    screenshotR2Key: text('screenshot_r2_key'),
    status: text('status').notNull().default('submitted'), // submitted | verified | rejected
    paidOn: text('paid_on'), // YYYY-MM-DD, for cash entered by the owner
    note: text('note'),
    verifiedAt: text('verified_at'),
    verifiedBy: text('verified_by').references(() => adminUsers.id, { onDelete: 'set null' }),
    rejectedReason: text('rejected_reason'),
    externalId: text('external_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('payments_status_idx').on(t.status, t.createdAt),
    index('payments_booking_idx').on(t.bookingId),
    index('payments_utr_idx').on(t.utr),
  ],
);

export const receipts = sqliteTable('receipts', {
  id: text('id').primaryKey(),
  paymentId: text('payment_id')
    .notNull()
    .unique()
    .references(() => payments.id, { onDelete: 'restrict' }),
  number: text('number').notNull().unique(),
  type: text('type').notNull(), // receipt | tax_invoice
  taxableAmount: integer('taxable_amount').notNull(),
  taxAmount: integer('tax_amount').notNull(),
  /** JSON: studio details, totals, discount, paid, balance at the time of issue. A receipt never changes afterwards. */
  snapshot: text('snapshot').notNull(),
  issuedAt: createdAt(),
});

export const refunds = sqliteTable(
  'refunds',
  {
    id: text('id').primaryKey(),
    bookingId: text('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    /** Allocated when the owner marks the refund as paid, so numbers never skip. */
    number: text('number').unique(),
    suggestedAmount: integer('suggested_amount').notNull(),
    amount: integer('amount').notNull(),
    method: text('method'), // upi | bank | cash | razorpay
    utr: text('utr'),
    status: text('status').notNull().default('pending'), // pending | refunded
    refundedAt: text('refunded_at'),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [index('refunds_booking_idx').on(t.bookingId)],
);

export const rescheduleRequests = sqliteTable(
  'reschedule_requests',
  {
    id: text('id').primaryKey(),
    bookingId: text('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    proposedDays: text('proposed_days').notNull(), // JSON [{ date, label }]
    /** What the customer wrote with the request. */
    note: text('note').notNull().default(''),
    status: text('status').notNull().default('open'), // open | accepted | declined
    createdAt: createdAt(),
    decidedAt: text('decided_at'),
  },
  (t) => [index('reschedule_requests_status_idx').on(t.status, t.createdAt)],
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

/** Rate-limit counters with windows longer than a minute (lib/ratelimit.ts). Times are epoch milliseconds. */
/** One row: how much storage is used (bytes), and when the owner was last warned. */
export const storageState = sqliteTable('storage_state', {
  id: integer('id').primaryKey(),
  galleryBytes: integer('gallery_bytes').notNull().default(0),
  otherBytes: integer('other_bytes').notNull().default(0),
  warnedAt: text('warned_at'),
});

export const rateWindows = sqliteTable('rate_windows', {
  key: text('key').primaryKey(),
  windowStart: integer('window_start').notNull(),
  count: integer('count').notNull(),
  lockedUntil: integer('locked_until'),
});

/** Photo selection (SPEC 8). One live gallery per booking; a deleted one stays as a record with no photos. */
export const galleries = sqliteTable(
  'galleries',
  {
    id: text('id').primaryKey(),
    bookingId: text('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    /** The 6-digit PIN, encrypted, so the owner can send it again. */
    pinEnc: text('pin_enc').notNull(),
    /** Raised when the PIN changes: every customer session made with the old one stops working. */
    pinVersion: integer('pin_version').notNull().default(1),
    selectionLimit: integer('selection_limit'), // null = unlimited
    extraPrice: integer('extra_price').notNull().default(0), // paise per photo over the limit
    downloads: integer('downloads').notNull().default(1),
    status: text('status').notNull().default('open'), // open | submitted | deleted
    submittedAt: text('submitted_at'),
    /** Extra-photo money from this gallery that is in the booking's total now. */
    extraCharged: integer('extra_charged').notNull().default(0),
    deliveryUrl: text('delivery_url').notNull().default(''),
    deliveredAt: text('delivered_at'),
    remindedAt: text('reminded_at'),
    createdAt: createdAt(),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [
    uniqueIndex('galleries_live_booking_idx')
      .on(t.bookingId)
      .where(sql`status != 'deleted'`),
    check('galleries_numbers', sql`(selection_limit IS NULL OR selection_limit > 0) AND extra_price >= 0`),
  ],
);

/** A preview and its thumbnail in the gallery bucket. The original never leaves the studio's computer. */
export const galleryPhotos = sqliteTable(
  'gallery_photos',
  {
    id: text('id').primaryKey(),
    galleryId: text('gallery_id')
      .notNull()
      .references(() => galleries.id, { onDelete: 'cascade' }),
    /** Folder and file name as picked, e.g. `Haldi/IMG_0001.JPG`: what the selection kit looks for. */
    path: text('path').notNull(),
    pathKey: text('path_key').notNull(), // lower case: two files differing only in capitals are one
    /** Random, 128 bits or more: whoever knows it can fetch the file (DECISIONS #39). */
    objectKey: text('object_key').notNull(),
    width: integer('width').notNull().default(0),
    height: integer('height').notNull().default(0),
    bytes: integer('bytes').notNull().default(0), // preview and thumbnail together
    status: text('status').notNull().default('pending'), // pending | ready
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('gallery_photos_path_idx').on(t.galleryId, t.pathKey),
    uniqueIndex('gallery_photos_object_idx').on(t.objectKey),
  ],
);

/** A photo the customer picked; the owner may add a print size to it. */
export const selections = sqliteTable(
  'selections',
  {
    photoId: text('photo_id')
      .primaryKey()
      .references(() => galleryPhotos.id, { onDelete: 'cascade' }),
    galleryId: text('gallery_id')
      .notNull()
      .references(() => galleries.id, { onDelete: 'cascade' }),
    printSize: text('print_size').notNull().default(''),
    quantity: integer('quantity').notNull().default(1),
    selectedAt: text('selected_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [index('selections_gallery_idx').on(t.galleryId)],
);
