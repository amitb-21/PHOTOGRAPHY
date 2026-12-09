/**
 * The one interface every way of paying implements (strategy pattern). Booking code works with a
 * `PaymentMethod` and never asks which one it is, so Razorpay is added later as one more file that
 * implements this and is put in the registry. All amounts are integer paise.
 */

export interface PaymentRequest {
  /** Integer paise to be paid. */
  amount: number;
  /** What the customer writes on the payment so it can be matched (the booking code). */
  reference: string;
}

/** What the customer is shown to make the payment. Plain data: the page decides how it looks. */
export interface PaymentInstructions {
  methodId: string;
  title: string;
  lines: { label: string; value: string }[];
  /** A link that opens the payment in another app (a UPI link on a phone), when the method has one. */
  link?: string;
}

export type ReferenceCheck =
  | {
      ok: true;
      /** The reference in its stored form (trimmed, upper case); null when none is needed. */ reference:
        string | null;
    }
  | { ok: false; code: string; message: string };

export interface PaymentMethod {
  readonly id: string;
  /** Plain name for lists and buttons. */
  readonly label: string;
  /**
   * `manual`: the owner checks the money arrived and marks it verified (CLAUDE.md rule 6: never verified
   * without an explicit owner action). `automatic`: the provider confirms (a later method such as Razorpay).
   */
  readonly verification: 'manual' | 'automatic';
  /** Whether the customer submits a transaction reference (UTR) for the owner to check. */
  readonly needsReference: boolean;
  instructions(request: PaymentRequest): PaymentInstructions;
  /** Checks what the customer typed as the transaction reference. Never trusts it as proof of payment. */
  checkReference(input: string | undefined): ReferenceCheck;
}

export type PaymentErrorCode =
  'PAYMENTS_UNKNOWN_METHOD' | 'PAYMENTS_DUPLICATE_METHOD' | 'PAYMENTS_BAD_CONFIG' | 'PAYMENTS_BAD_AMOUNT';

export class PaymentError extends Error {
  constructor(
    readonly code: PaymentErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function assertAmount(amount: number): number {
  if (!Number.isInteger(amount) || amount <= 0)
    throw new PaymentError('PAYMENTS_BAD_AMOUNT', 'The amount must be a whole number of paise above zero');
  return amount;
}

/** 123450 -> "1234.50". Integer arithmetic only: no floats near money. */
export const paiseToDecimal = (paise: number): string =>
  `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
