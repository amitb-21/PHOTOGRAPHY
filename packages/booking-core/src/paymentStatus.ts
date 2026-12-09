/**
 * Payment status is derived, never stored (DATA_MODEL.md → Derived payment status):
 * net paid = verified payments minus refunds already paid out, compared with the total and the advance.
 */
import { assertPaise } from './money';

export type PaymentStatus = 'unpaid' | 'partly_paid' | 'advance_paid' | 'fully_paid';

export interface PaymentFigures {
  /** `final_total ?? estimate_total` of the booking. */
  total: number;
  advanceDue: number;
  verifiedPaid: number;
  /** Refunds with status "refunded". */
  refunded: number;
}

export const netPaid = (f: Pick<PaymentFigures, 'verifiedPaid' | 'refunded'>) => f.verifiedPaid - f.refunded;

export function derivePaymentStatus(f: PaymentFigures): PaymentStatus {
  [f.total, f.advanceDue, f.verifiedPaid, f.refunded].forEach(assertPaise);
  const net = netPaid(f);
  if (net <= 0) return 'unpaid';
  if (net >= f.total) return 'fully_paid';
  if (net >= f.advanceDue) return 'advance_paid';
  return 'partly_paid';
}

/** What the customer pays next. The server fixes this amount; customers never type one. */
export function nextAmountDue(f: PaymentFigures): { kind: 'advance' | 'balance' | 'none'; amount: number } {
  const net = netPaid(f);
  if (net < f.advanceDue) return { kind: 'advance', amount: f.advanceDue - Math.max(0, net) };
  if (net < f.total) return { kind: 'balance', amount: f.total - net };
  return { kind: 'none', amount: 0 };
}
