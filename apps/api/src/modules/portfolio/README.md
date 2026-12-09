# portfolio (API module)

The owner's work: categories, stories (albums), photos and films. Admin CRUD, the three-step photo upload, and the read-only public reads used by the static build.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `portfolioRoutes` | Admin routes (categories, stories, photos, uploads, videos); mount behind `requireAdmin` |
| `portfolioPublicRoutes` | Public `GET /categories`, `/stories`, `/stories/:slug`, `/videos` |
| `portfolioFromEnv(env, events)`, `createPortfolioService(deps)` | The service; `photoReady(id)` and `readyPhoto(id)` are for the studio module |

Emits `site.changed` when something public changes, and `photo.deleted` when a photo is removed.

## Error codes

`PORTFOLIO_NOT_FOUND` (404), `PORTFOLIO_SLUG_TAKEN` (409), `PORTFOLIO_CATEGORY_NOT_EMPTY` (409), `PORTFOLIO_ALREADY_REGISTERED` (409). Upload errors come from `media` (`MEDIA_*`).

## Dependencies

`media` (R2 storage, public photo shape), `events`, `lib/*`, `@studio/shared` schemas. D1 tables `categories`, `stories`, `photos`, `videos`.

## Config

None of its own (media URL comes from `media`).

## Copy it into another project

Copy with `media` and `events`, apply the migrations for the four tables, build your composition root like `app.ts`.
