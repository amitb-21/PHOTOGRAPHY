# CLAUDE.md — Photography Studio Website

Read this file first in every session. Detailed docs live in `docs/`:

| File | What it holds |
|---|---|
| `docs/SPEC.md` | Every feature, by area |
| `docs/ARCHITECTURE.md` | Stack, hosting, repo layout, key flows, free-plan limits |
| `docs/DATA_MODEL.md` | D1 tables, fields, statuses, key SQL |
| `docs/API.md` | Every endpoint, request/response shape, auth |
| `docs/DESIGN.md` | Design V2: type, colour, layout, photo shapes, effects, performance rules |
| `docs/PHASES.md` | Build phases 0–7 with tasks and "done when" checks |
| `docs/DECISIONS.md` | Locked decisions, open questions, risks |
| `docs/DEPLOY.md` | First deploy, updates, backup, restore, rollback (never run on a real account yet) |

## Project in one paragraph

A website + admin dashboard for one photography studio in India that shoots weddings and other events (pre-wedding, haldi, mehendi, sangeet, reception, engagement, birthdays, corporate, maternity, baby). Customers browse the portfolio, estimate a price, check availability, book dates and pay an advance. The owner manages portfolio, packages, teams, bookings, payments and receipts from one dashboard. Everything runs on Cloudflare's free plan. Running cost target: ~₹730/year (domain only).

## Stack (locked)

- **Runtime:** Node **22.23.4** (`.nvmrc`; `engines: >=22.23.4`). Astro 7 refuses to start on older Node. Cloudflare Pages must use the same version: set `NODE_VERSION=22.23.4` in the Pages build settings.
- **Public site:** Astro **7.4.14** (pinned exactly), pages built ahead of time (static), deployed on Cloudflare Pages
- **Admin + interactive customer pages:** React islands inside Astro
- **API:** Hono on Cloudflare Workers, TypeScript
- **Database:** Cloudflare D1 (SQLite) with Drizzle ORM and Drizzle/Wrangler migrations
- **Files:** Cloudflare R2 (photos, payment screenshots); uploads streamed through the API Worker into R2 (no signed URLs)
- **Email:** Resend (free plan: 100/day, 3,000/month)
- **Motion:** GSAP + ScrollTrigger (+ Flip, Draggable, SplitText; all free incl. commercial use), Lenis smooth scroll; Matter.js only for the petals and Three.js only for the desktop Exhibit view, both loaded on demand
- **Admin server data:** TanStack Query (admin bundle only; added 2026-12-09). Public pages use no state library.
- **Small shared client state:** nanostores, kept inside the module that owns it (media, auth, ui). No Redux, no global store.
- **Validation:** Zod schemas shared between web and api
- **Tests:** Vitest
- **Module boundaries:** dependency-cruiser (`.dependency-cruiser.cjs`): modules are imported only through their `index.ts`, no circular imports
- **Package manager:** pnpm workspaces

## Hard rules

