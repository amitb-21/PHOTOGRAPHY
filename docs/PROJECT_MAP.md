# Project map

Where everything is, what each file is for, and how a request travels through the code.
**Rule (CLAUDE.md): every new file is added here in the same commit.** `pnpm map:check` fails if a source file is
missing from this map, or if this map lists a file that is gone.

Other checks: `pnpm deps:check` (module boundaries and circular imports, dependency-cruiser) and
`pnpm deps:graph` (rewrites `docs/deps/*.md` and the module table below).

## 1. Modules

A **module** is a folder with one `index.ts` entry point. Other code imports a module only through that entry point
(`@studio/<name>` for packages, `modules/<feature>/index.ts` for API features). `.dependency-cruiser.cjs` enforces it.
Modules hold no studio-specific names, colours or copy; those live in one site config file.

<!-- deps:begin -->
| Module | Folder | Imports | Imported by |
|---|---|---|---|
| `pkg-booking-core` | `packages/booking-core/` | none | `api-core`, `api-routes`, `pkg-shared`, `web-admin`, `web-estimator`, `web-lib`, `web-scripts` |
| `pkg-payments` | `packages/payments/` | none | none |
| `pkg-shared` | `packages/shared/` | `pkg-booking-core` | `api-core`, `api-routes`, `web-admin`, `web-estimator`, `web-lib` |
| `api-events` | `apps/api/src/modules/events/` | none | none |
| `api-core` | `apps/api/src/lib/` | `apps/api/src/env.ts`, `pkg-booking-core`, `pkg-shared` | `api-routes`, `apps/api/src/app.ts`, `apps/api/src/cron.ts` |
| `api-routes` | `apps/api/src/routes/` | `api-core`, `apps/api/src/env.ts`, `pkg-booking-core`, `pkg-shared` | `apps/api/src/app.ts` |
| `web-admin` | `apps/web/src/admin/` | `pkg-booking-core`, `pkg-shared`, `web-lib` | none |
| `web-estimator` | `apps/web/src/estimator/` | `pkg-booking-core`, `pkg-shared` | none |
| `web-motion` | `apps/web/src/motion/` | `web-lib`, `web-scripts` | `web-scripts` |
| `web-lib` | `apps/web/src/lib/` | `pkg-booking-core`, `pkg-shared` | `web-admin`, `web-motion` |
| `web-scripts` | `apps/web/src/scripts/` | `apps/web/src/data`, `pkg-booking-core`, `web-motion` | `web-motion` |
<!-- deps:end -->

Graphs: [all modules](deps/overall.md), and one per module in `docs/deps/`.

## 2. Request flows

**Public page (static):** browser → Cloudflare Pages serves prebuilt HTML (built by `apps/web` from `GET /api/public/*`
at build time) → page script (`apps/web/src/scripts/main.ts`) adds motion. No server work per visit.

**Live data on a public page** (`/packages`, `/estimate`): browser → `apps/web/src/scripts/live-prices.ts` or the
`Estimator` island → `GET /api/prices`, `GET /api/availability`, `POST /api/estimate` → `apps/api/src/routes/live.ts` →
`apps/api/src/lib/catalog.ts` (reads D1) → `packages/booking-core` pricing and capacity functions → JSON (`Cache-Control: no-store`).

**Admin change** (e.g. save a package): browser → `apps/web/src/admin/screens/Packages.tsx` → `admin/api.ts` →
`PUT /api/admin/packages/:id` → `apps/api/src/routes/admin/index.ts` (session check) → `routes/admin/catalog.ts`
(validates with a Zod schema from `packages/shared`) → D1 (`packages`, `package_addons`) → `lib/catalog.ts`
`bumpPriceVersion` → `lib/rebuild.ts` (asks for a site rebuild).

**Photo upload:** browser → `admin/upload/Uploader.tsx` → `admin/upload/queue.ts` → image worker
(`upload/worker.ts`, `render.ts`: resize and WebP in the browser) → `PUT /api/admin/uploads/:photoBase/:size` →
`routes/admin/photos.ts` → R2 (`photos/<id>-<size>.webp`) and D1 (`photos`).

**Sign-in:** browser → `admin/screens/Auth.tsx` → `POST /api/admin/auth/login` → `routes/auth.ts` → `lib/crypto.ts`
(PBKDF2) and `lib/ratelimit.ts` → D1 (`admin_users`, `sessions`, `login_failures`) → `lib/session.ts` (cookie).

**Site rebuild:** any public-facing admin save → `lib/rebuild.ts` flags it → cron (`cron.ts`, every 5 min) or an
immediate call posts to the Pages deploy hook (secret `REBUILD_HOOK_URL`). Locally the hook is
`apps/api/scripts/rebuild-watcher.mjs`.

## 3. Where to look

