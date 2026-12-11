# NEEDS THE OWNER'S ACCOUNT

Updated 2026-12-10 (Phases 1–4 built and tested locally, Phase 5 started). The order to do these in, with commands, is `docs/DEPLOY.md`. Add `--env production` to every `wrangler` command. Everything below needs a real account (the studio owner's, see CLAUDE.md rule 12), so it sits behind a stub or config locally. Do these when the accounts exist.

| # | What | Needs | Local stand-in | Done when |
|---|---|---|---|---|
| 1 | **Measure PBKDF2 on the deployed Worker** | Cloudflare account, deployed Worker | `GET /api/dev/pbkdf2-bench` (wall time on a laptop; not a valid CPU figure) | `wrangler tail` shows CPU ms for a login at 100,000 iterations. If over 10 ms, decide per DECISIONS.md #8: lower the count or move to Cloudflare Access |
| 2 | Measure upload CPU on the deployed Worker | Cloudflare account | Local upload works; CPU is not enforced locally | `PUT /api/admin/uploads/...` of a 2048 px WebP stays well under 10 ms CPU |
| 3 | Pages deploy hook + build settings | Cloudflare Pages project | Node watcher (`apps/api/scripts/rebuild-watcher.mjs`) runs `astro build` | `wrangler secret put REBUILD_HOOK_URL` (it is a secret, never a var); Pages has `PUBLIC_API_URL` and `NODE_VERSION=22.23.4`; a saved story is live in about 2 minutes |
| 4 | Check the Pages free monthly build limit | Cloudflare Pages | none | Limit noted in ARCHITECTURE.md; debounce settings adjusted if needed |
| 5 | Bot Fight Mode | Cloudflare zone | none | Enabled |
| 6 | WAF rate-limiting rule on `/api/*` | Cloudflare zone (Free plan includes 1 rule) | none | Rule active (e.g. 100 req/min per IP) |
| 7 | Workers Rate Limiting bindings | Cloudflare account | In-memory limiter with the same interface and numbers | `LIMIT_3`, `LIMIT_5`, `LIMIT_30` (declared in `wrangler.toml`) show on the deployed Worker and `429` shows up in a manual test |
| 8 | Resend: account, domain DNS, API key | Resend, domain | Mail goes to a stub outbox (`/api/dev/outbox`, console) | `wrangler secret put RESEND_API_KEY`, set `SITE_URL` (public site address, for email links); `MAIL_FROM` set; the password-reset email arrives |
| 9 | R2 bucket + custom domain `img.<domain>` | Cloudflare, domain | `/media/*` dev route reads the local R2 binding | `PUBLIC_MEDIA_URL` set to the custom domain; photos load from it |
| 10 | D1 database, secrets, cron triggers, first admin | Cloudflare account | Local D1, `pnpm --filter api admin:create` | `wrangler d1 create studio`, real `database_id` in the production env, `db:migrate:remote`, `admin:create -- <email> --remote` |
| 11 | `nosniff` on the R2 custom domain | Cloudflare zone | The dev `/media/*` route already sends it | A Transform Rule (response header) sets `X-Content-Type-Options: nosniff` on `img.<domain>`; checked with `curl -I` |
| 12 | Turnstile site + secret keys | Cloudflare account | Cloudflare's published always-pass test keys, or `TURNSTILE_STUB=1` offline (local and tests only; ignored in production) | Set the site key as `PUBLIC_TURNSTILE_SITE_KEY` in the Pages build settings. Real keys created; secret via `wrangler secret put TURNSTILE_SECRET` |
| 13 | `IP_HASH_SECRET` (key for the HMAC of client IPs, used by the "2 unpaid bookings per IP" limit) | Cloudflare account | `apps/api/.dev.vars` (git-ignored); the e2e stack passes a throwaway one | `wrangler secret put IP_HASH_SECRET` with 32+ random characters (for example `openssl rand -base64 32`). Never in git or `wrangler.toml`. Changing it later only resets the per-IP counts |
| 17 | `GALLERY_SECRET` (encrypts gallery PINs) | Cloudflare account | `apps/api/.dev.vars`; the e2e stack passes a throwaway one | `wrangler secret put GALLERY_SECRET` with 32+ random characters. Never in git. If it is changed, set a new PIN on each open gallery |
| 18 | Gallery bucket `studio-galleries` on its own domain, with the two header rules and CORS | Cloudflare account and domain | Served by the local Worker at `/media/g/` | DEPLOY.md → Gallery photo domain. Never enable r2.dev |
| 19 | Cache purge after deleting a gallery: create an API token that may purge the zone cache, then set `CF_ZONE_ID` and `CF_PURGE_TOKEN` with `wrangler secret put` | Not done | Not done | Not done |
| 14 | Private R2 bucket `studio-proofs` for payment screenshots | Cloudflare account | The local `PROOFS` binding (no account needed) | Create the bucket and **never** give it a custom domain or turn on public access (r2.dev). Screenshots are read only through `GET /api/admin/payments/:id/screenshot` with a session |
| 15 | Production block in `wrangler.toml`: database, buckets, vars, route, `workers_dev = false` | Cloudflare, domain | Top-level local config. **A production deploy today would have no database or storage** (Wrangler does not inherit them) | DEPLOY.md step 2 done; the dry run lists DB, BUCKET, PROOFS and LOGIN_LIMITER |
| 16 | Migration `0012` (rate-limit counters) on the real database | Cloudflare account | Local D1 | Applied with the other migrations; a sixth booking within 10 minutes answers `429` |
| 17 | Real UPI id, bank details, prices, travel zones, studio name, phone, address | The owner | Placeholders | Entered in the admin before the site is shared |
| 18 | Migrations `0010` and `0011` on the real database; daily completion and reminder jobs | Cloudflare account | Local D1 and local scheduled runs | `wrangler tail` shows the 03:00 UTC job running |

## Needs a real phone

Tests use emulated phones on a laptop. Check these on a mid-range Android phone (and an iPhone if one is to hand), ideally on the deployed site over mobile data:

- Choose many large photos from the gallery at once: the page does not crash or reload, and progress is believable.
- HEIC photos (iPhone, some Samsung): converted, or the "export as JPEG" message appears.
- Uploaded photos are upright and the watermark is readable.
- The screen stays on during a long upload; switch to another app and back mid-upload.
- Drag to reorder with a finger, and scroll past the grid without dragging by accident.
- WhatsApp and call buttons open the right app.
- Book a date, pay by UPI from the phone (the UPI button opens a payment app with the right amount), upload a screenshot.
- Send an enquiry from the contact page.
- Owner: run the Home, Calendar and Bookings screens on a phone.
- Public pages feel smooth: scroll, photo viewer swipe, theme toggle.
- TalkBack or VoiceOver: sign in, add a story, publish.
