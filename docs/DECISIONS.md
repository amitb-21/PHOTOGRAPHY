# DECISIONS

## Locked

| Area | Decision | Why |
|---|---|---|
| Product | One studio (not a platform for many photographers) | Client is a single studio covering weddings and other events |
| Stack | Astro (static) + React islands + Hono on Workers + D1 + R2, TypeScript | Free hosting; static pages avoid the 10 ms CPU limit |
| Not Next.js | Rejected | Server rendering would need Workers Paid ($5/month ≈ ₹5,400/year) |
| Not Vercel free | Rejected | Hobby plan is non-commercial only |
| Not Supabase free | Rejected for primary DB | Pauses after 1 week inactivity; 1 GB file storage |
| Hosting cost | ~₹730/year (domain) on free plans | |
| Images | Resized/converted/watermarked in the browser | No paid image service, no server CPU |
| Receipts | PDF generated in the browser | Keeps work off Workers CPU |
| Payments v1 | Manual UPI, bank transfer, cash; each toggled by owner; owner verifies via UTR | ₹0 fees |
| Payments later | Razorpay as plug-in (2% + GST = 2.36% per online payment) | Optional |
| Advance | Owner sets percent (default 25%) or fixed amount; optional per-package override | |
| Price changes | No grace period: customer always confirms current price; negotiation by phone + owner override | |
| Cancellation | Customers request online; owner approves/declines; days released on cancel | |
| Refund policy | Tiers of days-before-event → % refunded, fully set by owner; snapshotted per booking | |
| Rescheduling | In v1 (Phase 4), owner approves, atomic date swap | |
| Auth | Admin logs in for all changes; customers never log in | |
| Abuse protection | DDoS + Bot Fight Mode, 1 WAF rate rule, Workers Rate Limiting binding, Turnstile, max active holds per phone/IP | Public API must survive floods and fake holds |
| Holds | Per-method hold hours (default UPI 24 h, bank 48 h), hourly cron releases | New-beneficiary limits slow bank transfers |
| Capacity | Teams grouped into tiers; packages map to a tier; per-date capacity = teams − bookings − blocks | Studio can cover multiple events per day at different price levels |
| Multi-day | One booking holds several event days | Indian weddings span days |
| GST | Setting: no GSTIN → receipt; GSTIN → tax invoice | Studio's GST status unknown |
| Prices | Shown on site | Owner's choice |
| Content updates | Admin save triggers Pages rebuild (~1–2 min); live data via API | |
| Palette | D — Midnight and champagne, extended by Design V2 (midnight, marigold; see DESIGN.md) | Premium, distinctive, makes warm wedding photos pop |
| Lightbox bg | Neutral #0A0A0B | No navy tint on photos |
| Fonts | Bodoni Moda + Schibsted Grotesk + IBM Plex Mono (Design V2, 2026-12-08; replaced Cormorant Garamond + Manrope + Caveat) | |
| Motion | GSAP + ScrollTrigger + Lenis; 3–4 signature moments | Free incl. commercial |
| Runtime versions | Node 22.23.4 (`.nvmrc`), Astro 7.4.14 pinned, gsap 3.15.1, lenis 1.3.30 | Astro 7 requires Node >= 22.23.4; Cloudflare Pages build needs `NODE_VERSION=22.23.4` too |
| Arc carousel | Loops (wraps) on desktop; flat scroll-snap on phones | Both sides of the arc always filled |
| Photo selection | Phase 6, previews only (~300 KB each), auto-delete | Fits R2 free 10 GB |
| Ownership | Domain, Cloudflare, Resend, bank/UPI, Razorpay in studio owner's name | |

## Resolved after Claude Code's first review (2026-12-06)

