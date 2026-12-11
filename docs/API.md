# API — Hono on Workers (`/api/*`)

All bodies JSON, validated with Zod schemas from `packages/shared`. Errors: `{ "error": { "code": string, "message": string } }` with proper HTTP status. Money in paise.

Customers never log in. Admin must log in for every change.

Auth: **public** (no auth) · **turnstile** (public + Turnstile token + rate limit) · **admin** (session cookie) · **pin** (gallery PIN session).

## Errors

Every error is `{ error: { code, message } }` plus optional extra fields (e.g. `dates`). Codes are UPPER_SNAKE and start with the module that raises them (`AUTH_`, `PORTFOLIO_`, `PACKAGES_`, `MEDIA_`, `STUDIO_`, `ORDERING_`, `REBUILD_`, shared ones `COMMON_`). The full list with the raising file is in PROJECT_MAP.md → Error codes.

## Caching rules

- **Admin endpoints:** always `Cache-Control: no-store` (including 401/403 answers).
- **Live endpoints** (`/api/prices`, `/api/availability`, `/api/estimate` now; `/api/bookings/*` in Phase 3): always `Cache-Control: no-store`.
- **`GET /api/public/*`** (content): `Cache-Control: public, max-age=60` for browsers. **The Astro build must never get a cached response:** the build-time fetcher sends the request header `Cache-Control: no-cache`, and the API then answers `no-store`. Any new build-time fetch must do the same.

