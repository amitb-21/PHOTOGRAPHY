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
apps/web/
  src/pages/            index, portfolio/[category], stories/[slug], films, packages/[category], about, contact
  src/pages/book.astro  customer booking flow (React island)
  src/pages/booking/index.astro  status page, reads ?c=<code>, client-fetched
  src/pages/admin/index.astro  single admin shell (React SPA, client-side routing); public/_redirects has `/admin/* /admin/ 200`
  src/components/       Astro + React components
  src/motion/           GSAP/Lenis setup, effects (see DESIGN.md)
  src/admin/            the admin SPA; src/admin/upload/ is the browser photo pipeline (queue, worker, resize → WebP, watermark)
  src/lib/pdf.ts        receipt PDF (pdf-lib)
apps/api/
  src/index.ts          Hono app, route mounting, cron handler
  src/routes/           public.ts, bookings.ts, payments.ts, admin/*.ts, uploads.ts, webhooks.ts
  src/db/schema.ts      Drizzle schema
  migrations/           SQL migrations
  wrangler.toml         D1, R2, cron, vars bindings
packages/shared/
  src/schemas.ts        Zod schemas (requests/responses)
  src/pricing.ts        estimate calculation
  src/capacity.ts       availability math
  src/gst.ts            tax calc
  src/money.ts          paise helpers, INR formatting
```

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
8. Hourly cron: bookings in `pending_payment` with `hold_expires_at < now` → `expired`; their booking_days freed.

### Photo upload (decided: through the Worker's R2 binding, no signed URLs)
1. Admin selects files (JPEG, PNG, WebP; HEIC where the browser can decode it) → one photo at a time, a Web Worker makes 3 WebP sizes (long edge 640/1280/2048, never enlarged), watermark optional; redrawing strips EXIF and location. Where the browser cannot write WebP (Safari) a WASM encoder (`@jsquash/webp`, loaded only then) is used. Where workers have no canvas (iOS before 16.4) the page draws and the worker encodes.
2. `POST /api/admin/photos/pending` → the server issues a slot (a `photos` row with status `pending` and a nanoid `base`).
3. Browser sends each size with `PUT /api/admin/uploads/:base/:size` (the three sizes of one photo in parallel; a retry simply overwrites while the slot is pending). The Worker checks the first 12 bytes (`RIFF....WEBP`), picks the object key itself, sets the content type itself and **streams** the body into `env.BUCKET.put`. This is I/O, not CPU work; measure on the deployed Worker (NEEDS_OWNER_ACCOUNT.md). No S3 credentials, no SigV4 library, no bucket CORS. Request bodies are capped at 100 MB on the free plan; photos are ≤ 15 MB.
4. `POST /api/admin/photos/:base/complete` (width, height, alt) checks all three sizes exist and marks the photo `ready`; after that the slot refuses uploads (409). Hourly cron deletes `pending` rows older than 24 h with their R2 objects.
- Customer payment screenshots use the same pattern: `PUT /api/bookings/:code/screenshot` (≤ 5 MB, image types only, Turnstile + rate limit).

### Receipt
- Receipt data comes from `GET /api/bookings/:code/receipts/:id` (or admin equivalent); PDF built in the browser with pdf-lib. No server PDF work.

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
7. Do **not** implement rate limiting with D1 writes (burns the 100k writes/day quota). **One decided exception:** the admin login lockout stores one `login_failures` row per *failed* login only (already capped at 5/min by the limiter), clears it on success and deletes rows older than 1 h in the hourly cron.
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
- Weekly `wrangler d1 export --remote` to a `.sql` file kept by the developer or owner (manual at first; optionally a scheduled GitHub Action). Restore procedure documented in `docs/RUNBOOK.md` (Phase 5).
- R2: photos can be re-uploaded from the studio's originals; no separate backup in v1.

## Accounts (decided default)

Create the **studio owner's** Cloudflare, Resend and domain accounts at the start of Phase 1 and invite the developer as a member, so nothing needs migrating later. Phase 0 needs no accounts. If the owner's accounts aren't ready, develop locally only (`wrangler dev`) until they are.

## Observability

- Workers logs (free tier) for API errors; log booking/payment state transitions with booking code.
- Simple `/api/health` endpoint.