| Topic | Decision |
|---|---|
| Phase 0 vs later phases | Phase 0 = demo versions of all effects; production versions ship in the phase listed in DESIGN.md |
| Phase 0 defaults | Use the defaults in the Open table unless the user gives real photos/name |
| Phase 0 location | `apps/web` in a minimal pnpm workspace; Phase 1 adds `apps/api`, `packages/shared` |
| Booking status | `status_before_cancel_request` column added; `completed` set by daily cron the day after the last event day, or manually |
| Balance payments | Don't change booking status; appear in verification queue only |
| Payment status | Uses net paid = verified payments − refunded refunds |
| Cancel from pending_payment | Allowed; cancelled immediately, no refund |
| Expired holds | Never count toward capacity, even before the cron runs |
| Atomic booking insert | D1 batch with guard-table CHECK that errors → full rollback (DATA_MODEL.md) |
| Same date, several events | One slot per distinct date per booking; events on the same date share the team |
| Booking page route | `/booking/?c=<code>` (static page, client fetch) |
| Admin routing | Single SPA shell + `_redirects` fallback |
| Build-time data | Public API endpoints; deploy API before site |
| Rebuild debounce | Immediate if > 2 min since last; else `rebuild_pending` + 5-min cron |
| Uploads | Through Worker R2 binding (streamed); no signed URLs/SigV4/CORS. Phase 1 refined this: server-issued slots, magic-byte check (see Phase 1 decisions) |
| Receipt/refund numbering | Financial-year series `PREFIX/YY-YY/NNNN`, ≤ 16 chars; `refund_prefix` added |
| Payment amount | Fixed by server to amount due; owner can record any amount |
| Price override | `advance_due` recomputed from booking's advance snapshot; owner may edit |
| Hours | Per event day |
| per_day add-ons | Count distinct event dates |
| Travel | Owner-defined zones replace per_km |
| Booking window | `min_lead_days` (7) and `max_horizon_months` (18), owner-set |
| Admin recovery | Email reset link + break-glass script |
| Backups | D1 Time Travel (7 days) + weekly `wrangler d1 export`; steps in DEPLOY.md |
| Owner notifications | Email + dashboard badge; Telegram bot optional later |
| Legal | Privacy policy + terms pages and consent checkbox (Phase 5) |
| Accounts | Owner's accounts from Phase 1 start, developer invited; Phase 0 needs none |

## Motion decisions after the Phase 0 polish pass (2026-12-06)

Skill advice (web-animation-design, make-interfaces-feel-better, emil-design-engineering) conflicted with the docs in five places. Owner decisions:

| # | Topic | Decision |
|---|---|---|
| 1 | Keyboard | Carousel and lightbox keep animating on arrow keys / Esc, but key-triggered transitions are capped at about 0.25 s. Pointer, button and drag timing is unchanged |
| 2 | Signature moments over 300 ms | Kept (marketing exception). The intro runs once per session and is always skippable |
| 3 | Borders | Kept: `--line` borders on cards and panels, per DESIGN.md |
| 4 | `!important` in reduced-motion CSS | Kept as a safety net; JS also skips the motion |
| 5 | Card hinge easing | Booking-card flip keeps ease-in on its first half (a physical hinge) |
| 6 | Intro flash | Exactly one flash, never brighter than 30% white opacity, and the flash layer is not created at all under `prefers-reduced-motion`. Covered by Playwright (`smoke.spec.ts`, `reduced.spec.ts`) |
| 7 | Intro time limit | The intro is removed after 3 s of real time even if the browser delivers no animation frames (it normally takes 1.2–1.5 s). Added after a flaky test showed the overlay could only end on an animation frame |

## Phase 1 decisions (2026-12-06)

