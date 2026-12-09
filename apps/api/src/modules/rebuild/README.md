# rebuild (API module)

Asks Cloudflare Pages to rebuild the static site after public content changes, at most once in a while, and retries failures from cron.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `rebuildRoutes` | Admin "Rebuild site" routes (status, force) |
| `rebuildFromEnv(env, { hook?, clock? })` | Service: `request(waitUntil)`, `runPending()`, `force()`, `state()` |
| `createRebuildService({ repo, hook, clock })`, `decideRebuild`, `urlHook` | Pure decision and the hook caller, for reuse and tests |

Listens to nothing itself: `app.ts` subscribes it to the `site.changed` event.

## Error codes

`REBUILD_HOOK_FAILED` (502), `REBUILD_RATE_LIMITED` (429).

## Dependencies

`lib/clock`, `lib/http`; D1 `settings` (rebuild flags).

## Config

Worker secret `REBUILD_HOOK_URL` (never in git). Locally `apps/api/scripts/rebuild-watcher.mjs` stands in.

## Copy it into another project

Copy the folder, keep the `rebuild_*` columns, mount `rebuildRoutes`, subscribe `request` to your change event.
