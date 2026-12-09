# payments (API module)

The studio's payment and booking settings: which methods are on (UPI, bank transfer, cash), UPI and bank details,
how long a date is held per method, the refund tiers, the prefixes of booking codes and receipt numbers, GST.
Payments themselves (submission, verification, receipts, refunds) are added to this module in Phase 3.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `paymentsRoutes` | `GET/PUT /payment-settings`; mount behind `requireAdmin` |
| `paymentsLiveRoutes` | `GET /payment-options` (no-store): the methods that work, hold hours, refund tiers; no account numbers |
| `paymentsFromEnv(env)` | The service wired to the Worker's D1 |
| `createPaymentsService({ repo, now })` | `settings()`, `save()`, `publicOptions()` |

## Error codes

`PAYMENTS_NOT_FOUND` (404). Validation errors are `COMMON_INVALID_REQUEST` (400) from the shared Zod schema
`paymentSettingsInput` (for example "Add your UPI ID, or turn UPI off").

## Dependencies

`@studio/booking-core` (refund tiers, numbering, document type), `@studio/shared` (the schema), `lib/http`.

## Config

None. Defaults are in migration 0007 (all three methods on, 25 percent advance lives in the packages module,
refund tiers 100/50/0, holds 24/48/48/48 hours). The seed script writes placeholder UPI and bank details.

## Copy it into another project

Copy the folder and `packages/shared/src/payments.ts`; add the `settings` columns from migration 0007.