| Topic | Decision |
|---|---|
| Accounts | No Cloudflare, Resend or domain account exists yet. Phase 1 is built and tested locally (wrangler dev with local D1/R2); everything needing an account sits behind a stub and is listed in NEEDS_OWNER_ACCOUNT.md |
| Demo page | The Phase 0 motion demo lives at `/demo` (noindex); the real home page is `/` |
| Admin auth | Password + session. PBKDF2-SHA256 via WebCrypto, iterations stored per user, default 100,000 (workerd maximum). Minimum password length 16 (passphrases fine), on `admin:create`, reset and change-password. See Open #8 for the CPU decision |
| Session cookie | Random token in an HttpOnly, SameSite=Strict cookie; only its SHA-256 is stored. `Secure` is decided by config (always on when `ENV=production`), never by the request scheme. Writes also need an allowed `Origin` |
| Login lockout | **Exception to "no rate limiting with D1 writes":** the `login_failures` table gets one row per *failed* login only (bounded by the 5/min limiter); 10 failures in 15 min lock the account/IP; cleared on success; the hourly cron deletes rows older than 1 h. All other rate limits use the Workers Rate Limiting binding |
| Dev-only routes | `/media/*` and `/api/dev/*` answer only when `ENV=development` and 404 otherwise (tested) |
| Serving the site from the Worker | Local dev only. Production: Pages (static) + the Worker on `/api/*` |
| Photo uploads | Server-issued slots: `POST /photos/pending` → `PUT /uploads/:base/:size` (only while pending; overwrite = retry) → `POST /photos/:base/complete` (→ ready; later uploads 409). Pending slots older than 24 h are purged hourly with their R2 objects |
| File content | Photos: first 12 bytes must be `RIFF....WEBP` (415 otherwise); the stored Content-Type is always set by the server; media is served with `nosniff`. Payment screenshots (Phase 3) get the same with a JPEG/PNG/WebP check |
| Caching | Admin and live endpoints `no-store`; `/api/public/*` is `max-age=60` for browsers; the Astro build sends `Cache-Control: no-cache` and gets `no-store` |
| Build-time API client | Reads `PUBLIC_API_URL` (fails fast with a clear message if missing). `200` with empty lists renders empty states. A network error, a timeout (~10 s, 2 retries) or any non-200 **fails the build**: an unreachable API must never publish an empty site |
| Deploy hook | The Pages deploy hook URL is a **secret**: a Worker secret (`wrangler secret put REBUILD_HOOK_URL`) in production, `apps/api/.dev.vars` locally; never in `wrangler.toml` or git |
| Rebuild | Debounce rule and atomic claim as in ARCHITECTURE.md; manual "Rebuild site" endpoint, 3 per minute |
| Category delete | Refused while it has stories (hide it instead). Photos and stories are hard-deleted with their R2 objects |
| Local email | `EMAIL_MODE=log`: mails go to a stub outbox (`/api/dev/outbox`); production uses Resend |
| Public pages | Home headline is the studio tagline. Featured stories show up to 10, or the latest 6 if none is featured. Unknown URLs get a 404 page |
| Films | Click-to-load: no YouTube/Vimeo request until the visitor presses play (YouTube via the no-cookie host). No third-party thumbnails; without JavaScript the tile is a plain link |
| Local sample content | `STACK_SEED=1 pnpm --filter web build:local` fills a throwaway local stack with clearly-labelled placeholder content through the real admin API |
| Admin on a phone | Mobile-first: bottom navigation, 44 px targets, no hover-only actions. Reorder by buttons or by dragging a handle. Typed form text is kept until saved |
| Phone photos | JPEG, PNG, WebP and HEIC accepted; HEIC is converted only where the browser can decode it, otherwise "export as JPEG". Processed one at a time (memory), with per-file and overall progress and cancel. A cancelled slot is left for the hourly cleanup |
| WebP in Safari | Safari cannot write WebP, so `@jsquash/webp` (WASM, about 115 KB compressed) is downloaded only on browsers that need it |
| "When is it live?" | After a save the admin reads the rebuild state: "about 2 minutes", or "about 7 minutes" when a build has just started and this change waits for the 5-minute run. Drafts say they are not on the site |
| Screen during uploads | A Screen Wake Lock is held while uploads run, released when they finish or are cancelled, and taken again when the page becomes visible. Without wake lock support (or if refused) the admin says "Keep this screen on until uploads finish" |
| End-to-end tests | Run against the local Worker, which serves the built site and the API. Failed attempts keep a trace and screenshot in a folder per run (`apps/web/test-results/runs/<time>/`). Admin tests run one at a time on one shared local database |
| Fonts (2026-12-07) | Cormorant Garamond, Manrope and Caveat are served from the site itself (`@fontsource`, Latin subset, `swap`, heading font preloaded), not Google Fonts. Reasons: no third-party dependency; faster (Lighthouse mobile performance went from 84–94 to 100 locally); no visitor data sent to Google; removes the font-network cause of flaky page loads in tests |
| Photo list during uploads | Each uploaded photo is added to the screen from the upload itself; the story is read from the server once when the batch ends, not after every photo |

## Design V2 (2026-12-08)

