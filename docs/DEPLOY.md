# DEPLOY.md — first deploy, updates, backup and recovery

**Nothing here has been run against a real Cloudflare account.** The production config block was checked only with `wrangler deploy --dry-run`. Treat every command as untested until it has worked once.

All accounts (Cloudflare, domain, Resend) belong to the studio owner (CLAUDE.md rule 12). `<domain>` below is the studio's domain. Run commands from the repo root with Node 22.23.4.

Order matters: **database → API Worker → site**. The site build reads its content from the live API.

## 0. Before you start

- [ ] Owner has Cloudflare and Resend accounts; developer invited as a member
- [ ] Domain is on Cloudflare (a zone), so routes, R2 custom domain and rules work
- [ ] `pnpm lint && pnpm typecheck && pnpm test` and the e2e suites pass on the commit being deployed
- [ ] `apps/web/dist` is empty or absent, and so is `apps/web/public/test-photos`. The Worker config still lists local static assets, so a deploy from a working laptop would upload whatever sits in `dist` (including local test photos). Deploying from a fresh clone avoids this.

## 1. Create the resources

```bash
cd apps/api
pnpm exec wrangler login
pnpm exec wrangler d1 create studio            # note the database_id it prints
pnpm exec wrangler r2 bucket create studio-media
pnpm exec wrangler r2 bucket create studio-proofs
pnpm exec wrangler r2 bucket create studio-galleries
```

`studio-proofs` holds payment screenshots: **never** give it a custom domain or turn on public access.

## 2. Fill in `apps/api/wrangler.toml`

Wrangler does **not** copy database, storage or vars from the top level into `[env.production]`. Without the block below a production deploy has no database.

1. Put the real `database_id` in the top-level `[[d1_databases]]` too (the admin and migration scripts read it). Local data is kept under the id, so run `db:migrate:local` again afterwards.
2. Under `[env.production]` add `workers_dev = false` and the route.
3. Add the vars and bindings:

```toml
[env.production]
workers_dev = false
routes = [{ pattern = "<domain>/api/*", zone_name = "<domain>" }]

[env.production.vars]
ENV = "production"
COOKIE_SECURE = "true"
EMAIL_MODE = "resend"
ALLOWED_ORIGINS = "https://<domain>"
SITE_URL = "https://<domain>"
PUBLIC_MEDIA_URL = "https://img.<domain>"
MAIL_FROM = "Studio name <bookings@<domain>>"

[[env.production.d1_databases]]
binding = "DB"
database_name = "studio"
database_id = "<id from step 1>"
migrations_dir = "migrations"

[[env.production.r2_buckets]]
binding = "BUCKET"
bucket_name = "studio-media"

[[env.production.r2_buckets]]
binding = "PROOFS"
bucket_name = "studio-proofs"

[[env.production.r2_buckets]]
binding = "GALLERY"
bucket_name = "studio-galleries"
```

The rate-limit bindings (`LIMIT_3`, `LIMIT_5`, `LIMIT_30`) are already declared at the end of `wrangler.toml`: leave them. Without them the Worker refuses every limited request (booking, payment, sign-in). Change a `namespace_id` only if the account already uses it.

Wrangler warns that the route "will attempt to serve Assets": harmless while `dist` is empty.

## 3. Secrets

Always with `--env production`; without it the secret goes to a different Worker. Never in git or `wrangler.toml`.

```bash
pnpm exec wrangler secret put RESEND_API_KEY   --env production
pnpm exec wrangler secret put IP_HASH_SECRET   --env production   # 32+ random characters
pnpm exec wrangler secret put GALLERY_SECRET   --env production   # 32+ random characters
pnpm exec wrangler secret put TURNSTILE_SECRET --env production
pnpm exec wrangler secret put REBUILD_HOOK_URL --env production   # after step 6
```

## 4. Database, API, first admin

```bash
pnpm exec wrangler d1 migrations apply studio --remote --env production
pnpm exec wrangler deploy --env production      # check the printed bindings: DB, BUCKET, PROOFS, GALLERY, LIMIT_3, LIMIT_5, LIMIT_30
pnpm admin:create -- <owner email> --remote     # asks for a password, 16+ characters
```

