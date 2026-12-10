# ARCHITECTURE

## Overview

```
Customer (phone/laptop) ──► Static pages (Astro on Cloudflare Pages)
        │                         ▲
        └──────► Worker API (Hono) ┘ rebuild via Pages deploy hook on admin save
Studio owner (admin) ──►     │
                             ├──► D1  (bookings, payments, content)
                             ├──► R2  (photos, payment screenshots; served via custom domain)
                             ├──► Cron (hourly: release holds; P6: delete expired galleries)
                             ├──► Resend (emails)
                             └──► Razorpay (Phase 7, optional)
```

## Hosting

| Piece | Service | Notes |
|---|---|---|
| Public site + admin shell | Cloudflare Pages (static Astro build) | Static assets free and unlimited |
| API | Cloudflare Worker (Hono) on route `/api/*` of the same domain | Same origin → no CORS, cookies work |
| Database | D1 | Free: 5 GB total, 500 MB per DB, 5M rows read/day, 100k rows written/day |
| Files | R2 bucket, public read via custom domain (e.g. `img.<domain>`) | Free: 10 GB, no egress fees. `r2.dev` URLs are for dev only |
| Cron | Workers Cron Triggers | Free plan allows 5 per account |
| Email | Resend | Verify the studio domain (DNS) |
| Domain | `.in` or `.com` registered in owner's name | ~₹730/year for `.in` |

Free-plan Worker limits that shape the code: **100,000 requests/day, 10 ms CPU per request.** If ever exceeded, Workers Paid ($5/month) lifts them with no code change.

## Local development vs production

- **Production:** the static site is served by **Cloudflare Pages**; the Hono Worker is attached to the route `/api/*` of the same domain. Photos come from R2 through the custom domain.
- **Local development only:** `wrangler dev` also serves the built site (`apps/web/dist`) as Worker static assets, so the browser sees one origin, as in production. The Worker serving the site is a local convenience and **is not used in production**. The dev-only routes `/media/*` (stand-in for the R2 custom domain) and `/api/dev/*` (mail outbox, PBKDF2 benchmark) answer only when `ENV=development` and return 404 otherwise (tested).
- The session cookie's `Secure` flag comes from config (`ENV=production` or `COOKIE_SECURE=true`), never from the request scheme.
- The local rebuild hook is a Node watcher that runs `astro build`; production calls the Pages deploy hook.

## Repo layout

```
apps/web/                 Astro site (static pages) + the React admin
  src/pages/              public pages, admin shell (src/pages/admin/index.astro)
  src/components/         studio components (header, footer, cards, ending…)
  src/styles/             site.css, brand.css (the studio's colours), fonts-v2.css
  src/motion/             the site's registry (index.ts) and the studio's own effects (effects.ts)
  src/admin/              the admin SPA: screens, queries.ts (TanStack Query), session.ts, notices.ts
  src/estimator/          estimator island (reducer + URL state)
apps/api/                 Hono Worker
  src/app.ts              composition root: mounts every module, wires domain events
  src/modules/<feature>/  auth, rebuild, media, portfolio, studio, ordering, packages, events
  src/lib/                clock, http (ApiError), email (Mailer), db helpers, rate limit
  migrations/             SQL migrations (never edit an applied one)
packages/                 modules you can copy into another project (each has a README.md)
  booking-core/           pure rules: money, dates, window, capacity, pricing, price version, booking status machine
  payments/               PaymentMethod strategy + registry (UPI, bank, cash); Razorpay later
  shared/                 Zod schemas shared by web and api, slug and catalog helpers
  media/                  browser photo pipeline, upload queue, wake lock, focal points
  motion/                 effect registry bound by data-effect, reduced motion in one place
  ui/                     design tokens, base styles, Pic and Icons components
docs/                     this folder; docs/deps/ has generated dependency graphs
```

## Modules and layers

The code is a **modular monolith**: one Worker, one site, but split into feature modules with hard boundaries.

