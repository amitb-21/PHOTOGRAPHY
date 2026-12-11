# Project map

Where everything is, what each file is for, and how a request travels through the code.
**Rule (CLAUDE.md): every new file is added here in the same commit.** `pnpm map:check` fails if a source file is
missing from this map, or if this map lists a file that is gone.

Other checks: `pnpm deps:check` (module boundaries and circular imports, dependency-cruiser) and
`pnpm deps:graph` (rewrites `docs/deps/*.md` and the module table below).

## 1. Modules

A **module** is a folder with one `index.ts` entry point. Other code imports a module only through that entry point
(`@studio/<name>` for packages, `modules/<feature>/index.ts` for API features). `.dependency-cruiser.cjs` enforces it.
Packages hold no studio-specific names, colours or copy: the studio's colours are in `apps/web/src/styles/brand.css`, typefaces in `fonts-v2.css`, studio effects in `apps/web/src/motion/effects.ts`, names come from the API settings.

<!-- deps:begin -->
| Module | Folder | Imports | Imported by |
|---|---|---|---|
| `pkg-booking-core` | `packages/booking-core/` | none | `api-bookings`, `api-dashboard`, `api-galleries`, `api-notifications`, `api-packages`, `api-payments`, `apps/web/src/gallery`, `pkg-shared`, `web-admin`, `web-booking`, `web-documents`, `web-estimator`, `web-lib`, `web-scripts` |
| `pkg-media` | `packages/media/` | `pkg-shared` | `pkg-ui`, `web-admin`, `web-lib` |
| `pkg-motion` | `packages/motion/` | none | `web-motion`, `web-scripts` |
| `pkg-payments` | `packages/payments/` | none | `api-payments` |
| `pkg-shared` | `packages/shared/` | `pkg-booking-core` | `api-auth`, `api-bookings`, `api-enquiries`, `api-galleries`, `api-media`, `api-ordering`, `api-packages`, `api-payments`, `api-portfolio`, `api-studio`, `pkg-media`, `web-admin`, `web-booking`, `web-estimator`, `web-lib` |
| `pkg-ui` | `packages/ui/` | `pkg-media` | none |
| `api-auth` | `apps/api/src/modules/auth/` | `api-core`, `apps/api/src/env.ts`, `pkg-shared` | `api-galleries`, `api-routes`, `apps/api/src/app.ts` |
| `api-bookings` | `apps/api/src/modules/bookings/` | `api-core`, `api-events`, `api-packages`, `api-payments`, `apps/api/src/env.ts`, `pkg-booking-core`, `pkg-shared` | `api-galleries`, `api-notifications`, `apps/api/src/app.ts`, `apps/api/src/cron.ts` |
| `api-dashboard` | `apps/api/src/modules/dashboard/` | `api-core`, `apps/api/src/env.ts`, `pkg-booking-core` | `apps/api/src/app.ts` |
| `api-enquiries` | `apps/api/src/modules/enquiries/` | `api-core`, `api-events`, `apps/api/src/env.ts`, `pkg-shared` | `apps/api/src/app.ts` |
| `api-events` | `apps/api/src/modules/events/` | none | `api-bookings`, `api-enquiries`, `api-galleries`, `api-notifications`, `api-ordering`, `api-packages`, `api-portfolio`, `api-studio`, `apps/api/src/app.ts`, `apps/api/src/cron.ts`, `apps/api/src/env.ts` |
| `api-galleries` | `apps/api/src/modules/galleries/` | `api-auth`, `api-bookings`, `api-core`, `api-events`, `api-media`, `apps/api/src/env.ts`, `pkg-booking-core`, `pkg-shared` | `apps/api/src/app.ts`, `apps/api/src/cron.ts` |
| `api-media` | `apps/api/src/modules/media/` | `api-core`, `apps/api/src/env.ts`, `pkg-shared` | `api-galleries`, `api-portfolio`, `api-studio`, `apps/api/src/cron.ts` |
| `api-notifications` | `apps/api/src/modules/notifications/` | `api-bookings`, `api-core`, `api-events`, `api-payments`, `apps/api/src/env.ts`, `pkg-booking-core` | `apps/api/src/app.ts`, `apps/api/src/cron.ts` |
| `api-ordering` | `apps/api/src/modules/ordering/` | `api-core`, `api-events`, `apps/api/src/env.ts`, `pkg-shared` | `apps/api/src/app.ts` |
| `api-packages` | `apps/api/src/modules/packages/` | `api-core`, `api-events`, `apps/api/src/env.ts`, `pkg-booking-core`, `pkg-shared` | `api-bookings`, `apps/api/src/app.ts` |
| `api-payments` | `apps/api/src/modules/payments/` | `api-core`, `apps/api/src/env.ts`, `pkg-booking-core`, `pkg-payments`, `pkg-shared` | `api-bookings`, `api-notifications`, `apps/api/src/app.ts` |
| `api-portfolio` | `apps/api/src/modules/portfolio/` | `api-core`, `api-events`, `api-media`, `apps/api/src/env.ts`, `pkg-shared` | `api-studio`, `apps/api/src/app.ts` |
| `api-rebuild` | `apps/api/src/modules/rebuild/` | `api-core`, `apps/api/src/env.ts` | `apps/api/src/app.ts`, `apps/api/src/cron.ts` |
| `api-studio` | `apps/api/src/modules/studio/` | `api-core`, `api-events`, `api-media`, `api-portfolio`, `apps/api/src/env.ts`, `pkg-shared` | `apps/api/src/app.ts` |
| `api-core` | `apps/api/src/lib/` | `apps/api/src/env.ts` | `api-auth`, `api-bookings`, `api-dashboard`, `api-enquiries`, `api-galleries`, `api-media`, `api-notifications`, `api-ordering`, `api-packages`, `api-payments`, `api-portfolio`, `api-rebuild`, `api-routes`, `api-studio`, `apps/api/src/app.ts`, `apps/api/src/cron.ts` |
| `api-routes` | `apps/api/src/routes/` | `api-auth`, `api-core`, `apps/api/src/env.ts` | `apps/api/src/app.ts` |
| `web-admin` | `apps/web/src/admin/` | `pkg-booking-core`, `pkg-media`, `pkg-shared`, `web-booking`, `web-documents` | none |
| `web-estimator` | `apps/web/src/estimator/` | `pkg-booking-core`, `pkg-shared` | `web-booking` |
| `web-booking` | `apps/web/src/booking/` | `pkg-booking-core`, `pkg-shared`, `web-documents`, `web-estimator`, `web-motion` | `apps/web/src/gallery`, `web-admin`, `web-documents` |
| `web-documents` | `apps/web/src/documents/` | `pkg-booking-core`, `web-booking` | `web-admin`, `web-booking` |
| `web-motion` | `apps/web/src/motion/` | `pkg-motion`, `web-lib`, `web-scripts` | `web-booking`, `web-scripts` |
| `web-lib` | `apps/web/src/lib/` | `pkg-booking-core`, `pkg-media`, `pkg-shared` | `web-motion` |
| `web-scripts` | `apps/web/src/scripts/` | `apps/web/src/data`, `pkg-booking-core`, `pkg-motion`, `web-motion` | `web-motion` |
<!-- deps:end -->

### Module guide

Entry point is the module's `index.ts` (packages: `src/index.ts`). Each module has a README.md with its public API.

