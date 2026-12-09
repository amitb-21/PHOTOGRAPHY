import { assertAmount, paiseToDecimal, type PaymentMethod } from './method';

export interface CashConfig {
  /** Where to hand the cash over, e.g. "at the studio". Shown to the customer. */
  placeText: string;
}

/** Cash is entered by the owner when received, so there is no reference to check. */
export function createCashMethod(config: CashConfig): PaymentMethod {
  return {
    id: 'cash',
    label: 'Cash',
    verification: 'manual',
    needsReference: false,
    instructions({ amount, reference }) {
      assertAmount(amount);
      return {
        methodId: 'cash',
        title: 'Pay in cash',
        lines: [
          { label: 'Where', value: config.placeText },
          { label: 'Amount', value: `₹${paiseToDecimal(amount)}` },
          { label: 'Say', value: reference },
        ],
      };
    },
    checkReference: () => ({ ok: true, reference: null }),
  };
}