| Topic | Decision |
|---|---|
| Direction | A ("The Album") as the base; swipeable contact sheet on the story page; prints hung from a champagne line with gallery labels |
| Design record | DESIGN.md, merged from the owner's DESIGN_V2.md; V2 won every difference |
| Type and colour | Bodoni Moda, Schibsted Grotesk, IBM Plex Mono, self-hosted; midnight and marigold added; fluid type scale |
| ₹ | Bodoni Moda has no ₹: IBM Plex Sans supplies it in display text |
| Photo shapes | Shown in full, never cropped (spreads, portfolio masonry, contact sheet, lightbox, prints). Cropping only in fixed-shape slots, by focal point (default 0.5, 0.35) |
| Contact sheet | Swipeable strip on phones, justified rows on desktop |
| Portfolio page | Masonry of story covers at their natural shape |
| Pairs on phones | Two portraits are side by side on desktop, stacked and offset on phones |
| Effects | Built now, ahead of their phases, for the pages that exist. Matter.js (petals) and Three.js (desktop Exhibit view) are loaded only when needed |
| Story page extras (owner's request, 2026-12-08) | Photos fall from above, circle and leave to the left (a second pin on wide screens only); a pinned "phases of the wedding" stage; 5% heavier mouse wheel there and on night chapters (never on touch) |
| Ceremonies (owner's choice, 2026-12-08) | The owner marks photos Haldi, Mehendi, Sangeet, Pheras or Reception in the admin. Marked stories show chapters and, with two or more, the full-screen stage; unmarked stories are one flowing gallery. The home arches appear only when haldi, mehendi and pheras are all marked on featured stories |
| Public pages in V2 (2026-12-08) | Applied to home, story, portfolio, films, about, contact and 404 (`styles/site.css`). The Phase 0 demo page and the admin keep `styles/global.css` until the admin redesign. Film posters are the studio's own photos, so nothing loads from YouTube or Vimeo before play |
| Admin in V2 (owner's request, 2026-12-09) | Built per DESIGN.md §7, with its three small moments as an exception to "micro-feedback only"; all are off under reduced motion. Stats, bookings and price previews wait for their phases |
| Design finished (owner, 2026-12-09) | Effects E2–E15 built and checked on laptop Chrome; merged to main, tag `design-v2`. Not built: E16 Exhibit 3D view. Not tested: phone, Firefox, Safari (owner's instruction; do before launch) |
| Effects order (owner's plan) | Hero shrink and focus fly-in, colour journey, event marquee, tilted entries and arc carousel, highlight film, line-draw list, arch reveal, prints table, word highlight and petals, zoom-through ending, develop and Flip, films, shutter intro, admin |
| Performance (measured 2026-12-09, mobile throttled) | Lighthouse: accessibility 100 and best practices 100 and CLS 0 on home, portfolio and story; performance 69 / 84 / 73; LCP 2.9 / 2.8 / 3.4 s against the 2.5 s target. Open item: smaller photos for phones |
| A look of its own per page (owner's request, 2026-12-08) | Portfolio: photo wall. Films: crossing film strips. About: opening lens. Contact: envelope and invitation. Same colours and fonts. Replaces the shared giant-title opening and the E2 shrink on About and Contact |

## Phase 2 decisions (2026-12-09)

| Topic | Decision |
|---|---|
| Plan | Approved by the owner with changes: LCP fix first; `/estimate` as a reusable component that Phase 3's `/book` continues from ("Book these dates"); advance default 25%; admin e2e on Chromium desktop only; reduced-motion and JS-off checks kept for `/packages` |
| Package price | The base price covers the first event day and the included hours on it. Each further distinct date adds the package's own "each more day" price; each hour beyond the included hours adds its "each extra hour" price, on every day. Both are new package fields (`extra_day_price`, `extra_hour_price`, default 0) because the earlier spec named the rule but not where the rate lives |
| Add-on pricing | flat: once. per_unit: price × quantity. per_hour: price × hours per day × days. per_day: price × days. An add-on linked to no package is offered with every package |
| Travel | Zones are in settings. A zone with no price is "quoted by the studio": it adds nothing, the estimate shows "Travel: quoted by the studio" and marks the total "+ travel", never ₹0. Default zones are placeholders |
| Price version | Goes up on any change to a package, add-on, travel zone, advance, extra-hour or extra-day rate. It does not go up for tiers, teams, date blocks or the booking window |
| Teams | Deactivated, never deleted. Turning one off, or moving it to another tier, checks future dates; if held or confirmed days would exceed the teams left, the admin lists the dates and asks before going ahead |
| Date blocks (owner's request) | The owner can close a tier on a date, or set how many bookings it takes that day (never above its active teams). Without a row, a day takes as many bookings as there are active teams. This replaces "a block subtracts one slot" in DATA_MODEL.md |
| Booking window | 7 days to 18 months, set in the admin ("Rules"), with a "use the usual values" button (7 days, 18 months, 25%). Dates outside it are never free and the estimate refuses them |
| Advance | Default 25% of the total, or a fixed amount; a package can override it |
| Tables created early | `customers`, `bookings`, `booking_days`, `capacity_guard` exist now because availability reads them; Phase 3 writes them |
| Live endpoints | `/api/prices`, `/api/availability`, `/api/estimate` are never cached. Rate limiting stays a Cloudflare rule (ARCHITECTURE.md), not code |
| Estimator hand-off | Until booking exists the button reads "Ask about these dates", keeps the choice in session storage and opens the contact page. The component itself says "Book these dates" by default |
| Speed (before Phase 2) | Hero preload gets a high-priority hint, the portfolio wall loads its first-view photos at once and the focus-pull blur is lighter on phones. Home performance score 65 to 89; first-visit LCP still about 3 s because the shutter intro covers the first paint |

## Refactor decisions (2026-12-09)

| # | Decision | Detail |
|---|---|---|
| 1 | Modular monolith with feature slices | Packages and API modules each have one `index.ts`; dependency-cruiser enforces boundaries and no cycles; module READMEs say how to copy them |
| 2 | Ports only for Clock, Mailer, PaymentMethod | BookingStore and MediaStore stay plain repositories; no DI framework; services are factory functions |
| 3 | Booking status state machine and event bus now | Pure and tested; used by Phase 3. Events: `site.changed`, `photo.deleted` today |
| 4 | State management | TanStack Query (admin only) and nanostores (inside the owning module) added; estimator uses `useReducer` + URL; no Redux or global store |
| 5 | Error codes are prefixed by module | e.g. `AUTH_LOCKED`, `PORTFOLIO_SLUG_TAKEN`; shared `COMMON_*`; the list is in PROJECT_MAP.md |
| 6 | `@studio/motion` binds effects from `data-effect` | Studio-specific effects stay in the app; unpinned effects' start order may differ slightly from before (pinned ones keep theirs) |
| 7 | `@studio/ui` is small on purpose | Tokens, base styles, `Pic`, `Icons`. Header, footer, ending and cards stay in the app because they carry the studio's layout and copy. Colours: `brand.css` |
| 8 | `pages/design-options/*` no longer animate | They bind but have no `data-effect`; they are on the removal list |
| 9 | Known lint warning | `IntroCover.astro` unused eslint-disable; fix in Phase 5 |

## Phase 3 decisions (2026-12-09)

| # | Decision | Detail |
|---|---|---|
| 1 | Reschedule | Customer request in Phase 3 (stored, owner emailed); the admin's atomic move is Phase 4 |
| 2 | Billing adjustments (#13) | Percent or fixed discount, reason required, never below what is already paid, GST on the discounted total. Quote and adjusted total are both kept; every change is logged in `booking_changes` |
| 3 | GST (#4) | Both modes built; receipt mode by default (no GSTIN → "Payment receipt", GSTIN → "Tax invoice") |
| 4 | Limits | At most 2 unpaid bookings per phone and 2 per IP, whichever is hit first. The IP is stored only as a hash. Admin-created bookings are exempt |
| 5 | Balance payments | From the booking page through the same UTR form, amount fixed by the server; sending a balance link is Phase 4 |
| 6 | QR code | Small, MIT-licensed, browser-only library, lazy-loaded on the payment step only |
| 7 | Turnstile | Built against Cloudflare's published test keys; real keys are listed in NEEDS_OWNER_ACCOUNT.md. No Cloudflare account is created |
| 8 | Booking code | Prefix from settings + 8 characters from an unambiguous alphabet (no 0/O/1/I/L), e.g. `AS-7K3M9QX2`. `GET /api/bookings/:code` is rate-limited; the public page shows only the last 4 digits of the phone |
| 9 | Custom advance per booking (owner, A) | The settings advance stays the default. The owner can override it on any one booking (percent or fixed), logged with who, when and why; never below what is already paid, never above the total; the customer's page shows it at once; an event emails the customer |
| 10 | Custom / on-request bookings (owner, B) | "Request a custom quote" on /book makes a quote request: no hold, no payment, owner emailed. The owner creates a booking from it (or from scratch) with a custom total and advance, through the same capacity guard, with a hold of the hours set in settings (`hold_hours.admin`, default 48). The customer gets the booking link by email; the admin gets a WhatsApp share link. Admin-created bookings skip Turnstile and the 2-unpaid limit, but not the guard or the state machine |
| 11 | Booking creation details (3.3) | Phone numbers are stored in one normalised form (10-digit Indian mobile, or `+` and digits from abroad) so the per-phone limit cannot be dodged by typing. "Unpaid" means `pending_payment` with a hold still running. Travel priced "quoted by the studio" cannot be booked online (`BOOKINGS_QUOTE_NEEDED`): it goes through a quote request. Limits: 5 bookings and 3 quote requests per address per 10 minutes (changed by #32: per minute). Turnstile uses a port: real check with `TURNSTILE_SECRET`, offline stand-in `TURNSTILE_STUB=1` (never in production). A `payment_submitted` booking keeps its days counted whatever its hold time says (the capacity rule looks at the status), so submitted bookings never expire and `hold_expires_at` stays for the reject rule (3.4) |
| 12 | Dev-only stand-ins fail closed in production | `TURNSTILE_STUB` is ignored when `ENV=production`; a missing `TURNSTILE_SECRET` rejects the booking and logs an error. The console mailer is refused in production (error logged; mail failures never fail a request). Tested. Any new dev-only stand-in follows the same rule |
| 13 | Stale `payment_submitted` bookings (owner, 2026-12-10) | Submitted bookings never expire, so the queue shows each one's waiting time, highlights over 24 h, and the daily cron emails the owner a reminder (3.7). Never auto-expired |
| 14 | Advance after a price change (owner, 2026-12-10) | A percent advance is worked out again on the new total. A custom fixed advance stays fixed but is capped at the new total (the amount the owner chose is kept, so it comes back if the total rises again). Never below what is already paid. When the advance changes, a separate `advance` row is logged next to the `price` row (who, when, why) and the customer is told (`booking.advance_changed`) |
| 15 | Cancellation details (3.6, own call, tell owner if they disagree) | A cancellation (approved or direct) is refused while a payment is still waiting to be checked: the owner marks it received or not received first, so money is never lost between the two. The refund can be any amount from 0 up to paid minus refunds already promised; the policy figure is only the suggestion and is stored next to the chosen amount. A refund of 0 makes no refund record. A customer can have one open reschedule request at a time; after a decline they may ask again |
| 16 | Phone as second key for cancel and reschedule (owner, 2026-12-10) | Booking links get forwarded, so the code alone cannot cancel or ask for new dates. The request carries the phone used at booking; the server compares normalised forms; a wrong number gives a generic 403. 5 wrong tries per booking per action per hour lock that action for an hour (even for the right number). The guard is per isolate like the other memory limiters; the production binding is on the owner-account list. A cancel is also blocked while a payment is being checked, and the booking view says so in words (`cancelBlocked`) |
| 17 | Receipt and refund-note PDFs (owner, 2026-12-10, replaces the picture-only choice made earlier that day) | Real text PDFs, selectable and searchable: pdf-lib + `@pdf-lib/fontkit`, with a subset of the self-hosted Schibsted Grotesk (its latin and latin-ext files; ₹ is in the second). Only when a character is in neither file (a name in Odia or Hindi, say), or the font cannot be fetched, the page is drawn on a canvas and placed as a picture. Both share one layout. All in the browser, loaded on demand |
| 18 | UPI QR library (3.8) | `uqr` 0.1.3 (MIT, no dependencies), imported only when a UPI payment is on screen. The balance is behind a "Pay balance" button; the advance is shown at once. The header's "Book your date" goes to `/book` |
| 19 | Who a booking is for (owner, 2026-12-10) | Name and email are stored on each booking at creation, like its price (migration 0010; older bookings take the customer row's). Receipts, refund notes, emails, the booking page and the admin use the booking's copy. `customers` has one row per normalised phone and takes the latest name and email; rows made earlier with the same phone are not merged |

Added during 3.2: the advance and the booking window stay editable only in **Rules** (one place); the "Payments and bookings" screen shows them as a summary with a link. The IP hash is an **HMAC-SHA256 with `IP_HASH_SECRET`** (a plain hash of an IPv4 address can be brute-forced); a missing secret is an error, never an unkeyed fallback. Public booking options come from a live endpoint (`/api/payment-options`) so a payment-method change needs no site rebuild and the public site endpoint never carries payment details.

## Phase 4 decisions (2026-12-10)

| # | Topic | Decision |
|---|---|---|
| 20 | Assigning teams (owner) | By hand. When exactly one team of the booked tier is free on a date, it is filled in and saved when the booking is confirmed; the owner can still change it. A team is set only on confirmed days and never on two bookings of one date. Unassigned days show "No team yet" |
| 21 | Money by month | "Received" counts in the month the money was received (day checked, or the cash date). Booking value and balance due count in the month of the first event day. Only confirmed business counts (confirmed, completed, or asking to cancel); unpaid holds do not. Waiting payments and refunds owed are everything open now |
| 22 | Money by team | A booking's value and balance are split equally across its days; days without a team are an "Unassigned" row |
| 23 | Revenue year | Financial year, April to March, like receipt numbers |
| 24 | Balance reminder | Sent only when the owner presses the button; nothing automatic. A balance can be paid on a confirmed or completed booking |
| 25 | Reschedule (owner) | Same number of days; price unchanged unless the owner changes it; a full or closed date is refused. The frozen refund tiers stay, but days-before-event are counted from the NEW first event date. Old and new dates are logged in `booking_changes`. A booking can be moved while held, waiting for a payment check, or confirmed (not after it is cancelled, done or its hold ran out); moving closes every open request for it (own call in 4.4) |
| 26 | Enquiries | name, phone, optional email, event type, date, venue, budget, message. Without JavaScript the contact page shows WhatsApp, phone and email instead of the form |
| 27 | Admin home | The dashboard replaces Stories as the first screen; Stories gets its own menu item |

## Phase 5 decisions (2026-12-10)

| # | Topic | Decision |
|---|---|---|
| 28 | Photo sizes | A 960 px (long edge) size is added to 640, 1280 and 2048; `photos:backfill-960` makes it for older photos. Measured: on its own it does not lighten the home hero on a mid-density phone, because a portrait copy is only 640 px wide |
| 29 | Package numbers | Muted ink on the light page, champagne in dark |
| 30 | Contact on `/estimate` phones | A compact WhatsApp icon button inside the sticky total bar (named for screen readers, 44 px) |
| 31 | Completing a booking by hand | Not before the last event day; from that day on |
| 32 | Public rate limits | Production uses Workers Rate Limiting bindings; the in-memory limiter is for local development and tests only. The binding counts over 10 or 60 seconds only, so every limit is per minute as in API.md (the earlier 10-minute windows are gone). Longer windows and the wrong-phone lock: see #37 |
| 33 | Accessibility scans in tests | Chromium and WebKit only; every functional test still runs on Firefox |
| 34 | Kept as built | Reschedule while a payment waits; team pre-fill saved at confirmation; enquiry budget as free text; eight admin tabs |

## Phase 5 decisions (2026-12-11)

| # | Topic | Decision |
|---|---|---|
| 35 | Home page speed | Mobile LCP of about 3.9 s is accepted (target 2.5 s); the phone hero photo is not made softer |
| 36 | Effects on other browsers | Effects are judged on Chromium browsers only. Safari (iPhone included) and Firefox need working functionality |

## Rate-limit windows (2026-12-11)

| # | Topic | Decision |
|---|---|---|
| 37 | Longer rate-limit windows | The binding stays for per-minute bursts. D1 counters hold the original windows for the low-volume writes: bookings 5 per 10 min, quote requests 3 per 10 min, enquiries 3 a minute, wrong phone numbers 5 per hour (then locked for an hour), and the gallery PIN when it is built. Keys: HMAC of the address, or booking and action. This changes #32 and is a second exception to "no rate limiting with D1 writes" |

## Phase 6 (2026-12-11)

| # | Topic | Decision |
|---|---|---|
| 38 | Photo selection | Required, no longer optional. Brief of 2026-12-11; plan in PHASES.md, to be approved before coding. Served straight from storage (#39) |
| 39 | Serving gallery photos | Straight from R2 through the CDN, not through the Worker. **Trade-off:** viewing 1,000 photos costs no Worker requests (the 100,000 a day also run booking), but anyone who has a photo's exact address can open it without the PIN, and a cached copy can outlive a delete until it expires. Safeguards: galleries in their own bucket or prefix on the owner's custom domain (never `r2.dev` in production; local serving in dev); object keys with at least 128 random bits; no bucket listing; `X-Robots-Tag: noindex`; `Referrer-Policy: no-referrer` on gallery pages; cache about 1 day; on delete, purge the cached URLs with the Cloudflare cache purge API (token is a secret; a failed purge is logged and the delete carries on) |
| 40 | Gallery previews | A 2048 px preview and a thumbnail of about 400 px (about 30 KB) for the grid |
| 41 | Which file is which | Folder plus file name; the selection kit keeps the relative path. Originals are matched by name without the extension, so a JPG and a RAW (CR2, CR3, NEF, ARW and so on) of the same name are both copied |
| 42 | Gallery PIN | 6 digits, stored encrypted so it can be sent again |
| 43 | Resubmitted selection | The one extra-photo charge is recalculated, never below what is already paid |
| 44 | Upload resume, ZIP, old spec | The owner picks the same folder again and uploaded photos are skipped; the ZIP comes in parts of 200 photos; no deadline, comments or auto-delete (except cancelled bookings, #48) |
| 45 | Launch | The site may go live before Phase 6 is finished |
| 46 | Payment and screenshot uploads | Also keep their 10-minute windows in D1 (10 payment submissions, 5 screenshots), as #37 |
| 47 | Wrong gallery PINs | One address: 10 wrong in 15 min locks it out of that gallery for 15 min. Any addresses: 50 wrong in an hour locks the gallery for an hour. The customer’s pass lasts 30 days and ends when the PIN changes (approved 2026-12-11). The gallery-wide lock stops **new** PIN entries only: customers already in keep access. The owner sees "Gallery locked" in admin and can unlock it or change the PIN (which signs everyone out) |
| 48 | Deleting galleries (2026-12-11, replaces the earlier wording) | **Booking cancelled:** the owner is reminded every day and the online photos are deleted automatically 7 days after the cancellation; file names and picks are kept, originals untouched. **Any other gallery is never deleted automatically:** from 30 days after delivery (delivery link sent) admin shows a reminder and the owner is emailed weekly; the owner clicks Delete |
| 49 | Storage nearly full | Above 90% of 10 GB: an alert in admin and an email to the owner, and new uploads are refused with a clear message. Nothing is ever deleted to free space |
| 50 | Selection emails (2026-12-11) | Every send emails the customer the number received; with money involved: included count, extra count × price, booking total, balance due and the booking link. Again with updated numbers after a reopen |
| 51 | Photos included (2026-12-11) | A package may say how many; a new gallery starts with it and the owner can change it per customer. After a selection is sent, a more generous change lowers the charge at once (customer emailed); a stricter one never raises it until they send again |
| 52 | Bill lines (2026-12-11) | Extra photos are shown on their own line, separate from any discount |
| 53 | Selection kit form | Downloaded as a ZIP holding "Copy selected photos.bat" and "selection.csv", unzipped into the uploaded folder. The script starts Windows PowerShell on itself, only ever copies, never overwrites, and keeps subfolders. A size gets its own folder; more than one copy is in its name ("4x6 x2") |
| 54 | Customer downloads | The watermarked preview only, saved as JPG (made in the browser), from the lightbox or as "Download my selection" ZIPs of 200. The per-gallery switch hides the buttons; it cannot stop someone saving what their screen shows |
| 55 | Storage count and cache purge | Gallery bytes come from the database; portfolio and screenshot buckets are measured hourly. Payment screenshots are never blocked. After a delete the photo hostname is purged from the cache in one request (the other galleries simply cache again); it needs the `CF_ZONE_ID` and `CF_PURGE_TOKEN` secrets, and a failure is only logged |
| 56 | Videos (approved 2026-12-11) | Shown in the gallery as YouTube or Google Drive links, watch only. No video files are stored. A later follow-up, not part of Phase 6 |

## Open (ask the user before building the affected part)

| # | Question | Default if unanswered | Blocks |
|---|---|---|---|
| 1 | Phase 0 photos: placeholder artwork or studio's real photos (10–15, ~1600 px)? | **Answered:** placeholder artwork, swap later | Phase 0 |
| 2 | Arc carousel: CSS 3D or Three.js? | **Answered:** CSS 3D | Phase 0, 2 |
| 3 | Studio name, logo, domain | **Answered for now:** placeholder "Aarambh Studio", placeholder content, no logo/domain; Phase 1 is built and tested locally. Real name, logo and domain are needed before the first deploy | Deploy |
| 4 | Is the studio GST-registered? | Receipt mode | Phase 3 (setting only) |
| 5 | Advance values, hold hours, refund tiers (owner sets in settings) | 25%; UPI 24 h, bank 48 h; >60d 100%, 30–60d 50%, <30d 0% | Phase 3 |
| 6 | UPI ID and bank account (business account preferred) | — | Phase 3 |
| 7 | Initial categories, packages, add-ons, prices, teams per tier | — | Phase 2 content |
| 8 | Admin auth: password + session (default) or Cloudflare Access in front of /admin? | Password + session. **Plan:** keep `DEFAULT_ITERATIONS` = 100,000 (workerd maximum), minimum password length 16 (passphrases fine). Local timing is not a valid CPU measure (laptop wall time: 10k ≈ 21–29 ms, 100k ≈ 205 ms). Measure on the **deployed** Worker (`wrangler tail`). If 100k exceeds the 10 ms CPU limit: either lower the count (acceptable with the 16-character rule, the 5/min rate limit and the 10-failure lockout) or switch admin auth to Cloudflare Access. Iterations are stored per user, so lowering needs no migration. Decide on the deployed numbers. | Phase 1 (decide after first deploy) |
| 9 | Post-launch changes: free for a period or paid? | — | Business, not code |
| 10 | Exact tax-invoice fields and number format (confirm with studio's accountant) | FY series `PREFIX/YY-YY/NNNN` | Phase 3 |
| 11 | Travel zones and prices | Within city ₹0; up to 50 km; outstation quoted | Phase 2 |
| 12 | Booking window | 7 days lead, 18 months ahead | Phase 2 |
| 13 | Billing adjustments (owner asked 2026-12-09: change the price at billing, custom changes, discounts). Discount as percent, fixed amount or both? Reason required? Can the total go below the advance already paid? Does GST apply after the discount? | Percent or fixed, reason required, never below what is already paid, GST on the discounted total | Phase 3 |

## Risks

| Risk | Mitigation |
|---|---|
| A handler exceeds 10 ms CPU (e.g. PBKDF2, large CSV) | Measure early; keep work in browser; paginate exports; Workers Paid as fallback |
| D1 free daily read/write limits | Indexes; avoid full scans; cache build-time reads |
| R2 over 10 GB | Auto-delete galleries; previews only; monitor usage |
| Fake payment screenshots | Verify UTR in bank statement; never auto-verify manual methods |
| Slow owner verification blocks slots | Hold expiry + owner notifications for pending payments |
| Motion hurts performance on cheap phones | Phone variants, reduced motion, Lighthouse checks per phase |
| Resend 100/day cap | Fine for one studio; monitor |
| Attacker exhausts Workers 100k/day quota | WAF rule blocks at edge first; static site stays up; WhatsApp fallback on booking pages |
| Fake bookings hold all slots | Max active holds per phone/IP, Turnstile, short holds, owner manual release |