| Module | Purpose | Request chain (page → route → service → repository → store) |
|---|---|---|
| `pkg-booking-core` | Money, dates, booking window, capacity, pricing, price-version check, booking status machine, refunds, advance rules, receipt numbers, GST, payment status, billing adjustments, booking codes | Called by `api-packages` service and the estimator island; no I/O |
| `pkg-payments` | PaymentMethod strategy and registry (UPI, bank, cash) | Not wired yet (Phase 3): booking service → registry → method |
| `pkg-shared` | Zod schemas, slug and catalog helpers | Imported by web and api |
| `pkg-media` | Browser photo pipeline and upload queue, focal points | `Uploader` → queue → image worker → `PUT /api/admin/uploads` |
| `pkg-motion` | Effect registry bound by `data-effect`, standard effects | page script → `motion.bind()` → effects |
| `pkg-ui` | Tokens, base styles, `Pic`, `Icons` | imported by pages and components |
| `api-auth` | Sign-in, session, reset | `/api/admin/auth/*` → routes → service → repository → D1 `admin_users`, `sessions`, `login_failures`, `password_reset_tokens` |
| `api-rebuild` | Asks Pages to rebuild the site | event `site.changed` → service → hook URL; cron → `runPending`; D1 `settings` |
| `api-media` | R2 storage of photo sizes, public photo shape | portfolio service → `storage.ts` → R2 |
| `api-portfolio` | Categories, stories, photos, films | `/api/admin/*` and `/api/public/*` → routes → service → repository → D1 `categories`, `stories`, `photos`, `videos` (+ R2) |
| `api-studio` | Studio details, about page, testimonials | `/api/admin/settings`, `/api/public/site` → routes → service → repository → D1 `settings`, `testimonials` |
| `api-payments` | Payment and booking settings (methods, UPI, bank, holds, refund tiers, numbering, GST); payments follow in 3.4+ | `/api/admin/payment-settings`, `/api/payment-options` → routes → service → repository → D1 `settings` |
| `api-ordering` | Drag-and-drop order | `POST /api/admin/reorder` → service → repository → `sort_order` columns |
| `api-packages` | Tiers, teams, packages, add-ons, date limits, pricing, live prices, availability, estimate | `/api/admin/*`, `/api/prices`, `/api/availability`, `/api/estimate` → routes → service → repository → D1 (+ booking-core) |
| `api-events` | In-process event bus | `app.ts` connects listeners; services `emit` |

### State management

Public pages: no state library. Admin: TanStack Query for server data (`admin/queries.ts`), nanostores for the session (`admin/session.ts`), notices (`admin/notices.ts`) and the upload queue (`packages/media`). Estimator: `useReducer` plus the address bar (`estimator/state.ts`). Booking status: server-side state machine. Details and reasons: ARCHITECTURE.md → State management.

Graphs: [all modules](deps/overall.md), and one per module in `docs/deps/`.

## 2. Request flows

**Public page (static):** browser → Cloudflare Pages serves prebuilt HTML (built by `apps/web` from `GET /api/public/*`
at build time) → page script (`apps/web/src/scripts/main.ts`) adds motion. No server work per visit.

**Live data on a public page** (`/packages`, `/estimate`): browser → `apps/web/src/scripts/live-prices.ts` or the
`Estimator` island → `GET /api/prices`, `GET /api/availability`, `POST /api/estimate` → `modules/packages/routes.ts` → `service.ts` →
`repository.ts` (reads D1) → `packages/booking-core` pricing and capacity functions → JSON (`Cache-Control: no-store`).

**Admin change** (e.g. save a package): browser → `apps/web/src/admin/screens/Packages.tsx` → `admin/api.ts` →
`PUT /api/admin/packages/:id` → `app.ts` (`requireAdmin` from `modules/auth`) → `modules/packages/routes.ts` (validates with a
Zod schema from `packages/shared`) → `service.ts` → `repository.ts` → D1 (`packages`) → `bumpPriceVersion` → event
`site.changed` → `modules/rebuild` (asks for a site rebuild).
Booking events (`booking.created`, `quote.requested`, `payment.submitted`, `payment.rejected`, `payment.verified`, `booking.confirmed`, `booking.adjusted`, `booking.advance_changed`, `booking.cancelled`, `booking.cancel_requested`, `booking.cancel_declined`, `refund.paid`, `reschedule.requested`) → `modules/notifications` (email through the Mailer port).

**Photo upload:** browser → `admin/upload/Uploader.tsx` → `packages/media` `queue.ts` → image worker
(`worker.ts`, `render.ts`: resize and WebP in the browser) → `PUT /api/admin/uploads/:photoBase/:size` →
`modules/portfolio/routes.ts` → `service.ts` → `modules/media/storage.ts` → R2 (`photos/<id>-<size>.webp`) and D1 (`photos`).

**Sign-in:** browser → `admin/screens/Auth.tsx` → `POST /api/admin/auth/login` → `modules/auth/routes.ts` → `service.ts` →
`crypto.ts` (PBKDF2) and `lib/ratelimit.ts` → `repository.ts` → D1 (`admin_users`, `sessions`, `login_failures`) → `session.ts` (cookie).

**Site rebuild:** any public-facing admin save → event `site.changed` → `modules/rebuild/service.ts` flags it → cron (`cron.ts`, every 5 min) or an
immediate call posts to the Pages deploy hook (secret `REBUILD_HOOK_URL`). Locally the hook is
`apps/api/scripts/rebuild-watcher.mjs`.

## 3. Where to look

| Problem | Look at |
|---|---|
| A price on the site is wrong | `packages/booking-core/src/gallery.ts` | Photo selection: gallery states and the extra-photo charge (pure) |
| `packages/booking-core/src/gallery.test.ts` | Tests for the extra cost, resubmitting and states |
| `packages/booking-core/src/pricing.ts` (the rules), `apps/api/src/modules/packages/repository.ts` (what is read), then `service.ts` |
| "This date is full" but it should not be | `packages/booking-core/src/capacity.ts`, `modules/packages/repository.ts` `tierLoad` (holds, blocks), table `date_blocks` |
| A date outside 7 days to 18 months | `packages/booking-core/src/window.ts`, settings `min_lead_days` / `max_horizon_months` |
| A price changed but the old one still shows | `price_version` bump in `modules/packages/service.ts` (`priceChanged`); static pages never decide prices (`apps/web/src/scripts/live-prices.ts`) |
| Admin save does nothing / 4xx | browser network tab, then the module's `routes.ts` and `service.ts` in `apps/api/src/modules/*/`, Zod schema in `packages/shared/src/schemas.ts` or `catalog.ts` |
| Signed out unexpectedly / locked out | `modules/auth/service.ts`, `session.ts`, `lib/ratelimit.ts` |
| Photo upload fails | `packages/media/src/*` and `admin/upload/browser.ts` (browser side), `modules/portfolio/service.ts` and `modules/media/storage.ts` (server), `media/webp.ts` (file check) |
| Photo is cropped badly | focus point: `admin/screens/Focus.tsx`, `packages/media/src/focal.ts` |
| Site did not update after a save | `modules/rebuild/service.ts`, `cron.ts`, secret `REBUILD_HOOK_URL`, `rebuild_requests` in settings |
| Page looks wrong without JavaScript | the `.astro` page, then `styles/*.css`; motion hides nothing until JS runs (`packages/motion/src/effects/`) |
| An animation is janky or missing | the effect in `packages/motion/src/effects/` (generic) or `apps/web/src/motion/effects.ts` (studio), its `data-effect` in the page markup, reduced motion in `packages/motion/src/registry.ts` |
| Migration problem | `apps/api/migrations/`, `apps/api/src/db/schema.ts` (never edit an applied migration) |
| A stack trace | source maps are on: Worker (`upload_source_maps` in `wrangler.toml`) and the web build (`build.sourcemap`) |

## 4. Error codes

API errors are `{ error: { code, message } }`. Codes are listed here with the file that raises them.