| Problem | Look at |
|---|---|
| A price on the site is wrong | `packages/booking-core/src/pricing.ts` (the rules), `apps/api/src/lib/catalog.ts` (what is read), then `routes/live.ts` |
| "This date is full" but it should not be | `packages/booking-core/src/capacity.ts`, `apps/api/src/lib/catalog.ts` `tierLoad` (holds, blocks), table `date_blocks` |
| A date outside 7 days to 18 months | `packages/booking-core/src/window.ts`, settings `min_lead_days` / `max_horizon_months` |
| A price changed but the old one still shows | `price_version` bump in `lib/catalog.ts`; static pages never decide prices (`apps/web/src/scripts/live-prices.ts`) |
| Admin save does nothing / 4xx | browser network tab, then the route in `apps/api/src/routes/admin/*.ts`, Zod schema in `packages/shared/src/schemas.ts` or `catalog.ts` |
| Signed out unexpectedly / locked out | `routes/auth.ts`, `lib/session.ts`, `lib/ratelimit.ts` |
| Photo upload fails | `admin/upload/*` (browser side), `routes/admin/photos.ts` (server), `lib/webp.ts` (file check) |
| Photo is cropped badly | focus point: `admin/screens/Focus.tsx`, `lib/focal.ts` |
| Site did not update after a save | `lib/rebuild.ts`, `cron.ts`, secret `REBUILD_HOOK_URL`, `rebuild_requests` in settings |
| Page looks wrong without JavaScript | the `.astro` page, then `styles/*.css`; motion hides nothing until JS runs (`motion/v2.ts`) |
| An animation is janky or missing | the effect in `apps/web/src/motion/`, reduced motion check in `motion/lib.ts` |
| Migration problem | `apps/api/migrations/`, `apps/api/src/db/schema.ts` (never edit an applied migration) |
| A stack trace | source maps are on: Worker (`upload_source_maps` in `wrangler.toml`) and the web build (`build.sourcemap`) |

## 4. Error codes

API errors are `{ error: { code, message } }`. Codes are listed here with the file that raises them.

| Code | Raised in |
|---|---|
| _filled in when the API is split into feature modules (refactor step 4)_ | |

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
| `docs/NEEDS_OWNER_ACCOUNT.md` | What needs the owner's accounts |
| `docs/PROJECT_MAP.md` | This file |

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
| `packages/shared/src/public.ts` | Shapes of `GET /api/public/*` responses |
| `packages/shared/src/slug.ts` | URL slugs |
| `packages/shared/src/contact.ts` | WhatsApp and phone link helpers |
| `packages/shared/src/video.ts` | Privacy-friendly video embed URLs |
| `packages/shared/src/*.test.ts` | Unit tests next to each file |

### Booking rules: `packages/booking-core/src` (module, see its README.md)

