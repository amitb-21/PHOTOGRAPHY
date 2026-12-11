# PHASES

Work one phase at a time. Each phase ends deployable. Get approval at the end of each phase before starting the next. v1 launch = end of Phase 5.

## Phase 0 — Motion demo (no backend)

Phase 0 builds **demo versions** of every effect so the owner can approve the look. Later phases rebuild each effect for production in the phase listed in DESIGN.md, reusing demo code where it holds up.

- Lives in `apps/web` of a minimal pnpm workspace (no `apps/api` or `packages/shared` yet), so Phase 1 can keep it.
- Defaults unless the user says otherwise: placeholder artwork, CSS 3D carousel, placeholder studio name.
- One demo page in palette D: shutter intro, focus-pull hero, arc carousel, darkroom grid, prints table, booking card with petals, iris theme toggle, viewfinder cursor, lightbox, footer with "Replay intro" + list of effects.
- Photos: placeholder artwork or the studio's real photos (open decision).
- **Done when:** studio owner approves look and feel.

## Phase 1 — Foundation and portfolio

Backend
- [ ] Owner's Cloudflare/Resend/domain accounts created, developer invited (see ARCHITECTURE.md → Accounts); confirm Bot Fight Mode, WAF rule, Workers Rate Limiting binding and Pages build limit on the account
- [x] Add `apps/api` and `packages/shared` to the workspace; TS strict, ESLint, Prettier, Vitest
- [x] Wrangler config: D1, R2, vars, secrets; local dev works
- [x] Migrations: settings, admin_users, sessions, categories, stories, photos, videos, testimonials
- [ ] Admin auth (login/logout/me), session cookie, Origin check, login rate limit; measure PBKDF2 CPU; password reset by email + break-glass script — *built and tested locally; CPU not measured (needs the account)*
- [ ] Upload through Worker R2 binding (streamed); measure CPU; photo register endpoint — *built and tested locally; CPU not measured (needs the account)*
- [x] Portfolio CRUD + reorder; public read endpoints
- [x] Rebuild endpoint calling Pages deploy hook (debounced, with `rebuild_pending` + 5-min cron so no edit is lost) — *tested with the local watcher; the real hook needs the account*
- [x] Admin as a single SPA shell with `_redirects` fallback

Front end
- [x] Astro pages: home, portfolio/[category], stories/[slug], films, about, contact
- [x] Admin: login, categories, stories, photo upload (Web Worker resize → WebP, 3 sizes, optional watermark), drag-to-reorder, publish
- [x] Design tokens (palette D), fonts, theme toggle, header/footer, WhatsApp + call buttons

Motion
- [x] Lenis + GSAP setup with reduced-motion guard
- [x] Focus-pull hero, darkroom reveal, lightbox with Flip, iris toggle

**Done when:** owner uploads a story and it appears on the live site within ~2 minutes; works on a mid-range Android phone.

## Phase 2 — Packages and availability

Backend
- [x] Migrations: tiers, teams, packages, addons, date_blocks (0004, 0005)
- [x] CRUD endpoints; `GET /api/availability`; `POST /api/estimate`; `GET /api/prices`
- [x] `packages/shared/pricing.ts` + `capacity.ts` + `window.ts` with tests

Front end
- [x] `/packages` (E8 line-draw list, live prices); `/estimate` (reusable estimator, availability calendar)
- [x] Admin: tiers, teams, packages, add-ons, date blocks, rules (window, advance, travel zones)

Motion
- [x] Arc carousel on home (built earlier), price count-up on the estimate total. Card tilt not built (the packages are rows, not cards)

**Done when:** a customer sees correct free dates and a correct live price for any package/add-on combination (tests pass).

## Phase 3 — Booking and payments