| Code | Raised in |
|---|---|
| `COMMON_INVALID_REQUEST` | `lib/http.ts (`parseBody`, `ApiError`)` |
| `COMMON_NOT_FOUND` | `app.ts (unknown route)` |
| `COMMON_INTERNAL` | `app.ts (unhandled error)` |
| `AUTH_UNAUTHORIZED / AUTH_BAD_ORIGIN / AUTH_RATE_LIMITED / AUTH_LOCKED / AUTH_INVALID_CREDENTIALS / AUTH_INVALID_TOKEN` | `modules/auth/service.ts, session.ts` |
| `REBUILD_HOOK_FAILED / REBUILD_RATE_LIMITED` | `modules/rebuild/service.ts` |
| `MEDIA_UNSUPPORTED_TYPE / MEDIA_TOO_LARGE / MEDIA_LENGTH_REQUIRED (411) / MEDIA_UPLOADS_INCOMPLETE` | `modules/media/storage.ts` |
| `PORTFOLIO_NOT_FOUND / PORTFOLIO_SLUG_TAKEN / PORTFOLIO_CATEGORY_NOT_EMPTY / PORTFOLIO_ALREADY_REGISTERED` | `modules/portfolio/service.ts` |
| `STUDIO_NOT_FOUND` | `modules/studio/service.ts` |
| `ORDERING_NOT_FOUND` | `modules/ordering/service.ts` |
| `PAYMENTS_NOT_FOUND` | `modules/payments` (reserved) |
| `BOOKINGS_PRICE_CHANGED / BOOKINGS_SLOT_TAKEN / BOOKINGS_METHOD_UNAVAILABLE / BOOKINGS_TOO_MANY_UNPAID / BOOKINGS_RATE_LIMITED / BOOKINGS_HUMAN_CHECK_FAILED / BOOKINGS_QUOTE_NEEDED / BOOKINGS_NOT_FOUND / BOOKINGS_NOT_PAYABLE / BOOKINGS_HOLD_EXPIRED / BOOKINGS_PAYMENT_PENDING / BOOKINGS_UTR_USED / BOOKINGS_BAD_REFERENCE / BOOKINGS_PAY_AT_STUDIO / BOOKINGS_PAYMENT_NOT_PENDING / BOOKINGS_AMOUNT_TOO_HIGH / BOOKINGS_ADJUSTMENT_INVALID / BOOKINGS_ADVANCE_INVALID / BOOKINGS_QUOTE_HANDLED / BOOKINGS_SCREENSHOT_EXISTS / BOOKINGS_SCREENSHOT_TYPE (415) / BOOKINGS_SCREENSHOT_TOO_LARGE (413) / BOOKINGS_LENGTH_REQUIRED (411)` | `modules/bookings/service.ts`, `routes.ts` |
| `COMMON_MISCONFIGURED` | `lib/iphash.ts` (IP_HASH_SECRET missing or too short) |
| `PACKAGES_NOT_FOUND / PACKAGES_TIER_IN_USE / PACKAGES_PACKAGE_IN_USE / PACKAGES_CAPACITY_BELOW_BOOKED / PACKAGES_DATE_OUT_OF_WINDOW / PACKAGES_RANGE_TOO_LONG` | `modules/packages/service.ts` |
| `PACKAGES_NO_DAYS / _UNKNOWN_ADDON / _BAD_QTY / _UNKNOWN_ZONE / _BAD_HOURS (pricing rules)` | `packages/booking-core pricing.ts, mapped in modules/packages/service.ts` |
| `GALLERIES_BOOKING_NOT_READY / _EXISTS / _DELETED / _FULL / _PREVIEW_MISSING` |
| `GALLERIES_WRONG_PIN / _LOCKED / _RATE_LIMITED / _PIN_NEEDED` | `modules/galleries/access.ts` |
| `GALLERIES_EMPTY / _NO_EMAIL / _NO_PIN / _EMAIL_FAILED` | `modules/galleries/service.ts` (sharing) | `modules/galleries/service.ts` |
| `PAYMENTS_UNKNOWN_METHOD / _DUPLICATE_METHOD / _BAD_CONFIG / _BAD_AMOUNT / _BAD_REFERENCE` | `packages/payments (not wired to the API until Phase 3)` |

## 5. Files

### Root and tooling

| File | Purpose |
|---|---|
| `package.json` | Workspace scripts (test, lint, typecheck, deps:graph, map:check) |
| `pnpm-workspace.yaml` | Workspace folders and pnpm settings |
| `eslint.config.js` | Lint rules |
| `.dependency-cruiser.cjs` | Module boundary and no-circular-import rules |
| `scripts/modules.mjs` | The list of modules and areas, used by the graph script |
| `scripts/deps-graph.mjs` | Writes `docs/deps/*.md` and the module table in this file |
| `scripts/suite.sh` | A step's checks, memory-safe: stops its own processes, e2e only with 3 GB free |
| `scripts/map-check.mjs` | Fails when this map and the repo disagree |
| `CLAUDE.md` | Rules and status for Claude Code |

### Docs

| File | Purpose |
|---|---|
| `docs/SPEC.md` | Every feature, by area |
| `docs/ARCHITECTURE.md` | Stack, hosting, repo layout, key flows, limits |
| `docs/DATA_MODEL.md` | D1 tables, fields, statuses, key SQL |
| `docs/API.md` | Every endpoint with shapes and auth |
| `docs/DESIGN.md` | Design rules (V1 reference) |
| `docs/DESIGN_V2.md` | Design V2: type, colour, layout, effects |
| `docs/PHASES.md` | Build phases and "done when" checks |
| `docs/DECISIONS.md` | Locked decisions, open questions, risks |
| `docs/DEPLOY.md` | First deploy, updates, backup, restore, lock-out and rollback steps |
| `docs/NEEDS_OWNER_ACCOUNT.md` | What needs the owner's accounts |
| `docs/PROJECT_MAP.md` | This file |

### Browser photos: `packages/media/src` (module, see its README.md)

| File | Purpose |
|---|---|
| `packages/media/src/index.ts` | Public entry point |
| `packages/media/src/browser.ts` | `createBrowserUploader`: image worker, the three upload requests, wake lock |
| `packages/media/src/queue.ts` | Upload queue: states, retry, cancel, progress |
| `packages/media/src/queue.test.ts` | Unit tests |
| `packages/media/src/wake.ts` | Screen wake lock |
| `packages/media/src/wake.test.ts` | Unit tests |
| `packages/media/src/image.ts` | Pure image helpers (format, sizing, messages) |
| `packages/media/src/render.ts` | Scale one decoded photo to the three sizes |
| `packages/media/src/worker.ts` | Image worker: decode, redraw, watermark, encode WebP (separate entry `@studio/media/worker`) |
| `packages/media/src/focal.ts` | Focal point and photo shapes |
| `packages/media/src/focal.test.ts` | Unit tests |
| `packages/media/README.md` | Purpose, public API, dependencies, config, how to copy |
| `packages/media/package.json`, `packages/media/tsconfig.json` | Package manifest and TypeScript settings |

### Browser motion: `packages/motion/src` (module, see its README.md)

