# notifications (API module)

Email for what happens to bookings: to the customer (held, with how to pay; new dates declined; payment not found, confirmed with receipt number, balance received, price or advance changed, cancelled, cancel declined, refund sent) and to the owner (new booking, quote request, payment to check, cancellation request, new-dates request), plus a daily reminder for payments waiting more than 24 hours.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `notificationsFromEnv(env, { mailer?, clock? })` | Service wired to the Worker; `listen(events, defer?)` subscribes to the domain events, `dailyReminder()` is called by cron |
| `createNotifications(deps)` | The service with its dependencies passed in (tests) |

`app.ts` calls `listen` for every request; the Worker sends after the response through `ctx.waitUntil`.

## Rules

- A failing mail is logged (which mail and why, never the address or text) and never fails the request. In production the console stub is refused (`lib/email.ts`).
- Mails never contain a phone number. The customer's way back in is the booking link (`SITE_URL`/booking/?c=CODE).
- A price change sends one mail that also states the new advance; `booking.advance_changed` alone sends its own.
- The first payment is announced by `booking.confirmed` (with the receipt number); `payment.verified` mails only for later (balance) payments.
- The daily reminder (cron `0 3 * * *`, 08:30 India time) lists payments waiting more than `STALE_AFTER_HOURS`. It never expires anything and sends nothing when none are waiting.

## Dependencies

`api-core`, `api-events`, `api-bookings` (the stale-hours constant only), `apps/api/src/env.ts`, `pkg-booking-core`. Reads bookings, customers, payments, receipts, refunds, requests and settings; writes nothing.