Check: `curl https://<domain>/api/public/settings` answers with JSON; `https://<domain>/api/dev/outbox` answers 404.

## 5. Photos domain

In the R2 bucket `studio-media`: connect the custom domain `img.<domain>`. Add a Transform Rule that sets the response header `X-Content-Type-Options: nosniff` on it. Check with `curl -I`.

## 6. The site (Cloudflare Pages)

Create a Pages project from the GitHub repo, production branch `main`:

| Setting | Value |
|---|---|
| Build command | `pnpm --filter web build` |
| Output directory | `apps/web/dist` |
| `NODE_VERSION` | `22.23.4` |
| `PUBLIC_API_URL` | `https://<domain>` |
| `PUBLIC_TURNSTILE_SITE_KEY` | the Turnstile site key |

Add the custom domain `<domain>`. Then create a deploy hook for `main` and store it as the `REBUILD_HOOK_URL` secret (step 3). The hook URL is a secret.

## 7. Zone protection

- Bot Fight Mode on
- One WAF rate-limiting rule on `/api/*` per IP (for example 100 requests a minute)
- Turnstile widget for `<domain>`

## 8. First checks on the live site

- [ ] Sign in at `https://<domain>/admin/`; `wrangler tail --env production` shows login CPU under 10 ms (DECISIONS.md #8 if not)
- [ ] Upload one photo, publish a story, see it on the site within a few minutes
- [ ] "Forgot password" email arrives
- [ ] Send an enquiry and a test booking from a real phone; the owner gets both emails
- [ ] Enter the real UPI and bank details in Settings, and replace placeholder prices, before sharing the address

## Updating later

If photos were uploaded before the 960 px size existed, make their copies **before** deploying the code that lists it (needs `pnpm install` and `wrangler login`): `pnpm --filter web photos:backfill-960 --remote`.

```bash
cd apps/api
pnpm exec wrangler d1 export studio --remote --env production --output backup-before-deploy.sql
pnpm exec wrangler d1 migrations apply studio --remote --env production
pnpm exec wrangler deploy --env production
```

Then merge to `main`; Pages builds the site. A failed site build keeps the last good one online.

## Backup

- **Weekly:** `pnpm exec wrangler d1 export studio --remote --env production --output studio-YYYY-MM-DD.sql`. The file holds customers' names and phone numbers: keep it somewhere private, never in git.
- **D1 Time Travel** (automatic): restore to any minute of the last 7 days.
- **Photos:** no separate backup in v1; the studio keeps the originals.

## Restore

Recent mistake (under 7 days):

```bash
pnpm exec wrangler d1 time-travel info studio --env production
pnpm exec wrangler d1 time-travel restore studio --env production --timestamp=2026-01-31T09:00:00Z
```

This rewinds the whole database: bookings and payments made after that time are lost. Export first.

From an export file: create a new database (`wrangler d1 create studio-restored`), load it (`wrangler d1 execute studio-restored --remote --file studio-YYYY-MM-DD.sql`), put its id in `wrangler.toml`, deploy.

## Locked out of the admin

1. "Forgot password" on the sign-in page (needs email working).
2. Otherwise, with Cloudflare account access, from `apps/api`:
   `pnpm admin:reset-password -- <owner email> --remote`. It also signs out every session.

## Rolling back

- Site: Pages → Deployments → the previous one → "Rollback".
- API: `pnpm exec wrangler rollback --env production`. Migrations are not undone by this.

## Cache purge for deleted galleries

Create a Cloudflare API token with the cache purge permission for the zone, then:

```bash
cd apps/api
wrangler secret put CF_ZONE_ID
wrangler secret put CF_PURGE_TOKEN
```

Without them a deleted photo can still be served from the cache for up to a day.

## Gallery photo domain (photo selection)

Previews are read straight from the `studio-galleries` bucket (DECISIONS #39), so these are set once on the owner's account:

1. R2 → `studio-galleries` → connect a custom domain, for example `photos.<domain>`. **Leave the r2.dev address off.**
2. Set the Worker variable `GALLERY_MEDIA_URL` to that address.
3. Rules → Transform Rules → Modify response header, for that hostname: set `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer` (R2 cannot add these itself).
4. R2 → CORS policy on the bucket: allow `GET` from the website's address only (needed for the customer's ZIP download).