| File | Purpose |
|---|---|
| `packages/motion/src/index.ts` | Public entry point and `standardEffects` |
| `packages/motion/src/registry.ts` | Effect registry: data-effect binding, reduced motion, order, play/destroy |
| `packages/motion/src/registry.test.ts` | Unit tests |
| `packages/motion/src/motion.ts` | Registry wired to the browser (GSAP scope, layout refresh) |
| `packages/motion/src/lib.ts` | Media queries and `qs`/`qsa` |
| `packages/motion/src/scroll.ts` | Lenis smooth scroll, lock/unlock, scroll weight |
| `packages/motion/src/theme.ts` | Iris theme toggle |
| `packages/motion/src/effects/site.ts` | `smooth-scroll` and `theme-toggle` effects |
| `packages/motion/src/effects/fly-in.ts` | Photo arrives huge and soft, then focuses |
| `packages/motion/src/effects/rise-lines.ts` | Headline lines rise one by one |
| `packages/motion/src/effects/hero-shrink.ts` | Giant headline shrinks, opening pins |
| `packages/motion/src/effects/marquee.ts` | Endless sideways band |
| `packages/motion/src/effects/tilted.ts` | Headings straighten as you scroll |
| `packages/motion/src/effects/film-grow.ts` | Film opens from a card to full screen |
| `packages/motion/src/effects/grow-card.ts` | Cards open as they come up |
| `packages/motion/src/effects/line-draw.ts` | List rows draw in with the scroll |
| `packages/motion/src/effects/arch-fill.ts` | Arches fill from the bottom |
| `packages/motion/src/effects/slow-down.ts` | Wheel gets a little heavier |
| `packages/motion/src/effects/develop.ts` | Photos develop in batches (darkroom) |
| `packages/motion/src/effects/colour-journey.ts` | Page colour follows the hour of the day |
| `packages/motion/src/effects/pages.ts` | Wall, reels and lens effects |
| `packages/motion/README.md` | Purpose, public API, options, how to copy |
| `packages/motion/package.json`, `packages/motion/tsconfig.json` | Package manifest and TypeScript settings |

### Design base: `packages/ui/src` (module, see its README.md)

| File | Purpose |
|---|---|
| `packages/ui/src/index.ts` | Public entry point: the helpers behind `Pic` |
| `packages/ui/src/pic.ts` | Photo frame, crop and loading rules |
| `packages/ui/src/pic.test.ts` | Unit tests |
| `packages/ui/src/tokens.css` | Type scale, spacing, light/dark switching |
| `packages/ui/src/base.css` | Reset, accessibility helpers, photo frame |
| `packages/ui/src/components/Pic.astro` | A photo with srcset, fixed size and focal-point crop |
| `packages/ui/src/components/Icons.astro` | WhatsApp and phone icons |
| `packages/ui/README.md` | Purpose, public API, what the app must provide, how to copy |
| `packages/ui/package.json`, `packages/ui/tsconfig.json` | Package manifest and TypeScript settings |

### Payment methods: `packages/payments/src` (module, see its README.md)

| File | Purpose |
|---|---|
| `packages/payments/src/index.ts` | Public entry point of `@studio/payments` |
| `packages/payments/src/method.ts` | The `PaymentMethod` interface, `PaymentError`, paise helpers |
| `packages/payments/src/registry.ts` | Looks methods up by id |
| `packages/payments/src/upi.ts` | UPI: payment link and UTR check |
| `packages/payments/src/bank.ts` | Bank transfer: account details and reference check |
| `packages/payments/src/cash.ts` | Cash: entered by the owner |
| `packages/payments/src/payments.test.ts` | Unit tests |

### Shared contract: `packages/shared/src` (Zod schemas and small helpers)

| File | Purpose |
|---|---|
| `packages/shared/src/index.ts` | Public entry point of `@studio/shared` |
| `packages/shared/src/schemas.ts` | Zod schemas for portfolio and settings requests |
| `packages/shared/src/catalog.ts` | Zod schemas for packages, add-ons, teams, dates, estimate requests |
| `packages/shared/src/bookingsAdmin.ts` | Zod schemas for the owner's booking requests (reject, cash, adjustment, advance, create) |
| `packages/shared/src/bookings.ts` | Zod schemas: create booking, quote request, customer |
| `packages/shared/src/payments.ts` | Zod schema for the payment and booking settings (methods, UPI, bank, holds, refund tiers, prefixes, GST) |
| `packages/shared/src/public.ts` | Shapes of `GET /api/public/*` responses |
| `packages/shared/src/slug.ts` | URL slugs |
| `packages/shared/src/contact.ts` | WhatsApp and phone link helpers |
| `packages/shared/src/video.ts` | Privacy-friendly video embed URLs |
| `packages/shared/src/*.test.ts` | Unit tests next to each file |

### Photo selection (Phase 6)

| File | Purpose |
|---|---|
| `packages/shared/src/galleries.ts` | Zod shapes for gallery settings |
| `apps/api/src/lib/storageUsage.ts` | How much storage is used, and the 90% block |
| `apps/api/src/lib/purge.ts` | Clears the gallery photo address from the cache |
| `apps/api/src/lib/secretbox.ts` | AES-GCM for values the owner reads again (gallery PIN) |
| `apps/api/src/modules/galleries/index.ts` | Public entry of the galleries module |
| `apps/api/src/modules/galleries/routes.ts` | Admin gallery endpoints |
| `apps/api/src/modules/galleries/service.ts` | Gallery rules: who may have one, PIN, settings |
| `apps/api/src/modules/galleries/repository.ts` | D1 reads and writes for galleries |
| `apps/api/src/modules/galleries/storage.ts` | Previews and thumbnails in the gallery bucket |
| `apps/api/src/modules/galleries/submit.test.ts` | Sending a selection: lock, one charge, reopen |
| `apps/api/src/modules/galleries/upload.test.ts` | Tests: slots, resume, file checks, local serving |
| `apps/api/src/modules/galleries/access.ts` | PIN check, lockouts and the customer’s pass |
| `apps/api/src/modules/galleries/access.test.ts` | Tests: lockouts, cookie scope, share email |
| `apps/api/src/modules/galleries/session.ts` | The signed pass for one gallery |
| `apps/api/src/modules/galleries/mails.ts` | The words of the gallery emails |
| `apps/web/src/admin/screens/GalleryLocks.tsx` | Admin: wrong-PIN lock alerts and unlock |
| `apps/web/src/admin/screens/GalleryShare.tsx` | Admin: send the link and PIN |
| `apps/web/src/admin/screens/SelectionPanel.tsx` | Admin: the picked photos, print sizes, kit download, Lightroom names |
| `apps/web/src/admin/kit/kit.ts` | Selection kit: folder names, CSV list, Lightroom names |
| `apps/web/src/admin/kit/script.ts` | The Windows script that copies the chosen originals |
| `apps/web/src/admin/kit/kit.test.ts` | Kit rules, and the script run for real on Windows |
| `apps/web/src/pages/gallery.astro` | The customer’s gallery page |
| `apps/web/src/gallery/GalleryApp.tsx` | PIN form, counter, filter and picks |
| `apps/web/src/gallery/Grid.tsx` | The photo grid |
| `apps/web/src/gallery/Lightbox.tsx` | One photo, large |
| `apps/web/src/gallery/Heart.tsx` | The heart icon |
| `apps/web/src/gallery/SendDialog.tsx` | Customer: the confirm screen before sending a selection |
| `apps/web/src/gallery/download.ts` | Customer downloads: JPG copies, single or ZIP in parts |
| `apps/web/src/gallery/download.test.ts` | Names and parts of a download |
| `apps/web/src/gallery/Downloads.tsx` | Customer: the "Download my selection" buttons |
| `apps/web/src/gallery/api.ts` | The gallery’s API calls and photo addresses |
| `apps/web/src/gallery/saver.ts` | Autosave: collect taps, retry |
| `apps/web/src/gallery/saver.test.ts` | Tests for autosave |
| `apps/web/src/gallery/gallery.css` | Gallery styles |
| `apps/web/public/_headers` | Pages headers for the gallery page |
| `apps/web/e2e/site/gallery.spec.ts` | E2E: PIN, picking, coming back, 1,000 photos |
| `apps/web/e2e/site/galleryKit.ts` | Makes a gallery with photos for e2e |
| `apps/api/src/modules/galleries/billing.ts` | What a gallery needs from bookings to charge for extra photos |
| `apps/api/src/modules/galleries/cleanup.ts` | Deleting a gallery, the daily reminders and automatic deletion |
| `apps/api/src/modules/galleries/cleanup.test.ts` | Delivery, delete, reminders, storage block, cache purge |
| `apps/api/src/modules/galleries/compose.ts` | Wires the gallery service to the environment |
| `apps/api/src/modules/galleries/README.md` | What the module owns |
| `apps/api/src/modules/galleries/galleries.test.ts` | Tests: creating, PIN storage, settings, access |
| `packages/media/src/folder.ts` | A picked or dropped folder as a list of photos |
| `packages/media/src/folder.test.ts` | Tests for folder reading |
| `packages/media/src/folderQueue.ts` | Folder upload: slots, three at a time, retry, resume, time left |
| `packages/media/src/folderQueue.test.ts` | Tests for the folder upload and resume |
| `packages/media/src/prepare.ts` | One photo through the image worker, with the page canvas as fallback |
| `packages/media/src/galleryPrepare.ts` | Gallery preview and thumbnail in image workers |
| `apps/web/src/admin/upload/gallery.ts` | The folder upload wired to the API |
| `apps/web/src/admin/upload/FolderUploader.tsx` | Admin: choose or drop a folder, progress |
| `apps/web/src/admin/screens/Galleries.tsx` | Admin: gallery list and one gallery |
| `apps/web/src/admin/screens/GalleryAlerts.tsx` | Admin: storage meter and gallery reminders |
| `apps/web/src/admin/screens/GalleryFinish.tsx` | Admin: delivery link and deleting a gallery |
| `apps/web/src/admin/screens/GalleryForm.tsx` | Admin: PIN, limit, price, downloads form |
| `apps/web/src/admin/screens/GallerySection.tsx` | The gallery part of a booking |
| `apps/web/e2e/admin/galleries.spec.ts` | E2E: the owner makes and changes a gallery |
| `apps/web/e2e/done-when/selection.spec.ts` | 100 of 1,000 picked reach the studio as copied originals |
| `apps/web/e2e/load/upload.spec.ts` | 300 camera-size photos: upload time and browser memory (run on request) |

