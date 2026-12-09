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

Backend
- [ ] Migrations: customers, bookings, booking_days, booking_addons, payments, receipts
- [ ] `POST /api/bookings` with atomic capacity + holds; concurrency test
- [ ] Screenshot upload through the Worker (`PUT /api/bookings/:code/screenshot`, ≤ 5 MB) with a **mandatory magic-byte check** (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF....WEBP`) done on the first bytes while streaming; anything else → 415; the R2 content type is **set by the server from the detected type** (never the client header); served with `X-Content-Type-Options: nosniff`; test: wrong bytes with an image header are rejected. UTR submission
- [ ] Admin verify/reject; cash entry; receipt numbering (atomic); GST calc
- [ ] Hourly cron to expire holds
- [ ] Turnstile on public POSTs; WAF rate rule; Workers Rate Limiting binding per endpoint; max active holds per phone/IP
- [ ] Cancellation requests (customer), admin approve/decline/direct cancel, slot release, refund records + refund note PDF; refund policy tiers in settings (pure `refund.ts` with tests)
- [ ] Advance: percent or fixed, per-package override
- [ ] **Billing adjustments (owner request 2026-12-09):** at billing the owner can change the price of a booking by hand: add a discount and make custom changes (extra charges, a different total). Each adjustment is stored on the booking with who made it, when and a reason; the customer's quote and the adjusted total are both kept; receipts show the discount. Pure function in `booking-core` with tests. Open points in DECISIONS.md #13

Front end
- [ ] `/book` flow: package → days → add-ons → details → payment method → instructions (UPI link/QR, bank details with copy)
- [ ] `/booking/?c=<code>`: status, UTR form (amount fixed by server), receipts, pay balance, cancel
- [ ] Receipt PDF in browser (pdf-lib)

Motion
- [ ] Petals on confirmation

**Done when:** a booking goes request → UTR submitted → owner verifies → receipt downloads, with no manual workarounds; expired holds release.

## Phase 4 — Dashboard

Backend
- [ ] Summary, calendar, revenue queries; payments ledger; CSV export
- [ ] Rescheduling (request + admin atomic move)
- [ ] Daily cron marking bookings completed
- [ ] Balance payment links; enquiries endpoints; settings endpoints (payment toggles, advance %, hold hours, GST)

Front end
- [ ] Admin dashboard: cards, calendar, bookings table + filters, booking detail, verification queue, payments ledger, revenue chart, enquiries, settings

**Done when:** owner can run a month entirely from the dashboard.

## Phase 5 — Launch polish

- [ ] Resend emails (customer + owner), domain DNS verification
- [ ] SEO: meta, OG, sitemap, LocalBusiness JSON-LD, alt text audit
- [ ] Shutter intro, prints table, shutter-wipe page transitions, viewfinder cursor
- [ ] Lighthouse mobile pass (targets in DESIGN.md); accessibility pass; real-device testing (Android + iPhone)
- [ ] Lint clean-up: remove the unused `eslint-disable no-empty` in `apps/web/src/components/IntroCover.astro` (warning only)
- [ ] Privacy policy + terms pages, consent checkbox
- [ ] Production domain, R2 custom domain, secrets; `docs/RUNBOOK.md` with backup (weekly D1 export + Time Travel) and restore steps, admin break-glass reset

**Done when:** v1 is live on the studio's domain.

## Phase 6 — Photo selection (after launch)

- [ ] Migrations: galleries, gallery_photos, selections
- [ ] Admin gallery create + bulk preview upload (parallel, retried per file through the Worker, Web Worker resize ~2000 px, watermark)
- [ ] Customer gallery: PIN unlock, heart select, counter, filters, comments, submit + lock
- [ ] Filename export; owner notification; daily cron deleting expired galleries

**Done when:** a couple selects 100 of 1,000 photos and the owner exports the original filenames.

## Phase 7 — Razorpay (optional)

- [ ] Razorpay as a payment-method plug-in; checkout on booking page
- [ ] Signature-checked, idempotent webhook → verified payment + receipt
- [ ] Settings toggle

**Done when:** an online advance confirms instantly with no owner action.
