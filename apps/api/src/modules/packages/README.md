# packages (API module)

What the studio sells and when it can deliver: tiers, teams, packages, add-ons, date limits, pricing rules, plus the live prices, free dates and estimate the customer pages call.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `packagesRoutes` | Admin routes (tiers, teams, packages, add-ons, date-blocks, pricing-settings) |
| `packagesLiveRoutes` | `GET /prices`, `GET /availability`, `POST /estimate`; always `no-store` |
| `packagesPublicRoutes` | Public `GET /packages` for the static build |
| `packagesFromEnv(env, events, clock?)`, `createPackagesService(deps)` | The service |

Any change that can alter a price bumps `price_version` and emits `site.changed`. The money, window and capacity rules live in `packages/booking-core`.

## Error codes

`PACKAGES_NOT_FOUND`, `PACKAGES_TIER_IN_USE`, `PACKAGES_PACKAGE_IN_USE`, `PACKAGES_CAPACITY_BELOW_BOOKED` (with `dates[]`), `PACKAGES_DATE_OUT_OF_WINDOW`, `PACKAGES_RANGE_TOO_LONG`, and the pricing rules' codes prefixed (`PACKAGES_UNKNOWN_ADDON`, `PACKAGES_UNKNOWN_ZONE`, `PACKAGES_NO_DAYS`, `PACKAGES_BAD_QTY`, `PACKAGES_BAD_HOURS`).

## Dependencies

`@studio/booking-core`, `@studio/shared`, `events`, `lib/clock`, `lib/http`. D1 tables `tiers`, `teams`, `packages`, `addons`, `package_addons`, `date_blocks`, `settings` (pricing columns), and read-only `bookings`/`booking_days` for capacity.

## Config

None; the rules (lead days, horizon, advance, travel zones) are rows in `settings`.

## Copy it into another project

Copy with `packages/booking-core`; apply the migrations for the tables above.