### Booking rules: `packages/booking-core/src` (module, see its README.md)

| File | Purpose |
|---|---|
| `packages/booking-core/src/index.ts` | Public entry point of `@studio/booking-core` |
| `packages/booking-core/src/pricing.ts` | `estimate()`: the price rules (pure) |
| `packages/booking-core/src/capacity.ts` | Free teams per date, shortfall dates (pure) |
| `packages/booking-core/src/window.ts` | Booking window and day arithmetic (pure) |
| `packages/booking-core/src/priceVersion.ts` | Price-version and quote check behind `price_changed` (pure) |
| `packages/booking-core/src/bookingStatus.ts` | Booking statuses as a transition table and one pure `transition()` (used by Phase 3) |
| `packages/booking-core/src/refund.ts` | Refund tiers: validation and the suggested refund from a booking's frozen tiers (pure) |
| `packages/booking-core/src/advance.ts` | Advance amount (percent or fixed) and the rules for a custom advance on one booking (pure) |
| `packages/booking-core/src/receiptNumber.ts` | Financial-year receipt and refund-note numbers `PREFIX/YY-YY/NNNN` (pure) |
| `packages/booking-core/src/gst.ts` | Receipt or tax invoice, tax split inclusive/exclusive (pure) |
| `packages/booking-core/src/paymentStatus.ts` | Derived payment status and the next amount due (pure) |
| `packages/booking-core/src/adjustments.ts` | Billing adjustments: discount, extra charge, different total (pure) |
| `packages/booking-core/src/phone.ts` | Phone numbers to one stored form (10-digit Indian mobile, or + international) |
| `packages/booking-core/src/phone.test.ts` | Unit tests |
| `packages/booking-core/src/bookingCode.ts` | Booking code from an unambiguous alphabet, phone mask (pure) |
| `packages/booking-core/src/dates.ts` | IST dates, UTC timestamps, days between two dates |
| `packages/booking-core/src/money.ts` | Integer paise and rupee formatting |
| `packages/booking-core/src/*.test.ts` | Unit tests next to each file |

### API: `apps/api`

