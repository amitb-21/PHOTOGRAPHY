import { assertAmount, PaymentError, paiseToDecimal, type PaymentMethod } from './method';

export interface UpiConfig {
  /** The receiving UPI ID, e.g. "name@bank". */
  vpa: string;
  /** The name shown in the customer's UPI app. */
  payeeName: string;
}

const VPA = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
const UTR = /^\d{12}$/;

export function createUpiMethod(config: UpiConfig): PaymentMethod {
  if (!VPA.test(config.vpa)) throw new PaymentError('PAYMENTS_BAD_CONFIG', 'The UPI ID is not valid');
  if (!config.payeeName.trim()) throw new PaymentError('PAYMENTS_BAD_CONFIG', 'The UPI payee name is empty');
  return {
    id: 'upi',
    label: 'UPI',
    verification: 'manual',
    needsReference: true,
    instructions({ amount, reference }) {
      assertAmount(amount);
      const q = new URLSearchParams({
        pa: config.vpa,
        pn: config.payeeName,
        am: paiseToDecimal(amount),
        cu: 'INR',
        tn: reference,
      });
      return {
        methodId: 'upi',
        title: 'Pay by UPI',
        lines: [
          { label: 'UPI ID', value: config.vpa },
          { label: 'Amount', value: `₹${paiseToDecimal(amount)}` },
          { label: 'Note', value: reference },
        ],
        link: `upi://pay?${q.toString()}`,
      };
    },
    checkReference(input) {
      const utr = (input ?? '').replace(/\s+/g, '');
      return UTR.test(utr)
        ? { ok: true, reference: utr }
        : { ok: false, code: 'PAYMENTS_BAD_REFERENCE', message: 'A UPI reference (UTR) has 12 digits' };
    },
  };
}