- **A module is a folder with one `index.ts`.** Others import only through it (`@studio/<name>` for packages, `modules/<feature>/index.ts` for API features). dependency-cruiser enforces this, forbids circular imports, forbids a package knowing about an app, and forbids importing test files (`pnpm deps:check`, part of `pnpm lint`).
- **Functional core.** `packages/booking-core` is pure functions on plain data (no I/O): pricing, capacity, the booking window, price-version check, the booking status machine. Easy to test, safe to reuse.
- **API feature layers.** Each module has `routes.ts` (parse, call, answer), `service.ts` (the rules), `repository.ts` (all SQL), `errors.ts`, `compose.ts` (wires the service to the Worker's bindings). Services are factory functions that receive what they need: `createXService({ repo, clock, events })`. No DI framework, no classes.
- **Ports only where a second implementation is real:** `Clock` (system clock, fixed clock in tests), `Mailer` (local log now, Resend later), `PaymentMethod` (UPI, bank, cash now, Razorpay later). Everything else (database, R2) is a plain repository.
- **Payments are a strategy plus a registry** (`packages/payments`): booking logic never knows which method was used.
- **Booking status is an explicit state machine** (`booking-core/bookingStatus.ts`, pure and tested). Wired up in Phase 3.
- **Domain events.** A small in-process bus (`modules/events`): modules announce what happened (`site.changed`, `photo.deleted`; `booking.confirmed` in Phase 3) and others react without importing each other. `app.ts` is the only place that connects them. A failing listener never breaks the request.
- **Zod schemas are the contract** between web and api (`packages/shared`).
- **Error codes** are UPPER_SNAKE and start with the module (`AUTH_`, `PORTFOLIO_`, `PACKAGES_`, `MEDIA_`…); shared ones are `COMMON_`. The list, with the file that raises each, is in PROJECT_MAP.md → Error codes.
- **No studio details in packages.** Names come from the API's settings; colours are in `apps/web/src/styles/brand.css`, typefaces in `fonts-v2.css`; studio-specific effects live in `apps/web/src/motion/effects.ts`.

## State management

| Where | Choice | Why |
|---|---|---|
| Public pages | No state library | Static pages; the little client state is local to each script |
| Admin server data | **TanStack Query** (`admin/queries.ts`, `useResource`) | One query per resource, cached by key, retry for network/5xx (never 4xx), refetch on every visit; a save calls `reload`; optimistic reorder puts the old order back if saving fails. Admin bundle only |
| Small shared client state | **nanostores**, kept inside the owning module | Session (`admin/session.ts`), notices (`admin/notices.ts`), upload queue (`packages/media`). No global store |
| Estimator and booking wizard | `useReducer` state machine, choices in the address bar | Refresh and Back keep the choices (`estimator/state.ts`, tested) |
| Booking status | Server-side state machine | One source of truth; the browser only shows it |
| Redux or any global store | Not used | Nothing needs it |

## Tracing and debugging

- `pnpm deps:graph` writes Mermaid graphs to `docs/deps/` (overall and per module) and refreshes the module table in PROJECT_MAP.md; `pnpm map:check` fails when they are out of date or a file is missing from the map.
- PROJECT_MAP.md has, per module, its purpose, entry point, imports, imported-by and request chain (page → API route → service → repository → D1 table or R2).
- Source maps are on for the Worker (`upload_source_maps` in `wrangler.toml`) and the web build (`build.sourcemap`), so stack traces point at real files and lines.

## Build-time vs run-time data

- **Build time (Astro):** categories, stories, photos, packages (display), testimonials, settings (contact). **Decided:** Astro fetches from the API's public read endpoints (`/api/public/*`) during the Pages build, via `PUBLIC_API_URL` in the Pages build environment. **Deploy order:** API Worker first, then the site. With an empty database the build renders empty states, so the first deploy works.
- **Build-time client rules** (`apps/web/src/lib/api.ts`, tested): `PUBLIC_API_URL` is required (fails fast with a clear message); every request sends `Cache-Control: no-cache`; `200` with empty lists is fine (pages render empty states); a network error, a timeout (10 s per attempt, 2 retries), a 5xx/429, any other non-200, a non-JSON body or a body of the wrong shape **fails the build**: an unreachable API must never publish an empty site. Cloudflare Pages keeps serving the last good deployment when a build fails. The local rebuild watcher gives the same guarantee by building into `dist-next` and copying it over `dist` only on success (Astro empties its output folder when a build starts; `dist` itself is never removed, or `wrangler dev` on Windows stops noticing later builds).
- **Run time (client fetch):** availability, estimate, booking status, admin everything.
- **Rebuild trigger (decided):** admin save on published content → if no rebuild in the last 2 minutes, call the Pages deploy hook now and set `last_rebuild_at`; otherwise set `rebuild_pending = 1`. A **5-minute cron** fires the hook if `rebuild_pending = 1` and clears it, so no edit is ever lost. Implementation: the "fire now or flag" choice is one conditional `UPDATE settings ... WHERE last_rebuild_at IS NULL OR last_rebuild_at < now - 2 min`, so two saves at the same instant start one build; the hook call runs in `waitUntil` so saves stay fast; a failed hook sets `rebuild_pending = 1` so the cron retries; draft-only edits (unpublished story, hidden category/testimonial) never trigger a build. The hook is one URL and **a secret** (a Pages deploy hook URL contains its token): a Worker secret in production (`wrangler secret put REBUILD_HOOK_URL`), `apps/api/.dev.vars` locally, never in `wrangler.toml` or git. It is the Pages deploy hook in production, `apps/api/scripts/rebuild-watcher.mjs` locally (`pnpm --filter api rebuild-watcher`, port 8788; runs `pnpm --filter web build` with `PUBLIC_API_URL`, and coalesces requests that arrive mid-build into one more build). Verify the Pages free monthly build limit on the account in Phase 1; debouncing keeps usage low.

## Key flows

### Booking (manual payment)
1. Client: `GET /api/availability` → shows free dates for package tier.
2. Client: `POST /api/estimate` → live price.
3. Client: `POST /api/bookings` → API recomputes price, runs **atomic capacity check + insert of booking_days** in one batch, sets `hold_expires_at` by chosen method, returns `code`.
4. Customer pays via UPI/bank → `POST /api/bookings/:code/payments` with UTR (+ screenshot uploaded first via `PUT /api/bookings/:code/screenshot`).
5. Booking status → `payment_submitted`; owner notified.
6. Owner verifies in dashboard → payment `verified`, receipt number allocated atomically, booking `confirmed`, hold cleared; email to customer.
7. Owner rejects → payment `rejected`; booking back to `pending_payment` if hold still valid, else released.
8a. Daily cron (`0 3 * * *`, 08:30 India time): one email to the owner listing payments in `submitted` for more than 24 hours (`modules/notifications`). Nothing expires; nothing is sent when none are waiting.
8. Hourly cron: bookings in `pending_payment` with `hold_expires_at < now` → `expired`; their booking_days freed.

### Photo upload (decided: through the Worker's R2 binding, no signed URLs)
1. Admin selects files (JPEG, PNG, WebP; HEIC where the browser can decode it) → one photo at a time, a Web Worker makes 4 WebP sizes (long edge 640/960/1280/2048, never enlarged), watermark optional; redrawing strips EXIF and location. Where the browser cannot write WebP (Safari) a WASM encoder (`@jsquash/webp`, loaded only then) is used. Where workers have no canvas (iOS before 16.4) the page draws and the worker encodes.
2. `POST /api/admin/photos/pending` → the server issues a slot (a `photos` row with status `pending` and a nanoid `base`).
3. Browser sends each size with `PUT /api/admin/uploads/:base/:size` (the sizes of one photo in parallel; a retry simply overwrites while the slot is pending). The Worker checks the first 12 bytes (`RIFF....WEBP`), picks the object key itself, sets the content type itself and **streams** the body into `env.BUCKET.put`. This is I/O, not CPU work; measure on the deployed Worker (NEEDS_OWNER_ACCOUNT.md). No S3 credentials, no SigV4 library, no bucket CORS. Request bodies are capped at 100 MB on the free plan; photos are ≤ 15 MB.
4. `POST /api/admin/photos/:base/complete` (width, height, alt) checks every size exists and marks the photo `ready`; after that the slot refuses uploads (409). Hourly cron deletes `pending` rows older than 24 h with their R2 objects.
- Customer payment screenshots use the same pattern: `PUT /api/bookings/:code/screenshot` (≤ 5 MB, image types only, Turnstile + rate limit).

### Receipt
- Receipt data comes from `GET /api/bookings/:code/documents` (or the admin equivalent); the PDF is built in the browser with pdf-lib: real text, or a picture of the page for scripts the embedded face lacks. No server PDF work.

## Security

- **Admin auth:** single owner. Default: email + password, PBKDF2 (WebCrypto) hash, minimum password length 16; session id in `HttpOnly; Secure; SameSite=Strict` cookie, row in `sessions` table, 30-day expiry. **Measure CPU of PBKDF2 on Workers** (10 ms limit); tune iterations and add login rate limiting. Alternative to consider: Cloudflare Access (Zero Trust free tier) in front of `/admin` and `/api/admin` — see DECISIONS.md.
- **CSRF:** SameSite=Strict + same-origin API + check `Origin` header on mutating admin routes.
- **Public POSTs** (bookings, payments, enquiries, cancel/reschedule requests): Cloudflare Turnstile token + rate limiting (below).

### Abuse protection (customers don't log in, so the public API must defend itself)

Layered, all on free features; verify each is available on the account during Phase 1:
1. **Cloudflare DDoS protection + Bot Fight Mode** on the zone.
2. **One WAF rate-limiting rule** (Free plan includes 1) on `/api/*` per IP, e.g. 100 req/min → block. Blocks floods at the edge before the Worker runs, protecting the Workers free quota of 100,000 requests/day.
3. **Workers Rate Limiting binding** inside Hono for per-endpoint limits (table in API.md). Limits are per Cloudflare location; good enough for abuse control, not exact quotas.
4. **Turnstile** on every public POST.
5. **Slot-hold abuse:** max 2 active `pending_payment` bookings per phone number and per IP; holds are short; owner can release any hold manually; dashboard shows suspicious bursts.
6. **Graceful failure:** static site is unaffected by API trouble (static assets are separate and unlimited). If the API returns 429/5xx, booking pages show "Booking is busy — message us on WhatsApp" with the WhatsApp button.
7. Do **not** implement rate limiting with D1 writes (burns the 100k writes/day quota). **Decided exceptions:** the low-volume writes with windows longer than a minute (`rate_windows`, DECISIONS #37; the per-minute binding is asked first, so a flood costs no writes), and the admin login lockout stores one `login_failures` row per *failed* login only (already capped at 5/min by the limiter), clears it on success and deletes rows older than 1 h in the hourly cron.
- **Booking codes** are unguessable (e.g. `BK-2412-7F3Q` with ≥ 40 bits randomness in the suffix). Booking page shows only that booking.
- **Gallery PINs** (P6): hashed; attempt limiting.
- **Uploads:** via Worker; server picks the object key (never trusts client paths); size checks (photos ≤ 15 MB, screenshots ≤ 5 MB); **magic bytes are checked on the first chunk while streaming** (photos: WebP; screenshots: JPEG/PNG/WebP); the stored `Content-Type` is set by the server, never taken from the client; media is served with `X-Content-Type-Options: nosniff` (the R2 custom domain needs a Transform Rule adding that header: see NEEDS_OWNER_ACCOUNT.md).
- **Razorpay webhook** (P7): verify signature before any state change; idempotent by payment id.
- All input validated with Zod; all output text escaped in UI.

## Admin recovery (decided)

1. **Forgot password** on the login page → one-time reset link (30 min, single use, stored hashed) emailed via Resend to the owner's email on file.
2. **Break-glass:** a documented script (`pnpm --filter api admin:reset-password`) that sets a new hash with `wrangler d1 execute --remote`. Needs Cloudflare account access, so only the account owner or developer can run it.

## Backups (decided)

- D1 Time Travel gives point-in-time restore for the last 7 days on the free plan.
- Weekly `wrangler d1 export --remote` to a `.sql` file kept by the developer or owner (manual at first; optionally a scheduled GitHub Action). Backup, restore and rollback steps are in `docs/DEPLOY.md`.
- R2: photos can be re-uploaded from the studio's originals; no separate backup in v1.

## Accounts (decided default)

Create the **studio owner's** Cloudflare, Resend and domain accounts at the start of Phase 1 and invite the developer as a member, so nothing needs migrating later. Phase 0 needs no accounts. If the owner's accounts aren't ready, develop locally only (`wrangler dev`) until they are.

## Observability

- Workers logs (free tier) for API errors; log booking/payment state transitions with booking code.
- Simple `/api/health` endpoint.