| File | Purpose |
|---|---|
| `apps/api/src/index.ts` | Worker entry: fetch and scheduled handlers |
| `apps/api/src/app.ts` | Builds the Hono app and mounts every route |
| `apps/api/src/env.ts` | Worker bindings and config types |
| `apps/api/src/cron.ts` | Hourly clean-up and the 5-minute rebuild trigger |
| `apps/api/src/db/schema.ts` | Drizzle table definitions (source for migrations) |
| `apps/api/src/lib/clock.ts` | Clock port: `systemClock`, `fixedClock` for tests |
| `apps/api/src/lib/db.ts` | Small D1 helpers (next sort order) |
| `apps/api/src/lib/email.ts` | Mailer port and email sender (local log, Resend later) |
| `apps/api/src/lib/http.ts` | `ApiError`, `parseBody`, public cache middleware |
| `apps/api/src/lib/resend.ts` | Sends one email through Resend |
| `apps/api/src/lib/resend.test.ts` | Resend adapter and mailer choice, with a faked fetch |
| `apps/api/src/lib/ratelimit.ts` | Rate limits: the production binding, in memory locally |
| `apps/api/src/lib/ratelimit.test.ts` | Production uses the binding and wrangler.toml declares it |
| `apps/api/test/raw.d.ts` | Types for reading a file as text in tests |
| `apps/api/src/modules/events/index.ts` | Public entry point of the event bus module (see its README.md) |
| `apps/api/src/modules/events/bus.ts` | In-process event bus: `on`, `emit`, failing handlers never break the emitter |
| `apps/api/src/modules/events/events.ts` | The app's event names and payloads |
| `apps/api/src/modules/events/bus.test.ts` | Unit tests |
| `apps/api/src/modules/auth/index.ts` | Public entry point of the auth module (see its README.md) |
| `apps/api/src/modules/auth/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/auth/repository.ts` | All SQL for the module |
| `apps/api/src/modules/auth/service.ts` | The module's rules (factory function; takes repository, clock, events) |
| `apps/api/src/modules/auth/routes.ts` | Hono routes (thin: parse, call the service, answer) |
| `apps/api/src/modules/auth/compose.ts` | Wires the service to this Worker's bindings |
| `apps/api/src/modules/auth/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/auth/session.ts` | Session cookie, `requireAdmin`, origin check |
| `apps/api/src/modules/auth/crypto.ts` | Password hashing and token helpers (WebCrypto) |
| `apps/api/src/modules/auth/crypto.test.ts` | Unit tests |
| `apps/api/src/modules/auth/auth.test.ts` | Sign-in, lockout, reset, session tests |
| `apps/api/src/modules/notifications/index.ts` | Public exports of the notifications module |
| `apps/api/src/modules/notifications/compose.ts` | Wires the notifications service to the Worker |
| `apps/api/src/modules/notifications/repository.ts` | Read-only SQL for the emails |
| `apps/api/src/modules/notifications/service.ts` | Event listeners that send the mails, and the daily reminder |
| `apps/api/src/modules/notifications/templates.ts` | The words of every email, customer and owner |
| `apps/api/src/modules/notifications/notifications.test.ts` | Tests for every email and the daily reminder |
| `apps/api/src/modules/rebuild/index.ts` | Public entry point of the rebuild module (see its README.md) |
| `apps/api/src/modules/rebuild/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/rebuild/repository.ts` | All SQL for the module |
| `apps/api/src/modules/rebuild/service.ts` | The module's rules (factory function; takes repository, clock, events) |
| `apps/api/src/modules/rebuild/routes.ts` | Hono routes (thin: parse, call the service, answer) |
| `apps/api/src/modules/rebuild/compose.ts` | Wires the service to this Worker's bindings |
| `apps/api/src/modules/rebuild/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/rebuild/rebuild.test.ts` | Unit and route tests |
| `apps/api/src/modules/media/index.ts` | Public entry point of the media module (see its README.md) |
| `apps/api/src/modules/media/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/media/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/media/photos.ts` | Public photo shapes and media URLs |
| `apps/api/src/modules/media/photos.test.ts` | Unit tests |
| `apps/api/src/modules/media/webp.ts` | Checks that an upload is a real WebP |
| `apps/api/src/modules/media/storage.ts` | Streams uploads into R2, checks all sizes, deletes |
| `apps/api/src/modules/portfolio/index.ts` | Public entry point of the portfolio module (see its README.md) |
| `apps/api/src/modules/portfolio/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/portfolio/repository.ts` | All SQL for the module |
| `apps/api/src/modules/portfolio/service.ts` | The module's rules (factory function; takes repository, clock, events) |
| `apps/api/src/modules/portfolio/routes.ts` | Hono routes (thin: parse, call the service, answer) |
| `apps/api/src/modules/portfolio/compose.ts` | Wires the service to this Worker's bindings |
| `apps/api/src/modules/portfolio/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/portfolio/publicRoutes.ts` | Read-only categories, stories, films for the build |
| `apps/api/src/modules/portfolio/uploads.test.ts` | Upload slot and housekeeping tests |
| `apps/api/src/modules/portfolio/category-photos.test.ts` | Category photos and cover tests |
| `apps/api/src/modules/studio/index.ts` | Public entry point of the studio module (see its README.md) |
| `apps/api/src/modules/studio/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/studio/repository.ts` | All SQL for the module |
| `apps/api/src/modules/studio/service.ts` | The module's rules (factory function; takes repository, clock, events) |
| `apps/api/src/modules/studio/routes.ts` | Hono routes (thin: parse, call the service, answer) |
| `apps/api/src/modules/studio/compose.ts` | Wires the service to this Worker's bindings |
| `apps/api/src/modules/studio/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/ordering/index.ts` | Public entry point of the ordering module (see its README.md) |
| `apps/api/src/modules/ordering/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/ordering/repository.ts` | All SQL for the module |
| `apps/api/src/modules/ordering/service.ts` | The module's rules (factory function; takes repository, clock, events) |
| `apps/api/src/modules/ordering/routes.ts` | Hono routes (thin: parse, call the service, answer) |
| `apps/api/src/modules/ordering/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/payments/index.ts` | Public entry point of the payments module (see its README.md) |
| `apps/api/src/modules/payments/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/payments/repository.ts` | All SQL for the payment and booking settings |
| `apps/api/src/modules/payments/service.ts` | Settings, next numbers, document type, public options (no account numbers) |
| `apps/api/src/modules/payments/routes.ts` | `GET/PUT /payment-settings` (admin), `GET /payment-options` (public, live) |
| `apps/api/src/modules/payments/compose.ts` | The service wired to the Worker's D1 |
| `apps/api/src/modules/payments/payments.test.ts` | Tests: validation, defaults, public options, no leaks |
| `apps/api/src/modules/payments/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/bookings/extraCharge.ts` | The extra-photo charge on a booking total, as batch statements |
| `apps/api/src/modules/bookings/index.ts` | Public entry point of the bookings module (see its README.md) |
| `apps/api/src/modules/bookings/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/bookings/repository.ts` | All SQL: the guarded booking batch, unpaid counts, hold expiry, quote requests |
| `apps/api/src/modules/bookings/adminRepository.ts` | SQL for the owner's side: queue, lists, detail, verify with receipt number in one batch, reject, price and advance changes, quote requests |
| `apps/api/src/modules/bookings/adminService.ts` | Verify / reject / cash with receipts and GST, billing adjustments, custom advance, quote requests, owner-made bookings |
| `apps/api/src/modules/dashboard/index.ts` | Public API of the dashboard module |
| `apps/api/src/modules/dashboard/routes.ts` | Summary and revenue routes |
| `apps/api/src/modules/dashboard/service.ts` | Puts the owner’s figures together |
| `apps/api/src/modules/dashboard/repository.ts` | Read-only SQL for the figures |
| `apps/api/src/modules/dashboard/compose.ts` | Wires the dashboard to the Worker |
| `apps/api/src/modules/dashboard/README.md` | What the figures mean |
| `apps/api/src/modules/dashboard/dashboard.test.ts` | Money and event figures |
| `packages/booking-core/src/dashboard.ts` | Splitting money by team, months, financial year |
| `packages/booking-core/src/dashboard.test.ts` | Tests for the dashboard arithmetic |
| `apps/api/src/modules/bookings/reschedule.ts` | The owner moves a booking: one atomic batch |
| `apps/api/src/modules/bookings/reschedule.test.ts` | Reschedule rules, race and refund |
| `apps/api/src/modules/bookings/balance.test.ts` | Balance reminder and paying after completion |
| `apps/api/src/modules/bookings/ledger.ts` | Payments ledger query |
| `apps/api/src/modules/bookings/ledger.test.ts` | Ledger and bookings list filters |
| `apps/api/src/modules/bookings/teamDays.ts` | Team assignment on booked days |
| `apps/api/src/modules/bookings/teamDays.test.ts` | Team assignment rules |
| `apps/api/src/modules/enquiries/index.ts` | Public API of the enquiries module |
| `apps/api/src/modules/enquiries/routes.ts` | Contact form and owner list routes |
| `apps/api/src/modules/enquiries/service.ts` | Rate limit, robot check, store, announce |
| `apps/api/src/modules/enquiries/repository.ts` | Enquiry SQL |
| `apps/api/src/modules/enquiries/compose.ts` | Wires enquiries to the Worker |
| `apps/api/src/modules/enquiries/README.md` | What an enquiry is |
| `apps/api/src/modules/enquiries/enquiries.test.ts` | Enquiry rules |
| `apps/api/src/modules/bookings/completion.ts` | Marking finished bookings completed |
| `apps/api/src/modules/bookings/completion.test.ts` | Completion by the daily job and by hand |
| `apps/api/src/modules/bookings/documents.ts` | Data for receipt and refund-note PDFs |
| `apps/api/src/modules/bookings/customerSnapshot.test.ts` | Each booking keeps its own name and email |
| `apps/api/src/modules/bookings/place.ts` | Writes a planned booking through the capacity guard (customers and the owner share it) |
| `apps/api/src/modules/bookings/cancel.test.ts` | Tests for cancellation, refunds and reschedule requests |
| `apps/api/src/modules/bookings/admin.test.ts` | Tests for the owner's side |
| `apps/api/src/modules/bookings/service.ts` | Create a booking (price check, limits, holds), quote requests, expire holds |
| `apps/api/src/modules/bookings/routes.ts` | `POST /bookings`, `POST /quote-requests`, `GET /bookings/:code`, `POST /bookings/:code/payments`, `PUT …/payments/:id/screenshot` (public, live) |
| `apps/api/src/modules/bookings/compose.ts` | The service wired to D1, prices, settings, Turnstile |
| `apps/api/src/modules/bookings/bookings.test.ts` | Tests: holds, price_changed, capacity race, expiry, limits, Turnstile, quote requests |
| `apps/api/src/modules/bookings/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/lib/turnstile.ts` | Turnstile human check as a port (real siteverify, offline stand-in) |
| `apps/api/src/lib/iphash.ts` | HMAC-SHA256 of a client IP with `IP_HASH_SECRET` (what is stored instead of an address) |
| `apps/api/src/modules/packages/index.ts` | Public entry point of the packages module (see its README.md) |
| `apps/api/src/modules/packages/errors.ts` | Error codes this module raises |
| `apps/api/src/modules/packages/repository.ts` | All SQL for the module |
| `apps/api/src/modules/packages/service.ts` | The module's rules (factory function; takes repository, clock, events) |
| `apps/api/src/modules/packages/routes.ts` | Hono routes (thin: parse, call the service, answer) |
| `apps/api/src/modules/packages/compose.ts` | Wires the service to this Worker's bindings |
| `apps/api/src/modules/packages/README.md` | Purpose, public API, dependencies, config, how to copy |
| `apps/api/src/modules/packages/catalog.test.ts` | Catalog, availability, estimate tests |
| `apps/api/src/routes/dev.ts` | Dev-only routes (media, benchmarks) |
| `apps/api/migrations/*.sql` | Database migrations, applied in order |
| `apps/api/test/*.ts` | API tests (Vitest, local D1/R2) |
| `apps/api/scripts/admin.mjs` | Creates the first admin user |
| `apps/api/scripts/rebuild-watcher.mjs` | Local stand-in for the Pages deploy hook |
| `apps/api/drizzle.config.ts` | Drizzle migration config |
| `apps/api/vitest.config.ts` | API test config |
| `apps/api/wrangler.toml` | Worker config (bindings, cron, source maps) |

