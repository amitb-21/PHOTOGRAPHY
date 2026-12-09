# bookings (API module)

Creating bookings and quote requests for customers, and releasing holds that ran out.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `bookingsAdminRoutes` | `GET /payments/:id/screenshot`; mount behind `requireAdmin` |
| `bookingsLiveRoutes` | `POST /bookings`, `POST /quote-requests`, `GET /bookings/:code`, `POST /bookings/:code/payments`, `PUT /bookings/:code/payments/:id/screenshot` (public, live, `no-store`) |
| `bookingsFromEnv(env, events, parts?)`, `createBookingsService(deps)` | The service: `create`, `requestQuote`, `view`, `submitPayment`, `addScreenshot`, `expireHolds` |
| `MAX_UNPAID` | Unpaid bookings allowed per phone number and per visitor address (2) |

## How a booking is made

1. Rate limit per address (5 per 10 minutes; quote requests 3), then the Turnstile human check.
2. The price is recomputed live through `packages.quote`; `priceVersion` + `expectedTotal` must match (`409 BOOKINGS_PRICE_CHANGED`, with the live price in the answer). Travel that is "quoted by the studio" cannot be booked online (`BOOKINGS_QUOTE_NEEDED`).
3. At most 2 unpaid bookings (status `pending_payment`, hold not over) per normalised phone number and per HMAC of the address.
4. One D1 batch writes customer, booking, days, add-ons. Before each day a guard row is inserted that breaks a `CHECK` when the date is full, so the whole batch rolls back (`409 BOOKINGS_SLOT_TAKEN`, with the full `dates`). Capacity is the active teams or the owner's lower limit; confirmed days and holds that have not expired count.
5. Prices, advance, hold end and refund tiers are frozen on the booking. The code is the settings prefix plus 8 unambiguous characters; a clash retries.

## The customer's page and "I paid"

The booking code is the key: lookups are rate limited and show the phone as `••••1234`. The amount a customer pays is always `nextAmountDue` (advance first, then balance), computed on the server; the request has no amount field. A UTR is checked by the method's own rule and cannot be reused. A first payment moves the booking to `payment_submitted` (state machine `submit_payment`) in the same batch that inserts the payment; nothing is ever marked verified here (CLAUDE.md rule 6). A submitted booking keeps its dates counted whatever its hold time says. Screenshots are optional, ≤ 5 MB, accepted only when the first bytes are JPEG, PNG or WebP, only for a still-pending payment of that booking, one per payment (claimed with a conditional UPDATE, so two at once cannot both win), with their own limit (5 per 10 minutes). They go to the private `PROOFS` bucket, never the public media bucket, and are read only by `GET /api/admin/payments/:id/screenshot` (session, `attachment`, `nosniff`).

Hourly cron: `expireHolds` turns unpaid bookings whose hold ended into `expired` and releases their days, in one batch.

## Error codes

`BOOKINGS_PRICE_CHANGED`, `BOOKINGS_SLOT_TAKEN` (with `dates[]`), `BOOKINGS_METHOD_UNAVAILABLE`, `BOOKINGS_TOO_MANY_UNPAID`, `BOOKINGS_RATE_LIMITED` (`Retry-After`), `BOOKINGS_HUMAN_CHECK_FAILED`, `BOOKINGS_QUOTE_NEEDED`, `BOOKINGS_NOT_FOUND`, `BOOKINGS_NOT_PAYABLE`, `BOOKINGS_HOLD_EXPIRED`, `BOOKINGS_PAYMENT_PENDING`, `BOOKINGS_UTR_USED`, `BOOKINGS_BAD_REFERENCE`, `BOOKINGS_PAY_AT_STUDIO`, `BOOKINGS_SCREENSHOT_EXISTS`, `BOOKINGS_SCREENSHOT_TYPE`, `BOOKINGS_SCREENSHOT_TOO_LARGE`, `BOOKINGS_LENGTH_REQUIRED`.

## Dependencies

`@studio/booking-core`, `@studio/shared`, `@studio/payments` (through the payments module), `events`, `packages` (prices), `payments` (terms), `lib/*` (Turnstile, rate limits, IP hash). D1 tables `customers`, `bookings`, `booking_days`, `booking_addons`, `capacity_guard`, `quote_requests`, `payments`, `refunds` (read), private R2 bucket `PROOFS`.

## Config

`IP_HASH_SECRET`, `TURNSTILE_SECRET` (or `TURNSTILE_STUB=1` locally and in tests).

## Copy it into another project

Copy with `packages/booking-core`, `lib/turnstile.ts`, `lib/ratelimit.ts` and `lib/iphash.ts`.
