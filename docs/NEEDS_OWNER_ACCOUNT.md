# NEEDS THE OWNER'S ACCOUNT

Phase 1 is built and tested locally. Everything below needs a real account (the studio owner's, see CLAUDE.md rule 12), so it sits behind a stub or config locally. Do these when the accounts exist.

| # | What | Needs | Local stand-in | Done when |
|---|---|---|---|---|
| 1 | **Measure PBKDF2 on the deployed Worker** | Cloudflare account, deployed Worker | `GET /api/dev/pbkdf2-bench` (wall time on a laptop; not a valid CPU figure) | `wrangler tail` shows CPU ms for a login at 100,000 iterations. If over 10 ms, decide per DECISIONS.md #8: lower the count or move to Cloudflare Access |
| 2 | Measure upload CPU on the deployed Worker | Cloudflare account | Local upload works; CPU is not enforced locally | `PUT /api/admin/uploads/...` of a 2048 px WebP stays well under 10 ms CPU |
| 3 | Pages deploy hook + build settings | Cloudflare Pages project | Node watcher (`apps/api/scripts/rebuild-watcher.mjs`) runs `astro build` | `wrangler secret put REBUILD_HOOK_URL` (it is a secret, never a var); Pages has `PUBLIC_API_URL` and `NODE_VERSION=22.23.4`; a saved story is live in about 2 minutes |
| 4 | Check the Pages free monthly build limit | Cloudflare Pages | none | Limit noted in ARCHITECTURE.md; debounce settings adjusted if needed |
| 5 | Bot Fight Mode | Cloudflare zone | none | Enabled |
| 6 | WAF rate-limiting rule on `/api/*` | Cloudflare zone (Free plan includes 1 rule) | none | Rule active (e.g. 100 req/min per IP) |
| 7 | Workers Rate Limiting binding | Cloudflare account | In-memory limiter with the same interface | Binding `LOGIN_LIMITER` exists and `429` shows up in a manual test |
| 8 | Resend: account, domain DNS, API key | Resend, domain | Mail goes to a stub outbox (`/api/dev/outbox`, console) | `wrangler secret put RESEND_API_KEY`; `MAIL_FROM` set; the password-reset email arrives |
| 9 | R2 bucket + custom domain `img.<domain>` | Cloudflare, domain | `/media/*` dev route reads the local R2 binding | `PUBLIC_MEDIA_URL` set to the custom domain; photos load from it |
| 10 | D1 database, secrets, cron triggers, first admin | Cloudflare account | Local D1, `pnpm --filter api admin:create` | `wrangler d1 create studio`, real `database_id` in the production env, `db:migrate:remote`, `admin:create -- <email> --remote` |
| 11 | `nosniff` on the R2 custom domain | Cloudflare zone | The dev `/media/*` route already sends it | A Transform Rule (response header) sets `X-Content-Type-Options: nosniff` on `img.<domain>`; checked with `curl -I` |
| 12 | Turnstile site + secret keys | Cloudflare account | Not needed until Phase 3 (public POSTs) | Keys created |