### Web: pages, components, styles

| File | Purpose |
|---|---|
| `apps/web/astro.config.mjs` | Astro config, dev proxy, source maps |
| `apps/web/playwright.config.ts` | Browser test projects |
| `apps/web/vitest.config.ts` | Web unit test config |
| `apps/web/src/layouts/Base.astro` | Page shell: head, fonts, header, footer, scripts |
| `apps/web/src/pages/index.astro` | Home |
| `apps/web/src/pages/portfolio/index.astro` | Portfolio opening |
| `apps/web/src/pages/portfolio/[category].astro` | One category |
| `apps/web/src/pages/stories/[slug].astro` | One story |
| `apps/web/src/pages/films.astro` | Films |
| `apps/web/src/pages/packages.astro` | Packages with live prices |
| `apps/web/src/pages/estimate.astro` | Price estimator page (hosts the React island) |
| `apps/web/src/pages/about.astro` | About |
| `apps/web/src/pages/contact.astro` | Contact |
| `apps/web/src/pages/demo.astro` | Booking card demo |
| `apps/web/src/pages/404.astro` | Not found |
| `apps/web/src/pages/admin/index.astro` | Admin shell (React app) |
| `apps/web/src/pages/design-options/**/*.astro` | Design exploration pages (to be removed) |
| `apps/web/src/pages/design-options/_photos.ts` | Photos for the design exploration pages |
| `apps/web/src/pages/design-options/_*.astro` | Shared parts of the design exploration pages |
| `apps/web/src/pages/design-options/index.astro` | Index of the design exploration pages |
| `apps/web/src/components/CategoryNav.astro` | Category pills |
| `apps/web/src/components/ContactButtons.astro` | Call and WhatsApp buttons |
| `apps/web/src/components/Ending.astro` | Closing invitation (E14) |
| `apps/web/src/components/Film.astro` | Click-to-load film |
| `apps/web/src/components/Footer.astro` | Footer |
| `apps/web/src/components/Header.astro` | Header and navigation |
| `apps/web/src/components/IntroCover.astro` | Covers first paint for the intro |
| `apps/web/src/components/Lightbox.astro` | Full-screen photo viewer markup |
| `apps/web/src/components/PhotoWall.astro` | Portfolio opening wall |
| `apps/web/src/components/Reels.astro` | Films opening strips |
| `apps/web/src/components/StoryCard.astro` | Story card |
| `apps/web/src/components/ViewSwitch.astro` | Portfolio / films switch |
| `apps/web/src/components/Wordmark.astro` | Studio name |
| `apps/web/src/data/booking-demo.ts` | Demo booking numbers |
| `apps/web/src/data/photos.ts` | Placeholder artwork list |
| `apps/web/src/styles/global.css` | Base styles and tokens |
| `apps/web/src/styles/site.css` | Public site styles (imports the ui tokens and base, then brand.css) |
| `apps/web/src/styles/brand.css` | The studio's colours: the one place to restyle the site |
| `apps/web/src/styles/lightbox.css` | Viewer styles |
| `apps/web/src/styles/fonts-v2.css` | Self-hosted fonts |
| `apps/web/src/lib/api.ts` | Build-time API client |
| `apps/web/src/pages/book.astro` | Book online: package and dates, details, how to pay; or ask for a custom quote |
| `apps/web/src/pages/booking.astro` | The customer’s booking page (/booking/?c=CODE) |
| `apps/web/src/booking/Book.tsx` | /book: estimator, then details and payment method; price changes and taken dates |
| `apps/web/src/booking/QuoteForm.tsx` | Request a custom quote |
| `apps/web/src/booking/BookingPage.tsx` | Status, timeline, summary, notices, petals on confirmation |
| `apps/web/src/booking/PayPanel.tsx` | Payment instructions, UPI QR (loaded on demand), reference and screenshot |
| `apps/web/src/booking/Actions.tsx` | Cancel and request new dates, with the booking phone |
| `apps/web/src/booking/Documents.tsx` | Receipts and refund notes to download |
| `apps/web/src/booking/Policy.tsx` | The refund policy, shown before and after booking |
| `apps/web/src/booking/Field.tsx` | A labelled form control with hint and error |
| `apps/web/src/booking/Turnstile.tsx` | Cloudflare’s human check (stand-in without a site key) |
| `apps/web/src/booking/http.ts` | The customer’s API calls and their errors |
| `apps/web/src/booking/types.ts` | Shapes of the public booking API |
| `apps/web/src/booking/words.ts` | Field messages, policy sentences, headlines, timeline |
| `apps/web/src/booking/words.test.ts` | Tests for those |
| `apps/web/src/booking/booking.css` | Styles for the booking pages |
| `apps/web/src/documents/model.ts` | What a receipt or refund note says, as data |
| `apps/web/src/documents/model.test.ts` | Tests for the receipt and refund-note content |
| `apps/web/src/documents/pdf.ts` | Makes and downloads the PDF: real text, or the picture fallback |
| `apps/web/src/documents/layout.ts` | Where everything on a receipt goes, shared by both PDF writers |
| `apps/web/src/documents/textPdf.ts` | The text PDF (pdf-lib + fontkit, font subset) |
| `apps/web/src/documents/picturePdf.ts` | The fallback for other scripts: the page drawn as a picture |
| `apps/web/src/documents/fonts.ts` | Fetches the font files for the text PDF |
| `apps/web/src/documents/pdf.test.ts` | Text can be extracted; other scripts use the fallback |
| `apps/web/src/admin/screens/Calendar.tsx` | Owner calendar: teams, holds, bookings, closed dates |
| `apps/web/src/admin/screens/MoveDates.tsx` | Move-to-new-dates dialog |
| `apps/web/src/admin/screens/BalanceReminder.tsx` | Balance due: email and WhatsApp reminder |
| `apps/web/src/admin/screens/Enquiries.tsx` | Owner’s enquiry list |
| `apps/web/src/admin/screens/Ledger.tsx` | Payments ledger screen with CSV download |
| `apps/web/src/admin/lib/csv.ts` | CSV that opens correctly in Excel |
| `apps/web/src/admin/lib/csv.test.ts` | CSV escaping |
| `apps/web/src/admin/screens/DayTeams.tsx` | Team picker on a booking’s dates |
| `apps/web/src/admin/screens/Dashboard.tsx` | Admin home: figures, waiting items, teams, upcoming events, refunds |
| `apps/web/src/admin/screens/RevenueChart.tsx` | Money received by month, bars and table |
| `apps/web/src/admin/screens/summary.ts` | Shape of the dashboard figures and the tab count |
| `apps/web/src/admin/lib/months.ts` | Month stepping and the chart scale |
| `apps/web/src/admin/lib/months.test.ts` | Tests for months and scale |
| `apps/web/e2e/admin/enquiries.spec.ts` | Contact form to owner list, in the browser |
| `apps/web/src/booking/EnquiryForm.tsx` | Contact page message form |
| `packages/shared/src/enquiries.ts` | Enquiry request shapes |
| `apps/api/migrations/0011_enquiries.sql` | Enquiries table |
| `apps/web/e2e/admin/dashboard.spec.ts` | Dashboard browser test |
| `apps/web/src/admin/screens/AdminDocuments.tsx` | The owner’s receipt and refund-note downloads |
| `apps/web/src/lib/site.ts` | The API client for this build |
| `apps/web/src/lib/embed.ts` | Click-to-load video players |
| `apps/web/src/lib/spreads.ts` | Photo spread layout |
| `apps/web/src/lib/story.ts` | Which photo goes where on a story page |
| `apps/web/src/lib/view.ts` | Text to paragraphs |
| `apps/web/src/lib/wall.ts` | Photo wall selection |
| `apps/web/src/lib/*.test.ts` | Unit tests next to each file |
| `apps/web/src/scripts/main.ts` | Starts every page script |
| `apps/web/src/scripts/intro.ts` | Shutter intro |
| `apps/web/src/scripts/petals.ts` | Petals canvas |
| `apps/web/src/scripts/cursor.ts` | Viewfinder cursor |
| `apps/web/src/scripts/carousel.ts` | Carousel |
| `apps/web/src/scripts/booking.ts` | Booking card demo script |
| `apps/web/src/scripts/format.ts` | Demo page formatting helpers |
| `apps/web/src/scripts/prints.ts` | Prints section script |
| `apps/web/src/scripts/live-prices.ts` | Replaces static prices with live ones |

