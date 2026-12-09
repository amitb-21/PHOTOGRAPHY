# studio (API module)

The studio's own details (name, contact, about page) and testimonials. Admin edit routes and the public `/site` and `/testimonials` reads.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `studioRoutes` | Admin: `GET/PUT /settings`, testimonials CRUD |
| `studioPublicRoutes` | Public `GET /site`, `GET /testimonials` |
| `studioFromEnv(env, events)`, `createStudioService(deps)` | The service; `forgetPhoto(id)` clears the about photo |

Reacts to the `photo.deleted` event (wired in `app.ts`). Emits `site.changed`.

## Error codes

`STUDIO_NOT_FOUND` (404).

## Dependencies

`portfolio` (is this photo ready? give me the public photo), `media` (URL base), `events`. D1 `settings` (studio columns), `testimonials`.

## Config

None.

## Copy it into another project

Copy it; replace the about-photo lookup in `compose.ts` if you have no portfolio module.