1. **Workers free plan = 10 ms CPU per request.** Keep every API handler light. No image processing, PDF generation or heavy crypto loops on the server. Images are resized/converted in the browser; PDFs are generated in the browser.
2. **Static first.** Public pages are pre-built. Data that must be live (availability, estimator prices, booking status) is fetched from the API on the client.
3. **Money is integer paise.** Never floats. Format with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`.
4. **Dates:** event days are `YYYY-MM-DD` strings in IST (Asia/Kolkata). Timestamps are UTC ISO strings. Never use `toISOString()` to get "today" in IST.
5. **Capacity is checked atomically** in one D1 batch / single conditional INSERT. Two customers must never get the last team on the same date.
6. **Payment verification is manual by default** (UPI, bank transfer, cash). Never mark a payment verified without an explicit owner action. Never trust a screenshot alone.
7. **Prices are live and frozen.** Static pages never decide a price; estimator/booking use live API prices; bookings carry `priceVersion` + `expectedTotal` and get `409 price_changed` on mismatch; booking prices are frozen at creation. See SPEC.md §3.
8. **Customers never log in; the public API defends itself:** Turnstile + rate limits + max active holds (ARCHITECTURE.md → Abuse protection). Admin must log in for every change.
9. **Payment methods are plug-ins.** Booking logic must not know which method was used. Razorpay is added later as one more method.
10. **No secrets in git.** Local secrets go in `apps/api/.dev.vars` (git-ignored). Production secrets via `wrangler secret put`.
11. **Accessibility and motion:** respect `prefers-reduced-motion` everywhere. Content must be visible without JavaScript on public pages. No animation in admin or booking-form steps beyond micro-feedback, except three owner-approved admin moments: the sign-in photo developing, the iris into the dashboard, and new thumbnails developing (2026-12-09).
12. **The domain, Resend, Cloudflare and payment accounts belong to the studio owner**, not the developer.

## How to work in this repo (instructions for Claude Code)

- **Ask before ambiguous decisions.** If a choice is not covered in `docs/DECISIONS.md`, stop and ask. Do not pick silently.
- **Plan before multi-file changes.** For any task touching 3+ files or a new phase: write a short plan, get approval, then build.
- **One phase at a time.** Follow `docs/PHASES.md`. Do not start the next phase's features early.
- **Every new file goes in `docs/PROJECT_MAP.md` in the same commit** (one line: path and purpose). `pnpm map:check` fails otherwise. Moving or deleting a file updates the map too.
- **Keep docs true.** When a decision changes or a schema/endpoint is added, update the matching `docs/*.md` in the same change.
- **Tests required** for: pricing/estimate calculation, capacity/availability, slot holds and expiry, receipt numbering, payment status derivation, GST calculation, `price_changed` handling, refund suggestion, reschedule swap, rate-limit responses.
- **Pull requests (rule from 2026-12-09):** Claude may open AND merge PRs into `main` itself with `gh`, using a **merge commit (not squash)** and keeping the branch, but only when lint, unit tests and the desktop Chromium e2e are all green, and only after showing the owner the PR link and getting the reply "merge". Never push directly to `main`; always go through a PR. (`gh` lives in `C:\Program Files\GitHub CLI\gh.exe`; it may be missing from the shell PATH.)
- **Be concise in reports.** Say what changed and what's left. No overclaiming: if something wasn't tested, say so.
- **Migrations:** every schema change is a new migration file; never edit an applied migration.

## Commands

```bash
pnpm install
pnpm --filter web dev                     # Astro dev server (proxies /api and /media to the local Worker)
pnpm --filter web build:local             # astro build with a throwaway local API (the build needs PUBLIC_API_URL)
# add STACK_SEED=1 in front of build:local for placeholder content (local only)
pnpm --filter api rebuild-watcher         # local stand-in for the Pages deploy hook (port 8788)
pnpm --filter api admin:create -- <email> # first admin (password from ADMIN_PASSWORD or prompt; min 16 chars)
pnpm --filter api dev                     # wrangler dev (Hono API, local D1/R2)
pnpm --filter api db:migrate:local        # wrangler d1 migrations apply <db> --local
pnpm --filter api db:migrate:remote       # wrangler d1 migrations apply <db> --remote
pnpm --filter web phone                   # local stack open to the Wi-Fi network, to test from a phone
pnpm --filter web laptop                  # the same stack, only for this computer (http://127.0.0.1:8787/)
pnpm --filter web test:quick              # site suite on desktop Chromium, reduced motion and JS off (2 workers)
pnpm test                                 # vitest, one package at a time, at most 2 workers
bash scripts/suite.sh [checks site admin done]  # a step's checks (site:<project> = one other browser); stops its own processes, needs 3 GB free for e2e
pnpm lint && pnpm typecheck
pnpm deps:check                           # module boundaries + circular imports (dependency-cruiser)
pnpm deps:graph                           # rewrite docs/deps/*.md and the module table in docs/PROJECT_MAP.md
pnpm map:check                            # every source file is in docs/PROJECT_MAP.md, graphs are current
pnpm --filter web test:e2e                # local Worker + build + Playwright: site, admin, done-when (about 25 min)
pnpm --filter web test:e2e admin -g upload # one suite (site | admin | done-when) with Playwright arguments
pnpm --filter web test:e2e load           # 300 camera-size photos: upload time and browser memory (about 6 min)
pnpm --filter web test:e2e:report <dir>   # open apps/web/test-results/runs/<time>/<suite>/report
```

Node: use the version in `.nvmrc` (22.23.4), e.g. `fnm use` / `nvm use`. Astro 7 refuses older Node. `test:e2e` needs ports 8787 and 8788 free (stop `wrangler dev` and the rebuild watcher first).

## Repo layout (target)

```
/apps/web           Astro site: public pages, customer booking pages, admin (React islands)
/apps/api           Hono Worker: src/app.ts composition root, src/modules/<feature>/ (routes, service, repository), migrations, cron
/packages/booking-core  pure booking rules (money, dates, capacity, pricing, status machine)
/packages/payments  PaymentMethod strategy + registry
/packages/shared    Zod schemas shared by web and api
/packages/media     browser photo pipeline, upload queue, focal points
/packages/motion    effect registry bound by data-effect
/packages/ui        design tokens, base styles, Pic, Icons
/docs               Project docs (this folder); docs/PROJECT_MAP.md is the map
```

## Skills to use

`docs/DESIGN.md` and `docs/DECISIONS.md` always win over skill advice. If a skill recommends something that conflicts with the docs, list the conflict and ask; do not apply it.

- **Every UI task, every phase:** `audit-suite:web-animation-design` (easing, duration, stagger), `audit-suite:make-interfaces-feel-better` (visual details, micro-interactions), `audit-suite:emil-design-engineering` (touch, mobile Safari, keyboard, layout shift, a11y).
- **New pages or screens:** `frontend-design:frontend-design`.
- **End of each phase:** `audit-suite:audit-as-a11y-eng`, `audit-suite:audit-as-perf-eng`, `audit-suite:audit-as-ux-eng`.
- **Playwright tests:** `ultrapowers-dev:e2e-testing` (accessible selectors, no fixed sleeps, one retry, trace + screenshot on failure).
- **Backend phases (1 and later):** `ultrapowers-dev:api-design`, `ultrapowers-dev:auth-security`, `ultrapowers-dev:sql-best-practices`, `ultrapowers-dev:testing-tdd`.

## Current status

- Refactor into a modular monolith (9 steps) done on branch `phase-2` (2026-12-09): tooling, booking-core, estimator state, payments + state machine + events, API modules, media, motion, ui, admin state, docs. Intended behaviour is unchanged; known differences: API error codes are renamed with a module prefix, `pages/design-options/*` no longer animate, and the start order of unpinned effects can differ slightly (DECISIONS.md → Refactor decisions). See docs/ARCHITECTURE.md and docs/PROJECT_MAP.md. Still to check by hand: the visual look on a laptop, phones, Firefox, Safari.

- Phase 0 done (on `main`, tag `phase-0-demo`).
- Design V2 finished and merged to `main` (tag `design-v2`, 2026-12-09). Chromium desktop suite passed (site 30, admin 19, done-when 1). Lighthouse mobile: a11y 100, best practices 100, CLS 0, LCP 2.8–3.4 s (target 2.5 s, open). Not built: Exhibit 3D view. Not tested: phone, Firefox, Safari.
- Phase 1 built and tested **locally** on branch `phase-1`, not merged, awaiting owner review (2026-12-07). Playwright (last full run): passing apart from the known issue below, on Chrome, Firefox, WebKit, emulated Pixel 7 and iPhone 14, reduced motion and JS off, with axe on every page and admin screen. Published story appears on the locally rebuilt site in about 12 s. Lighthouse mobile (local, fonts self-hosted): performance 100, accessibility 100, best practices 100, LCP ≤ 1.2 s.
- Not tested: real phones, live site, deployed CPU, real email. See `docs/NEEDS_OWNER_ACCOUNT.md`.
- Phase 2 (packages, add-ons, tiers/teams, date limits, estimator, availability calendar) built on branch `phase-2`, awaiting owner review (2026-12-09). Unit tests: shared, API and web pass. Chromium desktop e2e passes for the new public pages (reduced motion and JS-off included for `/packages`) and the five new admin screens. Placeholder prices and travel zones only. Not merged; do not start Phase 3 until approved.
- Phase 3 (booking, payments, receipts, refunds, emails, `/book`, `/booking`) done and merged to `main` (PR #2, `eabea7b`, 2026-12-10). Unit tests and desktop Chromium e2e passed locally. Placeholder UPI and bank details. Not tested: phones, Firefox, Safari, real UPI payment, real email, deployed CPU.
- Phase 4 (dashboard: figures, calendar, teams, reschedule, balance reminder, enquiries, ledger + CSV, completion) done and merged to `main` (PR #3, `b27b749`, 2026-12-11). Unit tests and desktop Chromium e2e passed locally. New migration `0011`. Not tested: phones, Firefox, Safari, real email, deployed CPU.
- Phase 5, the part needing no accounts, done on branch `phase-5` (2026-12-11): lint clean, Resend adapter (faked fetch only), deploy runbook, 960 px photo size, rate-limit bindings for production with longer windows in D1 (migration `0012`), other-browser runs. Mobile LCP about 3.9 s accepted. Left: SEO, privacy and terms (need the owner's details), going live (needs accounts), real devices and screen reader.
- Phase 6 (photo selection: galleries, PIN, folder upload, picking, extra-photo billing, selection kit, downloads, delivery, deletion and storage rules) built on branch `phase-6` (2026-12-11), awaiting merge. Unit tests and desktop Chromium e2e passed locally. New migrations `0013`–`0015`. Videos are not handled (owner to decide). Not tested: phones, Firefox and Safari for the full suite, real email, the cache purge and photo-domain headers on Cloudflare, SmartScreen on the kit, pasting into Lightroom.

## Known issues

- **Testing in Firefox:** the accessibility (axe) scans crash the Firefox test browser ("Page crashed"), so they run on Chromium and WebKit only (DECISIONS #33, `apps/web/e2e/app.ts`). Every functional test still runs on Firefox. **Manual check in real Firefox, including dark mode, before launch.**