Plan approved 2026-12-09 (with the owner's changes A and B). Built in steps; every step ends with unit tests, desktop Chromium e2e (1 worker), lint, `map:check`, PROJECT_MAP.md, a commit and a push to `phase-3`.

- [x] **3.1 Foundations.** Migration `0007`: settings columns (UPI, bank, enabled methods, hold hours, refund tiers, receipt/refund/booking prefixes and counters, GST), booking columns (source, quote link, advance snapshot, lines snapshot, IP hash), tables `booking_addons`, `payments`, `receipts`, `refunds`, `reschedule_requests`, `quote_requests`, `booking_changes` (audit log). Pure, tested code in `booking-core`: refund suggestion and tier validation, advance override rules (**A**), FY receipt numbering, GST, derived payment status, billing adjustments, booking code and phone masking.
- [x] **3.2 Settings.** API + admin screen "Payments & bookings": UPI / bank / cash on or off, UPI ID and name, bank details, default advance (mode + value, default 25%), hold hours, refund tiers, booking window, receipt prefix, GST. Public site endpoint exposes only what the public may see. Placeholder UPI and bank details in seed data only.
- [x] **3.3 Creating bookings** (module `bookings`). `POST /api/bookings`: price version + `expectedTotal` → `409 price_changed`; prices, advance, hold hours and refund tiers frozen; capacity guard in one D1 batch (`409 slot_taken`, nothing written); expired holds never count; Turnstile port, rate limits, at most 2 unpaid bookings per phone and per IP; server-side state machine; hourly hold-expiry cron. Booking codes: 8 characters from an unambiguous alphabet with the prefix from settings (e.g. `AS-7K3M9QX2`). **B:** `POST /api/quote-requests` (public, Turnstile, rate limit): a custom quote request that holds no capacity, takes no payment, emails the owner.
- [x] **3.4 Customer payments.** `GET /api/bookings/:code` (rate-limited, phone masked to the last 4 digits), screenshot upload with the mandatory magic-byte check, UTR submission with the amount fixed by the server, payment instructions (UPI link + QR, bank details).
- [x] **3.5 Admin side.** Bookings list and detail, verification queue, verify / reject / cash entry, atomic receipt numbering, billing adjustments (discount, extra charge, total override, reason required, logged). **A:** custom advance on any one booking (percent or fixed), stored with who, when and why in `booking_changes`; never below what is already paid, never above the total; the new amount shows on the customer's page at once; fires an event (email to the customer). **B:** quote requests list; create a booking from a request or from scratch (phone enquiry) with a custom total and custom advance, through the same guard batch (`409 slot_taken`), holding the date for the hold hours in settings; the customer gets the `/booking/?c=<code>` link by email, the admin gets a WhatsApp share button (a plain `wa.me` link). Admin-created bookings skip Turnstile and the 2-unpaid limit but not the guard or the state machine. **Stale submissions:** the verification queue shows how long each `payment_submitted` booking has waited and highlights any over 24 h; they are never auto-expired (the dates stay held).
- [x] **3.6 Cancellation, refunds, reschedule requests.** Customer cancel request (immediate from `pending_payment`, otherwise `cancellation_requested` with the suggested refund from the booking's frozen tiers); admin approve / change amount / decline / direct cancel; days released at once; refund record, "refunded" with UTR, refund-note number. Reschedule: customer request stored and owner emailed; the admin's atomic move is Phase 4.
- [x] **3.7 Emails** through the Mailer port (console mailer in dev and tests, Resend in Phase 5): customer and owner mails from SPEC §9, triggered by events; a failing mail never fails the request. **Daily cron** emails the owner a reminder listing payments waiting more than 24 h.
- [x] **3.8 Front end.** `/book` (package → days → add-ons → details → payment method → instructions; `price_changed` and `slot_taken` handled; **B:** "Request a custom quote": event type, dates, location, notes, contact), `/booking/?c=<code>` (status, UTR form, balance, cancel, receipts), receipt and refund-note PDFs in the browser (pdf-lib), UPI QR lazy-loaded on the payment step only, petals on confirmation.
- [x] **3.9 Done-when e2e, audits** (a11y, perf, UX), docs and status.

Also in this phase: per-package advance override (`advance_mode_override`), balance payments from the booking page through the same UTR form (the amount is fixed by the server). Sending a balance link is Phase 4.

**Done when:** a booking goes request → UTR submitted → owner verifies → receipt downloads, with no manual workarounds; expired holds release; a custom-quote request becomes a held booking that the customer pays through the same flow.

## Phase 4 — Dashboard

Plan approved 2026-12-10 (answers in DECISIONS.md → Phase 4). Built on branch `phase-4`; every step ends with unit tests, desktop Chromium e2e, lint, map:check, PROJECT_MAP.md, a commit and a push.

- [x] **4.1 Money and event figures (API).** Received, waiting to be checked, balance due, refunds owed; per month and per team; upcoming events; revenue by month.
- [x] **4.2 Dashboard screen.** Summary cards, upcoming events, revenue chart, badges, refunds list. It becomes the admin home.
- [x] **4.3 Teams and calendar.** Assign a team to a booked day; calendar of teams, holds, bookings, closed and limited dates.
- [x] **4.4 Admin reschedule.** Atomic move through the capacity guard, directly or from a request; customer emailed.
- [x] **4.5 Balance.** "Send balance reminder" email and a WhatsApp share of the booking link.
- [x] **4.6 Enquiries.** Contact-page form (Turnstile, rate limit), owner email, admin list.
- [x] **4.7 Bookings table, ledger, CSV.** Payment-status and date filters; payments ledger; CSV made in the browser.
- [x] **4.8 Completed bookings and settings.** Daily job and a manual action; check every SPEC §7 setting is editable.
- [x] **4.9 Done-when e2e, audits** (a11y, perf, UX), docs and status.

**Done when:** owner can run a month entirely from the dashboard.

## Phase 5 — Launch polish

Plan written 2026-12-10 on branch `phase-5` (cut from `phase-4`). Part A needs no account and no decision. Parts B and C wait.

**A. Can be done now**

- [x] **5.1 Lint clean-up:** the unused `eslint-disable no-empty` in `apps/web/src/components/IntroCover.astro`.
- [x] **5.2 Resend mailer:** the adapter and unit tests with a mocked `fetch` (no real key, nothing sent).
- [x] **5.3 Home page speed:** bring mobile LCP towards 2.5 s without shortening or removing the intro. Partly done 2026-12-10: phones now preload the photo they show (58 KB less). Lighthouse mobile, local, real-size test photos, median of 5: 3.83 s before, 3.63 s after, runs range 2.4–3.9 s. Still over target; the biggest item left is the 196 KB hero photo (needs a smaller upload size, owner decision). Closed 2026-12-11: about 3.9 s accepted (DECISIONS #35).
- [x] **5.4 Other browsers:** public-site e2e on Firefox, WebKit, Pixel and iPhone emulation, one at a time, 3 GB free before each (admin e2e stays Chromium desktop, DECISIONS). Results 2026-12-10:
  - First run: contrast and hidden-button failures on phones, accessibility-scan crashes on Firefox. Fixed by the owner answers (DECISIONS #29, #30, #33).
  - Final run 2026-12-11: WebKit 52 passed, 1 skipped; Firefox 52, 1 skipped; Pixel 7 53; iPhone 14 52 passed, 1 failed (contact links measured while the card animation was still growing them; effect only, left as is, DECISIONS #36).
- [x] **5.5 Deploy runbook** (`docs/DEPLOY.md`: first deploy, secrets, backup and restore, admin break-glass reset) and an up-to-date `docs/NEEDS_OWNER_ACCOUNT.md`.

**B. Needs the owner's accounts** (docs/NEEDS_OWNER_ACCOUNT.md)

- [ ] Resend domain DNS verification and a real email arriving
- [ ] Production domain, R2 custom domain, secrets, first deploy
- [ ] Real-device testing (Android and iPhone), Lighthouse on the live site

**C. Needs the owner's decision or real content**

- [ ] SEO: meta, Open Graph, sitemap, LocalBusiness JSON-LD, alt text audit (needs the studio's name, address and domain)
- [ ] Privacy policy and terms pages, consent checkbox (needs the owner's wording)
- [ ] Shutter intro, prints table, shutter-wipe transitions, viewfinder cursor: check what Design V2 already covers before building
- [ ] Accessibility pass with a screen reader

**Done when:** v1 is live on the studio's domain.

## Phase 6 — Photo selection (required)

Plan written and approved 2026-12-11 (branch `phase-6`; DECISIONS #38–#46). The owner's brief of 2026-12-11 replaces SPEC.md §8 where they differ (SPEC is rewritten in 6.1).

- [x] **6.1 Rules and data:** migrations for `galleries`, `gallery_photos`, `selections`; extra-photo cost and gallery states in booking-core; SPEC, DATA_MODEL and API brought up to date. Also the 10-minute D1 windows for payment and screenshot uploads (DECISIONS #46). Tests: extra cost (limit, unlimited, price 0, reopen), states.
- [x] **6.2 Create a gallery:** for a booking: PIN, limit or unlimited, price per extra photo, downloads on/off. Admin screen. Tests: API and admin e2e.
- [x] **6.3 Storing and serving previews:** the serving method the owner picks; upload slots in batches, magic-byte checks, the size of each file recorded. Tests: slots, checks, duplicate names, who can read what.
- [x] **6.4 Folder upload:** pick or drop a folder; in the browser resize to 2048 px (WebP, about 300 KB), make a thumbnail, watermark, keep the file name; 3 at a time with "412 of 1,000" and time left; retry; skip duplicates; resume; warn before closing. Tests: queue, resume, duplicates, time left.
- [x] **6.5 Share and unlock:** email and WhatsApp link with PIN; PIN unlock with per-minute limit, lockout and D1 window; session cookie for that gallery only. Tests: lockout, cookie scope, wrong gallery.
- [x] **6.6 Customer gallery:** virtualised grid for 1,000, lightbox, heart, counter, "selected only", autosave, extra cost shown live. Tests: e2e on desktop and phone, 1,000 photos.
- [x] **6.7 Submit and reopen:** confirm screen with the picks, lock, billing adjustment logged on the booking, owner email, read-only summary, owner reopens. Tests: adjustment once only, resubmit, race with autosave.
- [x] **6.8 Owner's selection:** view, multi-select for print size and quantity, "Download selection kit" (.bat and CSV, copies only, size folders, missing.txt, no network), "Copy filenames for Lightroom". Tests: the script logic, and the .bat run for real on Windows in a temporary folder (spaces, capitals, missing files, unusual characters).
- [x] **6.9 Customer downloads:** one preview from the lightbox, and "Download my selection" as a ZIP built in the browser (fflate); off when the owner turns downloads off. Tests: contents of the ZIP, switch off.
- [x] **6.10 Delivery and clean-up:** delivery link and "Your photos are ready" email; "Work done → delete gallery" with confirm; storage meter against 10 GB; deletion and storage rules of DECISIONS #48 and #49 (only cancelled bookings delete by themselves; weekly reminder from 30 days after delivery; uploads blocked above 90%). Tests: delete removes every object, reminders, the 90% block.
- [x] **6.11 Done-when test, audits** (accessibility, performance, UX), status and docs. Also (2026-12-11): upload about 300 generated camera-size JPEGs (about 6000×4000, 8–12 MB) in desktop Chromium; resize one image at a time and release it after use; report peak browser memory and total time. And mutation testing of the gallery rules (money, PIN and lockouts, locked selections, upload resume, autosave): change the code on purpose and check a test fails; add tests for any change that goes unnoticed.
  - Results (2026-12-11, desktop Chromium, this laptop, local server): 100 of 1,000 picked, sent and copied by the kit. 300 generated 6000×4000, 9.6 MB JPEGs: 5.5 minutes, browser memory 100 MB at rest, peak 365 MB private (548 MB working set). **Memory is not flat:** it grows about as much as is sent (about 0.33 MB a photo; 600 photos peaked at 503 MB), held by Chrome’s main process; the page itself gives its memory back. Restarting the image worker did not change it. Originals are never kept. Looked into again the same day (30 minutes): it also happens in a plain Chrome with no test tool recording (its main process 49 → 155 MB over 300 photos). Chrome’s own list (`chrome://blob-internals`) shows three stored files a photo (600 files, 64 MB after 200), still there after a forced clean-up of the page, after restarting the image worker every 25 photos, and after leaving the page. No object link or kept copy was found in the app, so it is left as it is. `pnpm --filter web test:e2e load` repeats the measurement (`LOAD_PHOTOS` changes the number).
- [ ] **Follow-up (small, not started): videos in a gallery.** The owner adds YouTube or Google Drive links to a gallery; the customer sees them there and can watch. Watch only: no upload of video files, no picking of clips (DECISIONS #56).

**Free-plan budget for one 1,000-photo gallery:** about 2,000 upload requests and writes (limits: 100,000 requests and 100,000 rows a day; 1 million R2 writes a month). About 330 MB stored, so roughly 30 galleries fit in 10 GB beside the portfolio. Handlers stream or read small pages, to stay inside 10 ms CPU.

**Done when:** a couple selects 100 of 1,000 photos on a phone, submits, and the owner's kit copies exactly those originals into the new folder.

## Phase 7 — Razorpay (optional)

- [ ] Razorpay as a payment-method plug-in; checkout on booking page
- [ ] Signature-checked, idempotent webhook → verified payment + receipt
- [ ] Settings toggle

**Done when:** an online advance confirms instantly with no owner action.
