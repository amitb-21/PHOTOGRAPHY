# @studio/payments

Payment methods as plug-ins. Every method implements one `PaymentMethod` interface; a registry looks them up by
id. Booking code works with the interface and never asks which method was used. Razorpay is added later as one
more method (`verification: 'automatic'`) with no change to booking code.

## Public API (`src/index.ts`)

| Export | What it is |
|---|---|
| `PaymentMethod`, `PaymentRequest`, `PaymentInstructions`, `ReferenceCheck` | The interface and its data shapes |
| `createUpiMethod(config)` | UPI: payment link and 12-digit UTR check |
| `createBankMethod(config)` | Bank transfer: account details and reference check |
| `createCashMethod(config)` | Cash: entered by the owner, no reference |
| `createPaymentRegistry(methods)` | `get(id)`, `has(id)`, `list()` |
| `PaymentError` | `code` is `PAYMENTS_UNKNOWN_METHOD`, `PAYMENTS_DUPLICATE_METHOD`, `PAYMENTS_BAD_CONFIG` or `PAYMENTS_BAD_AMOUNT` |
| `paiseToDecimal`, `assertAmount` | Integer-paise helpers |

A rejected reference comes back as `{ ok: false, code: 'PAYMENTS_BAD_REFERENCE', message }`, not as an exception.

## Rules it keeps

- Money is integer paise; there are no floats.
- Manual methods are never "verified" here. Verification is an explicit owner action in the app (CLAUDE.md rule 6).
  A reference the customer types is checked for shape only; it is not proof of payment.
- No studio names or account details in the module: UPI ID, bank details and cash place come in as config.

## Dependencies

None. Tests live in `src/payments.test.ts`.

## Config

Each factory takes its own config (`UpiConfig`, `BankConfig`, `CashConfig`). In the studio app these values come
from the studio settings, not from this package.

## Add a method

1. Write `createXMethod(config): PaymentMethod` in a new file and export it from `src/index.ts`.
2. Put it in the list passed to `createPaymentRegistry`.
3. Add tests next to it.

## Copy it into another project

Copy the folder to `packages/payments`, add `"@studio/payments": "workspace:*"` to the app, and import only from
the package name.