| File | Purpose |
|---|---|
| `packages/booking-core/src/index.ts` | Public entry point of `@studio/booking-core` |
| `packages/booking-core/src/pricing.ts` | `estimate()`: the price rules (pure) |
| `packages/booking-core/src/capacity.ts` | Free teams per date, shortfall dates (pure) |
| `packages/booking-core/src/window.ts` | Booking window and day arithmetic (pure) |
| `packages/booking-core/src/priceVersion.ts` | Price-version and quote check behind `price_changed` (pure) |
| `packages/booking-core/src/bookingStatus.ts` | Booking statuses as a transition table and one pure `transition()` (used by Phase 3) |
| `packages/booking-core/src/dates.ts` | IST dates and UTC timestamps |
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
| `apps/api/src/lib/catalog.ts` | Reads packages, add-ons, tier load, price version |
| `apps/api/src/lib/crypto.ts` | Password hashing and token helpers (WebCrypto) |
| `apps/api/src/lib/db.ts` | Small D1 helpers (next sort order) |
| `apps/api/src/lib/email.ts` | Email sender (local log, Resend later) |
| `apps/api/src/lib/http.ts` | JSON body parsing and error responses |
| `apps/api/src/lib/media.ts` | Public photo shapes and media URLs |
| `apps/api/src/lib/ratelimit.ts` | Rate limits |
| `apps/api/src/lib/rebuild.ts` | Asks for a site rebuild |
| `apps/api/src/lib/session.ts` | Session cookie |
| `apps/api/src/lib/webp.ts` | Checks that an upload is a real WebP |
| `apps/api/src/modules/events/index.ts` | Public entry point of the event bus module (see its README.md) |
| `apps/api/src/modules/events/bus.ts` | In-process event bus: `on`, `emit`, failing handlers never break the emitter |
| `apps/api/src/modules/events/events.ts` | The app's event names and payloads |
| `apps/api/src/modules/events/bus.test.ts` | Unit tests |
| `apps/api/src/routes/auth.ts` | Sign-in, sign-out, password reset |
| `apps/api/src/routes/public.ts` | Read-only content for the build |
| `apps/api/src/routes/live.ts` | Live prices, availability and estimate |
| `apps/api/src/routes/dev.ts` | Dev-only routes (media, benchmarks) |
| `apps/api/src/routes/admin/index.ts` | Admin router and session check |
| `apps/api/src/routes/admin/content.ts` | Categories, films, testimonials, reorder |
| `apps/api/src/routes/admin/stories.ts` | Stories |
| `apps/api/src/routes/admin/photos.ts` | Photo upload slots and photo edits |
| `apps/api/src/routes/admin/catalog.ts` | Tiers, teams, packages, add-ons, date limits, pricing rules |
| `apps/api/src/routes/admin/rebuild.ts` | "Rebuild site" button |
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
| `apps/web/src/components/Icons.astro` | Icons |
| `apps/web/src/components/IntroCover.astro` | Covers first paint for the intro |
| `apps/web/src/components/Lightbox.astro` | Full-screen photo viewer markup |
| `apps/web/src/components/PhotoWall.astro` | Portfolio opening wall |
| `apps/web/src/components/Pic.astro` | A photo with srcset and focal crop |
| `apps/web/src/components/Reels.astro` | Films opening strips |
| `apps/web/src/components/StoryCard.astro` | Story card |
| `apps/web/src/components/ViewSwitch.astro` | Portfolio / films switch |
| `apps/web/src/components/Wordmark.astro` | Studio name |
| `apps/web/src/data/booking-demo.ts` | Demo booking numbers |
| `apps/web/src/data/photos.ts` | Placeholder artwork list |
| `apps/web/src/styles/global.css` | Base styles and tokens |
| `apps/web/src/styles/site.css` | Public site styles |
| `apps/web/src/styles/lightbox.css` | Viewer styles |
| `apps/web/src/styles/fonts-v2.css` | Self-hosted fonts |
| `apps/web/src/lib/api.ts` | Build-time API client |
| `apps/web/src/lib/site.ts` | The API client for this build |
| `apps/web/src/lib/embed.ts` | Click-to-load video players |
| `apps/web/src/lib/focal.ts` | Focal point and photo shapes |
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
| `apps/web/src/motion/lib.ts` | Reduced-motion check and shared GSAP setup |
| `apps/web/src/motion/site.ts` | Every page: theme toggle and smooth scroll |
| `apps/web/src/motion/scroll.ts` | Lenis smooth scroll |
| `apps/web/src/motion/theme.ts` | Iris theme toggle |
| `apps/web/src/motion/home.ts` | Home page effects |
| `apps/web/src/motion/hero.ts` | Hero focus-pull |
| `apps/web/src/motion/v2.ts` | Design V2 effects, including the packages line-draw |
| `apps/web/src/motion/pages.ts` | One moment per other page |
| `apps/web/src/motion/portfolio.ts` | Portfolio and category pages |
| `apps/web/src/motion/gallery.ts` | Story page viewer and effects |
| `apps/web/src/motion/lightbox.ts` | Photo viewer |
| `apps/web/src/motion/darkroom.ts` | Photos develop as they appear |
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
| `apps/web/src/admin/media.ts` | Photo URLs and studio name |
| `apps/web/src/admin/reorder.tsx` | Reorder with rollback |
| `apps/web/src/admin/ui.tsx` | Shared admin components, notices, load hook |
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
| `apps/web/src/admin/screens/More.tsx` | More menu |
| `apps/web/src/admin/screens/catalog.tsx` | Catalog types, getters, shared helpers |
| `apps/web/src/admin/screens/Packages.tsx` | Packages |
| `apps/web/src/admin/screens/Addons.tsx` | Add-ons |
| `apps/web/src/admin/screens/Teams.tsx` | Teams |
| `apps/web/src/admin/screens/Dates.tsx` | Date limits |
| `apps/web/src/admin/screens/Rules.tsx` | Window, advance, travel zones |
| `apps/web/src/admin/upload/Uploader.tsx` | Photo picker and progress |
| `apps/web/src/admin/upload/queue.ts` | Upload queue state |
| `apps/web/src/admin/upload/browser.ts` | Upload endpoints and image worker |
| `apps/web/src/admin/upload/worker.ts` | Image worker |
| `apps/web/src/admin/upload/render.ts` | Resize to three sizes |
| `apps/web/src/admin/upload/image.ts` | Pure image helpers |
| `apps/web/src/admin/upload/wake.ts` | Screen wake lock |
| `apps/web/src/admin/**/*.test.ts` | Unit tests next to each file |

### Web: scripts and tests

| File | Purpose |
|---|---|
| `apps/web/scripts/with-api.mjs` | Runs a command with a throwaway local API |
| `apps/web/scripts/e2e-run.mjs` | Builds and runs the Playwright suites |
| `apps/web/scripts/phone.mjs` | Local stack for a phone or this computer |
| `apps/web/scripts/seed.mjs` | Placeholder content through the admin API |
| `apps/web/scripts/gen-art.mjs` | Placeholder artwork |
| `apps/web/scripts/design-photos.mjs` | Copies local test photos (never committed) |
| `apps/web/e2e/*.ts` | Shared Playwright helpers (sign-in, accessibility scan, layout checks) |
| `apps/web/e2e/**/*.ts` | Playwright tests (site, admin, done-when) and their fixtures |