## Public

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | public | Liveness |
| GET | `/api/payment-options` | public (live, `no-store`) | `{ methods, holdHours, refundPolicy }`: only methods that are on **and** have their details; never an account number or UPI ID. The booking page reads this |
| POST | `/api/bookings` | public (live; Turnstile, 5 per 10 min per address) | Body: `packageId, days[{date}], hours, addons[{id,qty}], travelZone?, customer{name,phone,email}, method, priceVersion, expectedTotal, turnstileToken`. `201 { code, status, method, total, advanceDue, holdExpiresAt, dates }`. Errors: `409 BOOKINGS_PRICE_CHANGED` (answer carries the live `priceVersion`, `total`, `advanceDue`), `409 BOOKINGS_SLOT_TAKEN` (`dates[]` that are full; nothing written), `409 BOOKINGS_TOO_MANY_UNPAID` (2 per phone / per address), `400 BOOKINGS_METHOD_UNAVAILABLE`, `400 BOOKINGS_QUOTE_NEEDED` (travel quoted by the studio), `403 BOOKINGS_HUMAN_CHECK_FAILED`, `429 BOOKINGS_RATE_LIMITED` (`Retry-After`) |
| GET | `/api/bookings/:code` | public (the code is the key; 30 per minute per address) | The customer's booking: status, dates, price lines, `total`, `advanceDue`, `paid`, `paymentStatus`, `next {kind, amount}` (fixed by the server), hold end, phone masked to the last 4 digits, refund policy, `payments[]` (no screenshots), and `instructions` (UPI link / bank details / cash place) only while a payment is due. Unknown code: `404 BOOKINGS_NOT_FOUND` |
| POST | `/api/bookings/:code/payments` | public (5 a minute and 10 per 10 min per address) | Body `{ utr, method? }`; never an amount. Checks the reference by the method's rule, refuses a reused UTR (`409 BOOKINGS_UTR_USED`), a second waiting payment (`BOOKINGS_PAYMENT_PENDING`), cash (`BOOKINGS_PAY_AT_STUDIO`), an over hold (`BOOKINGS_HOLD_EXPIRED`). First payment moves the booking to `payment_submitted`; balance on a confirmed booking leaves the status. Nothing is verified here. `201 { paymentId, amount, kind }` |
| PUT | `/api/bookings/:code/payments/:paymentId/screenshot` | public (same limit) | Raw image as the body, `Content-Length` required (`411`), ≤ 5 MB (`413`). The type is decided by the first bytes (JPEG, PNG, WebP), never the header: anything else is `415`. Stored in the **private** `PROOFS` bucket as `payment-proofs/<paymentId>.<ext>` with the server-set type. Only for a payment of that booking that is still `submitted`; one picture per payment (a second is `409 BOOKINGS_SCREENSHOT_EXISTS`, never overwritten); its own limit of 5 per 10 min per address |
| GET | `/api/admin/payments/:paymentId/screenshot` | admin | The stored picture: `Content-Disposition: attachment`, `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `no-store`. The only way to read it |
| POST | `/api/quote-requests` | public (live; Turnstile, 3 per 10 min per address) | Body: `name, phone, email, eventType, dates[], location, notes, turnstileToken` → `201 { ok: true }`. Holds nothing, takes no payment; the owner is told |
| GET | `/api/public/site` | public | Settings safe for public (studio details, about page; no payment details) — used at build time |
| GET | `/api/public/categories` · `/stories` · `/stories/:slug` · `/packages` · `/testimonials` · `/videos` | public | Build-time content |
| GET | `/api/availability?package=<id>&from=YYYY-MM-DD&to=YYYY-MM-DD` | public | `{ dates: [{ date, free }], window: { first, last } }` for the package's tier. At most 120 days (`400 PACKAGES_RANGE_TOO_LONG`); a date outside the booking window is always `free: 0`; unknown or hidden package `404`. A hold past `hold_expires_at` never counts |
| POST | `/api/estimate` | public | Body: `{ packageId, days: [{date,label}], hours, addons: [{id, qty}], travelZone? }` → `{ lines[], total, advanceDue, priceVersion, days, hours, extraHours, travelQuoted }`. Recomputed on the server. `400` codes: `PACKAGES_DATE_OUT_OF_WINDOW`, `no_days`, `unknown_addon`, `bad_qty`, `unknown_zone`, `bad_hours`. A zone the studio quotes by hand gives `travelQuoted: true`, adds nothing and the page must show "+ travel", never a final total |
| GET | `/api/prices` | public | Live prices (`packages[]`: base, extra-day and extra-hour price, included hours; `addons[]`: unit price), `travelZones`, `advance`, `priceVersion`; the packages page calls this after load to replace build-time prices |
| POST | `/api/enquiries` | turnstile | Contact form `{ name, phone, email?, eventType, date?, venue?, budget?, message?, turnstileToken }` → `201`. 3 a minute per address (`429 ENQUIRIES_RATE_LIMITED`); the owner is emailed |

### Public content shapes (Phase 1)

All `GET /api/public/*` responses send `Cache-Control: public, max-age=60`. Only published stories in visible categories, and visible testimonials, are returned; internal fields (rebuild flags, ids of hidden rows) never are.

- `/site` → `{ studioName, tagline, address, phone, email, whatsapp, instagram, aboutTitle, aboutBody, mapsUrl, aboutPhoto, mediaBase }`
- `/categories` → `{ categories: [{ id, name, slug, storyCount, cover }] }` (sorted by `sort_order`). `cover` is the owner's chosen photo (full photo object) or `null`; it counts only while it is a ready photo of a published story in the same category
- `/stories?category=<slug>&featured=1` → `{ stories: [{ id, title, slug, venue, eventDate, description, featured, category: { slug, name }, photoCount, cover }] }`
- `/stories/:slug` → the story fields plus `photos[]` (in order) and `videos[]`; `404 PORTFOLIO_NOT_FOUND` for drafts, hidden categories and unknown slugs
- `/testimonials` → `{ testimonials: [{ id, name, text, eventType }] }`; `/videos` → `{ videos: [{ id, provider, url, title, storySlug }] }` (studio films, plus films of published stories)
- A photo is `{ id, width, height, alt, focalX, focalY, chapter, src, srcset }`; `src` is the 1280 px file and `srcset` lists the four files (640, 960, 1280, 2048) with their real pixel widths (sizes limit the long edge, so a portrait photo's widths are smaller), all under `PUBLIC_MEDIA_URL` (`/media` locally, `img.<domain>` in production). `cover` is the chosen cover photo if it belongs to the story, else the first photo, else `null`.
- `/packages` → `{ packages: [{ id, name, category: { slug, name }, basePrice, extraDayPrice, extraHourPrice, includedHours, inclusions[], addonIds[] }], addons: [{ id, name, description, pricingType, unitPrice }], travelZones: [{ name, price | null }], advance: { mode, value }, minLeadDays, maxHorizonMonths, priceVersion }`. Visible packages in visible categories only; an add-on linked to no package is offered with every package (`addonIds` already resolves that); the tier is never exposed.

## Bookings (customer)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/bookings` | turnstile | Create booking + atomic holds. Body: estimate body + `{ customer: {name, phone, email}, method, priceVersion, expectedTotal }`. Returns `{ code, status, holdExpiresAt, total, advanceDue, paymentInstructions }`. 409 `slot_taken` if capacity gone; 409 `price_changed` `{ oldTotal, newTotal, priceVersion }` if recomputed total ≠ `expectedTotal` (customer must confirm and resubmit) |
| GET | `/api/bookings/:code` | public (code is secret; page is `/booking/?c=<code>`) | Status, days, totals, payments (no internal notes), receipts list |
| PUT | `/api/bookings/:code/screenshot` | turnstile | Upload payment screenshot (streamed to R2, ≤ 5 MB, images only) → `{ key }` |
| POST | `/api/bookings/:code/payments` | turnstile | `{ method, utr, screenshotKey? }`. **Amount is fixed by the server** to the amount due (advance if unconfirmed, else balance); customers can't enter amounts. → payment `submitted`; booking moves to `payment_submitted` only if it was `pending_payment` |
| GET | `/api/bookings/:code/receipts/:receiptId` | public (code) | Receipt data for browser PDF |
| POST | `/api/bookings/:code/cancel-request` | turnstile | `{ reason }`. From `pending_payment` → `cancelled` immediately. From `payment_submitted`/`confirmed` → `cancellation_requested`; returns suggested refund per policy |
| POST | `/api/bookings/:code/reschedule-request` | turnstile | `{ days: [{date,label}] }` |
| GET | `/api/bookings/:code/refunds/:refundId` | public (code) | Refund-note data for browser PDF |

## Rate limits (per IP; see ARCHITECTURE.md → Abuse protection)

Production counts with the Workers Rate Limiting bindings `LIMIT_3`, `LIMIT_5`, `LIMIT_30` (`wrangler.toml`, `[env.production]`); local development and tests count in memory with the same numbers. The code is `lib/ratelimit.ts` → `LIMITS`.

Some writes also have a longer window counted in D1 (table `rate_windows`, one row per key; addresses only as their HMAC): `POST /api/bookings` 5 per 10 min, `POST /api/quote-requests` 3 per 10 min, `POST /api/enquiries` 3 per minute, payment submissions 10 and screenshots 5 per 10 min, and the wrong-phone lock on cancel and reschedule (5 wrong tries per booking per action in an hour lock it for an hour). A gallery PIN locks one address out of that gallery after 10 wrong tries in 15 min (as the admin sign-in), and the whole gallery after 50 wrong tries in an hour.

| Endpoint group | Limit per minute (start values, tune later) |
|---|---|
| `GET /api/availability`, `/api/estimate`, `/api/prices` | no limit in code (a Cloudflare rule, DECISIONS) |
| `POST /api/bookings` | 5 / min |
| `POST .../payments`, `PUT .../screenshot` (counted separately) | 5 / min |
| `GET /api/bookings/:code` and its documents | 30 / min |
| `POST /api/quote-requests`, `POST /api/admin/rebuild` (per admin) | 3 / min |
| `POST .../cancel`, `.../reschedule-request`, `/api/enquiries` (cancel and reschedule share one count) | 3 / min |
| `POST /api/admin/auth/login`, password-reset and change-password endpoints | 5 / min + lockout after 10 failures in 15 min |
| `POST /api/galleries/:id/unlock` | 5 / min + the lockouts above |

Over limit → `429 <MODULE>_RATE_LIMITED` (today `AUTH_RATE_LIMITED`) with `Retry-After`.

## Admin (`/api/admin/*`, session cookie, Origin check on writes)

| Area | Endpoints |
|---|---|
| Auth | `POST /api/admin/auth/login` `{ email, password }`, `POST /api/admin/auth/logout`, `GET /api/admin/auth/me`, `POST /api/admin/auth/change-password` `{ currentPassword, newPassword }` (keeps this session, ends the others). Passwords: minimum 16 characters (passphrases fine). Wrong login: `401 invalid_credentials`; limiter: `429 AUTH_RATE_LIMITED`; lockout: `429 locked` (both send `Retry-After`) |
| Dashboard | `GET /api/admin/summary?month=YYYY-MM` (default: this month in India) → `{ month, events: {bookings, days}, bookingValue, balanceDue, received, waiting: {count, amount}, refundsOwed: {count, amount}, requests: {cancellations, reschedules, quotes}, teams: [{teamId, name, tierName, days, value, balance}] (teamId null = unassigned), upcoming: [{bookingId, code, customerName, packageName, date, teamName}] }`. `GET /api/admin/waiting` → just `{ waiting, refundsOwed, requests }` (the tab badge). `GET /api/admin/revenue?year=2026` (financial year, April to March; default: the current one) → `{ year, months: [{month, received, refunded}] }`. `GET /api/admin/calendar?from&to` (at most 62 days) → `{ from, to, days: [{date, bookingId, code, customerName, packageName, tierName, teamId, teamName, state: held|confirmed}], blocks: [{date, tierName, maxBookings (null = closed), reason}] }`. `PATCH /api/admin/booking-days/:id {teamId|null}` (confirmed days only; `409 BOOKINGS_TEAM_BUSY`). `GET /api/admin/bookings/:id` returns each day with `id, teamId, teamName, teams: [{id, name, busy}]` |
| Bookings | `GET /api/admin/bookings?status&payment&from&to&q&limit&offset` (`payment` = unpaid, partly_paid, advance_paid, fully_paid; `from`/`to` match any event day; each item carries `paymentStatus`), `GET /api/admin/bookings/:id`, `PATCH /api/admin/bookings/:id` (final_total override → `advance_due` recomputed from the booking's advance snapshot, owner may edit it; notes), `PATCH /api/admin/booking-days/:id` (team assign), `POST /api/admin/bookings/:id/payment-link` (returns URL + WhatsApp text) |
| Payments | `GET /api/admin/payments?status&from&to&limit&offset` (limit at most 200; `from`/`to` are the day the money arrived, or was sent if unchecked) → `{ items: [{id, on, method, kind, amount, utr, status, receiptNumber, bookingId, code, customerName}], total, amount }`. `POST /api/admin/payments/:id/verify`, `POST /api/admin/payments/:id/reject` `{reason}`, `POST /api/admin/bookings/:id/cash` `{amount, date, note}`. The CSV is built in the browser from these pages (10 ms CPU limit): there is no export endpoint |
| Receipts | `GET /api/admin/receipts/:id` |
| Cancellations | `GET /api/admin/cancellations`, `POST /api/admin/bookings/:id/cancel` `{ refundAmount, reason }` (approve request or direct cancel; releases days), `POST /api/admin/bookings/:id/cancel-decline` |
| Refunds | `GET /api/admin/refunds?status`, `POST /api/admin/refunds/:id/mark-refunded` `{ method, utr }` |
| Reschedule | `GET /api/admin/reschedule-requests`, `POST /api/admin/reschedule-requests/:id/decline`, `POST /api/admin/bookings/:id/reschedule` `{ days: [{date}], reason?, requestId? }`: one atomic batch, as many days as the booking has, price and payments unchanged, the customer is emailed. `409 BOOKINGS_SLOT_TAKEN` for a full or closed date (nothing changes); `409 BOOKINGS_WRONG_STATE` once cancelled, completed or its hold ran out |
| Balance | `POST /api/admin/bookings/:id/balance-reminder` → `{ balance }`: emails the customer the amount and the booking link. `409` unless the booking is confirmed or completed, owes money and has no payment waiting. The WhatsApp share is a `wa.me` link built in the browser |
| Completion | `POST /api/admin/bookings/:id/complete` (confirmed bookings only, else `409`; before the last event day, India time, `409 BOOKINGS_TOO_EARLY`). The daily cron does the same for every confirmed booking the day after its last event day (India time) |
| Portfolio | CRUD `categories`, `stories`, `videos`, `testimonials` (`GET/POST /<table>`, `PUT/DELETE /<table>/:id`; stories also `GET /stories/:id` with photos and `PATCH /stories/:id` `{ published?, featured? }`); `POST /api/admin/reorder` `{ table, ids[] }` (tables whitelisted; unknown ids → 404). New slugs are generated from the name/title and made unique; an explicit clashing slug is `409 PORTFOLIO_SLUG_TAKEN`. A category with stories cannot be deleted (`409 PORTFOLIO_CATEGORY_NOT_EMPTY`: hide it instead). Deleting a story or photo also deletes its R2 objects. A story's cover must be one of its own ready photos. `PUT /categories/:id` also takes `coverPhotoId` (omitted = unchanged, `null` = remove; must be a ready photo of one of the category's stories, else `400`); `GET /categories/:id/photos` lists every ready photo of the category's stories (`id, storyId, storyTitle, width, height, alt, focalX, focalY, chapter`); deleting a photo clears any category cover that used it. `GET /api/admin/stories` items also carry `photoCount` and `thumbId` (the cover, else the first photo) |
| Photos | Three steps, server-issued slots: **1.** `POST /api/admin/photos/pending` `{ storyId? }` → `{ base, sizes }` (creates a `photos` row with status `pending`; `base` is a 21-char nanoid and the photo id). **2.** `PUT /api/admin/uploads/:photoBase/:size` per size. **3.** `POST /api/admin/photos/:base/complete` `{ width, height, alt }` → status `ready`, appended to the story's order (409 `uploads_incomplete` unless every size exists in R2). `GET /api/admin/photos?storyId`, `PUT /api/admin/photos/:id` `{ storyId?, alt, focalX?, focalY?, chapter? }` (move/rename, focal point 0–1, ceremony; a field left out is unchanged, `chapter: null` clears it), `DELETE /api/admin/photos/:id`. Pending and unregistered photos are never shown publicly or in admin lists |
| Uploads | `PUT /api/admin/uploads/:photoBase/:size` (`size` = 640, 960, 1280 or 2048). Only works while the photo is `pending` (**overwriting is allowed while pending: that is a retry**); once `ready` → `409 PORTFOLIO_ALREADY_REGISTERED`; unknown slot → 404. The first 12 bytes are checked while streaming (`RIFF....WEBP`, otherwise `415`, nothing stored); the client's `Content-Type` header is ignored and the stored type is always `image/webp`. Requires a `Content-Length` (411) of at most 15 MB (413). Media is served with `X-Content-Type-Options: nosniff`. The server builds the key `photos/<photoBase>-<size>.webp` and streams the body to R2. Hourly cron deletes `pending` rows older than 24 h together with their R2 objects |
| Auth recovery | `POST /api/admin/auth/password-reset/request` `{ email }` (always `200`, never says whether the email exists), `POST /api/admin/auth/password-reset/confirm` `{ token, newPassword }` (single use, 30 min, ends all sessions) |
| Site build | `GET /api/admin/rebuild` → `{ pending, lastRebuildAt }`; `POST /api/admin/rebuild` starts a build now (ignores the 2-minute gap; 3 per minute; `502 hook_failed` if the hook is down, the edit stays queued for the cron). Saving published content already triggers builds by itself (ARCHITECTURE.md → Rebuild trigger) |
| Packages and availability | `tiers` (`GET/POST`, `PUT/DELETE /:id`; delete only when it has no teams and no packages: `409 PACKAGES_TIER_IN_USE`). `teams` (`GET/POST`, `PUT /:id` `{ tierId, name, active, confirm? }`; **no delete**, teams are turned off). Turning a team off or moving it to another tier checks the future dates: if some would have more held/confirmed days than teams left, `409 PACKAGES_CAPACITY_BELOW_BOOKED` with `dates[]`; send the same body with `confirm: true` to go ahead. `packages` (`GET/POST`, `PUT/DELETE /:id`; money in paise; `409 PACKAGES_PACKAGE_IN_USE` when bookings use it). `addons` (`GET/POST`, `PUT/DELETE /:id`, with `packageIds[]`; empty = every package). `date-blocks` (`GET` upcoming, `POST` `{ tierId, date, reason, maxBookings, confirm? }` where `maxBookings: null` closes the tier that day and a number allows at most that many (never above the active teams); one row per tier and date, a second `POST` replaces it; same `PACKAGES_CAPACITY_BELOW_BOOKED` warning; `DELETE /:id` opens the date again). `GET/PUT /pricing-settings` `{ minLeadDays, maxHorizonMonths, travelZones: [{ name, price | null }], advanceMode, advanceValue }` (`GET` also returns `priceVersion` and `bookingsInProgress`). Every change to a package, add-on, travel zone or the advance adds 1 to `price_version` and queues a site rebuild; tiers, teams, date blocks and the booking window do not |
| Enquiries | `GET /api/admin/enquiries?status=new\|contacted\|converted` (newest first, at most 200), `PATCH /api/admin/enquiries/:id` `{ status }` |
| Settings | `GET/PUT /api/admin/settings` (studio details) |
| Bookings (3.5) | `GET /api/admin/payments/queue` (waiting payments, oldest first, `waitedMinutes`, `stale` over 24 h) · `POST /api/admin/payments/:id/verify` (marks received, issues the receipt in one batch, confirms the booking and its days; `409 BOOKINGS_PAYMENT_NOT_PENDING` if already checked) · `POST /api/admin/payments/:id/reject` `{ reason }` (back to `pending_payment`, or `expired` with the days released if the hold ran out) · `GET /api/admin/bookings?status=&q=&limit=&offset=` · `GET /api/admin/bookings/:id` (full phone and email, days, lines, payments with receipt numbers, change log, allowed events) · `POST /api/admin/bookings/:id/cash` `{ amount, paidOn, note }` (verified at once, with receipt) · `POST /api/admin/bookings/:id/adjustments` `{ adjustment: discount_percent \| discount_fixed \| extra \| set_total, reason }` · `PUT /api/admin/bookings/:id/advance` `{ mode, value, reason }` · `GET /api/admin/quote-requests?status=` · `POST /api/admin/quote-requests/:id/decline` · `POST /api/admin/bookings` (owner-made: `customTotal?`, `advance?`, `quoteRequestId?`; same guard, skips Turnstile and the unpaid limit, held for the admin hold hours) |
| Cancellations, refunds, reschedule (3.6) | Customer: `POST /api/bookings/:code/cancel` `{ reason, phone }` (the phone used at booking is compared in normal form: wrong → `403 BOOKINGS_VERIFICATION_FAILED` with a generic message; 5 wrong tries per booking per action in an hour lock that action for an hour, `429`; refused with `409 BOOKINGS_PAYMENT_WAITING` while a payment is being checked) (unpaid: cancelled at once, days released; otherwise `cancellation_requested`, days stay held) · `POST /api/bookings/:code/reschedule-requests` `{ days: [{date,label}], note, phone }` (same phone check and lock) (paid bookings only, dates inside the booking window, one open request; stored and the owner told, nothing moves). The booking view adds `canCancel`, `refundPreview` (from the booking's frozen tiers), `refunds`, `cancellation`, `cancelBlocked` (words for the customer when a payment is being checked), `canReschedule`, `reschedule`, `quoteTotal`, `adjustment`. Owner: `GET /api/admin/cancellation-requests` (with the suggested refund) · `POST /api/admin/bookings/:id/cancel` `{ refundAmount?, reason }` (approves a request or cancels directly; status, released days and a pending refund record in one batch; `409 BOOKINGS_PAYMENT_WAITING` while a payment waits to be checked; `400 BOOKINGS_REFUND_TOO_HIGH` above paid minus refunds already promised) · `POST /api/admin/bookings/:id/cancel/decline` (back to the status before the request) · `GET /api/admin/refunds?status=` · `POST /api/admin/refunds/:id/paid` `{ method, utr, paidOn, note }` (gives the next refund-note number, own series) · `GET /api/admin/reschedule-requests?status=` · `POST /api/admin/reschedule-requests/:id/decline`. Moving a booking to new dates is Phase 4. |
| Documents (3.8) | `GET /api/bookings/:code/documents` and `GET /api/admin/bookings/:id/documents` → `{ receipts: [stored snapshot + paymentId], refundNotes: [{ number, amount, method, utr, paidOn, code, customerName, packageName, studio }] }`. The PDFs are drawn in the browser |
| Payment settings | `GET/PUT /api/admin/payment-settings`: `{ enabledMethods, upiId, upiName, bankAccountName, bankAccountNo, ifsc, bankName, holdHours: {upi,bank,cash,admin}, refundPolicy: [{minDays,pct}], bookingPrefix, receiptPrefix, refundPrefix, gstin, gstRateBp, gstInclusive }`. UPI details are required while UPI is on, bank details while bank transfer is on; tiers must include a 0-day tier and never refund more for a later cancellation. GET also returns `documentType` (`receipt`/`tax_invoice`), `nextReceiptNumber`, `nextRefundNumber`. The advance and booking window stay in `/pricing-settings` |
| Galleries (P6) | CRUD `galleries`, `POST /api/admin/galleries/:id/photos`, `GET /api/admin/galleries/:id/selection.csv` |

## Galleries (admin)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/admin/galleries?bookingId=` | `{ items }` without PINs |
| POST | `/api/admin/galleries` | `{ bookingId, pin (6 digits), selectionLimit (number or null), extraPrice (paise), downloads }` → 201. `409 GALLERIES_BOOKING_NOT_READY` unless the booking is confirmed or completed; `409 GALLERIES_EXISTS` |
| GET | `/api/admin/galleries/:id` | Settings, counts, link and the PIN |
| PUT | `/api/admin/galleries/:id` | The same settings. A new PIN ends customer sessions |
| POST | `/api/admin/galleries/:id/slots` | `{ paths }` (up to 100, folder and file name) → `{ items: [{ path, id, uploaded }] }`. Same path in any capitals = same photo; `409 GALLERIES_FULL` past 5,000 |
| PUT | `/api/admin/galleries/:id/photos/:photoId/preview` | Raw WebP, at most 4 MB |
| GET | `/api/admin/galleries?locked=1` | Only galleries a wrong-PIN lock is on (`lockedUntil`, epoch ms) |
| DELETE | `/api/admin/galleries/:id` | Deletes the online photos; names and picks stay |
| POST | `/api/admin/galleries/:id/deliver` | `{ url }` (https) → saved, customer emailed → `{ sentTo }` (null if not emailed) |
| GET | `/api/admin/galleries/alerts` | Cancelled bookings’ galleries, and ones delivered over 30 days ago |
| GET | `/api/admin/galleries/storage` | `{ used, total }` in bytes. Over 90%: upload slots answer `409 COMMON_STORAGE_FULL` |
| GET | `/api/admin/galleries/:id/selection` | The picked photos with print size and copies |
| PUT | `/api/admin/galleries/:id/prints` | `{ ids, printSize, quantity }` for picked photos; an empty size takes it off |
| POST | `/api/admin/galleries/:id/reopen` | A sent selection can be changed again (`409 GALLERIES_NOT_SENT` otherwise) |
| POST | `/api/admin/galleries/:id/unlock` | Lifts the lock and forgets the wrong tries. A new PIN does the same |
| POST | `/api/admin/galleries/:id/share` | Emails the link and PIN → `{ sentTo }`. `409 GALLERIES_EMPTY / _NO_EMAIL / _NO_PIN`, `502 GALLERIES_EMAIL_FAILED` |
| PUT | `/api/admin/galleries/:id/photos/:photoId/thumb?width=&height=` | Raw WebP, at most 512 KB; makes the photo ready. `409 GALLERIES_PREVIEW_MISSING` |

## Galleries (P6, customer)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/galleries/:id/unlock` | public, origin check | `{ pin }` → a 30-day cookie for this gallery only, ended by a PIN change. `401 GALLERIES_WRONG_PIN`, `429 GALLERIES_LOCKED / _RATE_LIMITED` |
| GET | `/api/galleries/:id` | cookie | `{ customerName, status, selectionLimit, extraPrice, downloads, submittedAt, mediaBase, photos: [{ id, key, name, w, h, on }] }`; files are `<mediaBase>/<key>-2048.webp` and `-400.webp`. `401 GALLERIES_PIN_NEEDED`; a deleted gallery is `404` |
| PUT | `/api/galleries/:id/selections` | cookie, origin check, 30 a minute | `{ add: [ids], remove: [ids] }` (up to 500 each) → `{ selected }`. `409 GALLERIES_SUBMITTED` |
| POST | `/api/galleries/:id/submit` | cookie, origin check | `{ ids, cost }`: the picks and the extra cost the customer confirmed. Locks the gallery and adds the cost to the booking in one transaction. `409 GALLERIES_CHANGED` / `GALLERIES_SUBMITTED` |
| POST | `/api/galleries/:id/submit` | pin | Lock selection, notify owner |

## Webhooks (P7)

| POST | `/api/webhooks/razorpay` | signature | Verify signature, idempotent on payment id, create `verified` payment + receipt |

## Cron

- Every 5 min: fire pending site rebuild.
- Hourly: release expired holds.
- Daily (IST early morning): mark completed bookings; (P6) delete expired galleries from R2 + D1.
- Free plan allows 5 cron triggers per account; this uses 3.
