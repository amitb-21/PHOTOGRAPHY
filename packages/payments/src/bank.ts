import { assertAmount, PaymentError, paiseToDecimal, type PaymentMethod } from './method';

export interface BankConfig {
  accountName: string;
  accountNumber: string;
  ifsc: string;
  bankName?: string;
}

const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT = /^\d{9,18}$/;
// NEFT references are 16 characters, IMPS 12 digits, RTGS 22: accept the lot, letters and digits only.
const REFERENCE = /^[A-Z0-9]{6,22}$/;

export function createBankMethod(config: BankConfig): PaymentMethod {
  if (!ACCOUNT.test(config.accountNumber))
    throw new PaymentError('PAYMENTS_BAD_CONFIG', 'The account number must be 9 to 18 digits');
  if (!IFSC.test(config.ifsc)) throw new PaymentError('PAYMENTS_BAD_CONFIG', 'The IFSC code is not valid');
  if (!config.accountName.trim()) throw new PaymentError('PAYMENTS_BAD_CONFIG', 'The account name is empty');
  return {
    id: 'bank',
    label: 'Bank transfer',
    verification: 'manual',
    needsReference: true,
    instructions({ amount, reference }) {
      assertAmount(amount);
      return {
        methodId: 'bank',
        title: 'Pay by bank transfer',
        lines: [
          { label: 'Account name', value: config.accountName },
          { label: 'Account number', value: config.accountNumber },
          { label: 'IFSC', value: config.ifsc },
          ...(config.bankName ? [{ label: 'Bank', value: config.bankName }] : []),
          { label: 'Amount', value: `₹${paiseToDecimal(amount)}` },
          { label: 'Remark', value: reference },
        ],
      };
    },
    checkReference(input) {
      const ref = (input ?? '').replace(/[\s-]+/g, '').toUpperCase();
      return REFERENCE.test(ref)
        ? { ok: true, reference: ref }
        : {
            ok: false,
            code: 'PAYMENTS_BAD_REFERENCE',
            message: 'A bank transfer reference has 6 to 22 letters and digits',
          };
    },
  };
}