### Web: motion

| File | Purpose |
|---|---|
| `apps/web/src/motion/site.ts` | Every page: binds smooth scroll and the theme toggle |
| `apps/web/src/motion/index.ts` | The site's registry: standard effects plus the studio's own |
| `apps/web/src/motion/effects.ts` | Studio-specific effects: prints, words, zoom-through, swirl, phase stage, envelope, petals, carousel |
| `apps/web/src/motion/home.ts` | Home page effects |
| `apps/web/src/motion/hero.ts` | Hero focus-pull |
| `apps/web/src/motion/portfolio.ts` | Portfolio and category pages |
| `apps/web/src/motion/gallery.ts` | Story page viewer and effects |
| `apps/web/src/motion/lightbox.ts` | Photo viewer |
| `apps/web/src/motion/petals.ts` | Marigold petals (Matter.js, on demand) |

### Web: estimator

| File | Purpose |
|---|---|
| `apps/web/src/estimator/Estimator.tsx` | The five-step estimator island |
| `apps/web/src/estimator/Calendar.tsx` | Availability calendar |
| `apps/web/src/estimator/state.ts` | Reducer for every choice, and read/write of the choices in the address bar (pure) |
| `apps/web/src/estimator/state.test.ts` | Unit tests for the reducer and the address-bar helpers |
| `apps/web/src/estimator/types.ts` | Selection and hand-off types |
| `apps/web/src/estimator/useCountUp.ts` | Number that counts to its new value |
| `apps/web/src/estimator/estimator.css` | Estimator styles |

### Web: admin

| File | Purpose |
|---|---|
| `apps/web/src/admin/App.tsx` | Admin shell: sign-in gate, menu, routes |
| `apps/web/src/admin/admin.css` | Admin styles |
| `apps/web/src/admin/api.ts` | Admin API client |
| `apps/web/src/admin/api.test.ts` | Unit tests: sign-out on 401 `AUTH_UNAUTHORIZED`, error details, offline |
| `apps/web/src/admin/queries.ts` | TanStack Query client and `useResource` (one query per resource, retry, `reload`, `setData`) |
| `apps/web/src/admin/session.ts` | Session store (nanostores): who is signed in, `signedOut()` |
| `apps/web/src/admin/notices.ts` | Notice (toast) store (nanostores) |
| `apps/web/src/admin/media.ts` | Photo URLs and studio name |
| `apps/web/src/admin/reorder.tsx` | Reorder: new order shown at once, put back if saving fails |
| `apps/web/src/admin/ui.tsx` | Shared admin components and notices |
| `apps/web/src/admin/lib/status.ts` | "When will the site change?" messages |
| `apps/web/src/admin/screens/Auth.tsx` | Sign-in and reset |
| `apps/web/src/admin/screens/Stories.tsx` | Story list and editor |
| `apps/web/src/admin/screens/Photos.tsx` | A story's photos |
| `apps/web/src/admin/screens/Focus.tsx` | Focus point picker |
| `apps/web/src/admin/screens/portfolio.ts` | Portfolio types shared by the screens |
| `apps/web/src/admin/screens/Categories.tsx` | Categories |
| `apps/web/src/admin/screens/CategoryPhotos.tsx` | All photos of a category, category cover |
| `apps/web/src/admin/screens/Films.tsx` | Films |
| `apps/web/src/admin/screens/Testimonials.tsx` | Testimonials |
| `apps/web/src/admin/screens/Entries.tsx` | List with add, edit, order (films, testimonials) |
| `apps/web/src/admin/screens/Settings.tsx` | Studio settings |
| `apps/web/src/admin/screens/Bookings.tsx` | Bookings: payments to check (with waiting time, over 24 h highlighted), all bookings with search and status |
| `apps/web/src/admin/screens/BookingDetail.tsx` | One booking: mark received / not received, record cash, change price, change advance, share link, log |
| `apps/web/src/admin/screens/NewBooking.tsx` | The owner makes a booking (from a quote request or a phone enquiry) with agreed total and advance |
| `apps/web/src/admin/screens/QuoteRequests.tsx` | Quote requests: make a booking, WhatsApp, decline |
| `apps/web/src/admin/screens/CancelDialogs.tsx` | Approve / direct cancellation with refund amount, and mark a refund paid |
| `apps/web/src/admin/screens/bookingParts.ts` | Shapes, words and links (wa.me, booking link) shared by the bookings screens |
| `apps/web/src/admin/screens/PaymentSettings.tsx` | Payments and bookings: methods, UPI and bank details, holds, refund tiers, prefixes, GST |
| `apps/web/src/admin/screens/More.tsx` | More menu |
| `apps/web/src/admin/screens/catalog.tsx` | Catalog types, getters, shared helpers |
| `apps/web/src/admin/screens/Packages.tsx` | Packages |
| `apps/web/src/admin/screens/Addons.tsx` | Add-ons |
| `apps/web/src/admin/screens/Teams.tsx` | Teams |
| `apps/web/src/admin/screens/Dates.tsx` | Date limits |
| `apps/web/src/admin/screens/Rules.tsx` | Window, advance, travel zones |
| `apps/web/src/admin/upload/Uploader.tsx` | Photo picker and progress |
| `apps/web/src/admin/upload/browser.ts` | Gives the media package this app's API calls, sign-in handling and image worker |
| `apps/web/src/admin/**/*.test.ts` | Unit tests next to each file |

### Web: scripts and tests

| File | Purpose |
|---|---|
| `apps/web/scripts/with-api.mjs` | Runs a command with a throwaway local API |
| `apps/web/scripts/e2e-run.mjs` | Builds and runs the Playwright suites |
| `apps/web/scripts/phone.mjs` | Local stack for a phone or this computer |
| `apps/web/scripts/backfill-960.mjs` | One-off: make the 960 px copy of older photos |
| `apps/web/scripts/seed.mjs` | Placeholder content through the admin API |
| `apps/web/scripts/gen-art.mjs` | Placeholder artwork |
| `apps/web/scripts/design-photos.mjs` | Copies local test photos (never committed) |
| `apps/web/e2e/*.ts` | Shared Playwright helpers (sign-in, accessibility scan, layout checks) |
| `apps/web/e2e/**/*.ts` | Playwright tests (site, admin, done-when) and their fixtures |
