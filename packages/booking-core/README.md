# @studio/booking-core

The booking rules as pure functions: money, dates, the booking window, capacity per date, the price estimate
and price-version checks. No I/O, no framework, no clock reads (callers pass "now"), no studio names or copy.
This is the "functional core": the API and the browser both call it, so they cannot disagree.

## Public API (`src/index.ts`)

| Area | Functions and types |
|---|---|
| Money (integer paise) | `assertPaise`, `rupeesToPaise`, `formatINR`, `percentOf` |
| Dates (`YYYY-MM-DD` in IST, timestamps in UTC) | `todayIST`, `isDay`, `formatDay`, `nowISO`, `daysBetween` |
| Booking window | `bookingWindow`, `inWindow`, `addDays`, `addMonths`, `dayRange`, `BookingWindow` |
| Capacity | `dayCapacity`, `freeSlots`, `availability`, `shortfallDates`, `TierDay`, `TierLoad` |
| Price | `estimate`, `advanceFor`, `EstimateError`, `PricePackage`, `PriceAddon`, `TravelZone`, `Estimate` |
| Price version | `checkQuote`, `nextPriceVersion`, `Quote`, `LivePrice` |
| Booking status machine | `transition`, `allowedEvents`, `isFinal`, `holdsDays`, `BOOKING_STATUSES`, `BOOKING_EVENTS` |
| Refunds | `validateRefundTiers`, `suggestRefund`, `parseRefundTiers`, `RefundTier` |
| Advance | `advanceAmount`, `validateCustomAdvance` (never below what is paid, never above the total) |
| Receipt numbers | `financialYear`, `formatReceiptNumber`, `allocateNumber`, `isValidPrefix`, `Counter` |
| GST | `documentType`, `isGstin`, `splitTax` (basis points) |
| Payment status | `derivePaymentStatus`, `nextAmountDue`, `netPaid` |
| Billing adjustments | `applyAdjustment`, `Adjustment` (reason required, never below what is paid) |
| Booking codes | `generateBookingCode`, `normalizeBookingCode`, `looksLikeBookingCode`, `maskPhone` |

## Dependencies

None at runtime. Vitest for tests, which live next to each file (`src/*.test.ts`).

## Config

Nothing to configure. Two choices are constants you may change for another country: the time zone in
`dates.ts` (`Asia/Kolkata`) and the currency in `money.ts` (`formatINR`, paise).

## Copy it into another project

1. Copy the folder to `packages/booking-core` and add it to the workspace.
2. Depend on it: `"@studio/booking-core": "workspace:*"`.
3. Import from the package name only (`import { estimate } from '@studio/booking-core'`), never from a file inside it.
4. Run `pnpm --filter @studio/booking-core test`.
