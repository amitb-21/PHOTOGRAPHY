import { describe, expect, it } from 'vitest';
import {
  PaymentError,
  assertAmount,
  createBankMethod,
  createCashMethod,
  createPaymentRegistry,
  createUpiMethod,
  paiseToDecimal,
  type PaymentMethod,
} from './index';

const upi = createUpiMethod({ vpa: 'shop@examplebank', payeeName: 'Example Studio' });
const bank = createBankMethod({
  accountName: 'Example Studio',
  accountNumber: '123456789012',
  ifsc: 'EXAM0001234',
  bankName: 'Example Bank',
});
const cash = createCashMethod({ placeText: 'at the studio' });

describe('money text', () => {
  it('turns paise into rupees without floats', () => {
    expect(paiseToDecimal(0)).toBe('0.00');
    expect(paiseToDecimal(5)).toBe('0.05');
    expect(paiseToDecimal(123450)).toBe('1234.50');
    expect(paiseToDecimal(2_375_000)).toBe('23750.00');
  });
  it('rejects amounts that are not positive whole paise', () => {
    for (const bad of [0, -1, 1.5, NaN, Infinity]) expect(() => assertAmount(bad)).toThrow(PaymentError);
    expect(assertAmount(1)).toBe(1);
  });
});

describe('UPI', () => {
  it('shows the UPI ID and a payment link with the amount in rupees and the booking code as note', () => {
    const i = upi.instructions({ amount: 2_375_000, reference: 'BK-1' });
    expect(i.methodId).toBe('upi');
    expect(i.lines).toContainEqual({ label: 'UPI ID', value: 'shop@examplebank' });
    expect(i.lines).toContainEqual({ label: 'Amount', value: '₹23750.00' });
    const url = new URL(i.link!);
    expect(url.protocol).toBe('upi:');
    expect(
      Object.fromEntries(['pa', 'pn', 'am', 'cu', 'tn'].map((k) => [k, url.searchParams.get(k)])),
    ).toEqual({
      pa: 'shop@examplebank',
      pn: 'Example Studio',
      am: '23750.00',
      cu: 'INR',
      tn: 'BK-1',
    });
  });
  it('accepts a 12-digit UTR (spaces ignored) and refuses anything else', () => {
    expect(upi.checkReference('4012 3456 7890')).toEqual({ ok: true, reference: '401234567890' });
    for (const bad of ['', undefined, '12345', '40123456789a', '4012345678901'])
      expect(upi.checkReference(bad)).toMatchObject({ ok: false, code: 'PAYMENTS_BAD_REFERENCE' });
  });
  it('is checked by the owner by hand and needs a reference', () => {
    expect(upi.verification).toBe('manual');
    expect(upi.needsReference).toBe(true);
  });
  it('refuses a bad UPI ID or an empty name', () => {
    expect(() => createUpiMethod({ vpa: 'nope', payeeName: 'x' })).toThrow(/UPI ID/);
    expect(() => createUpiMethod({ vpa: 'a@b', payeeName: 'x' })).toThrow(PaymentError);
    expect(() => createUpiMethod({ vpa: 'shop@examplebank', payeeName: '  ' })).toThrow(/payee/);
  });
  it('refuses an amount of zero', () => {
    expect(() => upi.instructions({ amount: 0, reference: 'BK-1' })).toThrow(PaymentError);
  });
});

describe('bank transfer', () => {
  it('lists the account details, the amount and the remark', () => {
    const i = bank.instructions({ amount: 100, reference: 'BK-2' });
    expect(i.link).toBeUndefined();
    expect(i.lines.map((l) => l.label)).toEqual([
      'Account name',
      'Account number',
      'IFSC',
      'Bank',
      'Amount',
      'Remark',
    ]);
    expect(i.lines).toContainEqual({ label: 'Amount', value: '₹1.00' });
  });
  it('leaves the bank line out when no bank name is configured', () => {
    const b = createBankMethod({ accountName: 'A', accountNumber: '123456789', ifsc: 'EXAM0001234' });
    expect(b.instructions({ amount: 100, reference: 'x' }).lines.some((l) => l.label === 'Bank')).toBe(false);
  });
  it('accepts NEFT, IMPS and RTGS style references, upper-cased, and refuses the rest', () => {
    expect(bank.checkReference('sbin 1234 5678 9012')).toEqual({ ok: true, reference: 'SBIN123456789012' });
    expect(bank.checkReference('412345678901')).toMatchObject({ ok: true });
    for (const bad of ['', undefined, 'abc', 'has#symbol123', 'A'.repeat(23)])
      expect(bank.checkReference(bad)).toMatchObject({ ok: false, code: 'PAYMENTS_BAD_REFERENCE' });
  });
  it('refuses a bad account number, IFSC or name', () => {
    expect(() => createBankMethod({ accountName: 'A', accountNumber: '12', ifsc: 'EXAM0001234' })).toThrow(
      /account number/,
    );
    expect(() =>
      createBankMethod({ accountName: 'A', accountNumber: '123456789', ifsc: 'exam0001234' }),
    ).toThrow(/IFSC/);
    expect(() =>
      createBankMethod({ accountName: '', accountNumber: '123456789', ifsc: 'EXAM0001234' }),
    ).toThrow(/name/);
  });
});

describe('cash', () => {
  it('needs no reference and says where to pay', () => {
    expect(cash.needsReference).toBe(false);
    expect(cash.checkReference(undefined)).toEqual({ ok: true, reference: null });
    expect(cash.checkReference('anything')).toEqual({ ok: true, reference: null });
    expect(cash.instructions({ amount: 5000, reference: 'BK-3' }).lines).toContainEqual({
      label: 'Where',
      value: 'at the studio',
    });
  });
  it('is never verified without the owner (manual)', () => {
    expect(cash.verification).toBe('manual');
  });
});

describe('registry', () => {
  it('looks methods up by id and lists them in the order given', () => {
    const r = createPaymentRegistry([upi, bank, cash]);
    expect(r.list().map((m) => m.id)).toEqual(['upi', 'bank', 'cash']);
    expect(r.get('bank')).toBe(bank);
    expect(r.has('cash')).toBe(true);
    expect(r.has('razorpay')).toBe(false);
  });
  it('says so when a method is unknown', () => {
    expect(() => createPaymentRegistry([upi]).get('razorpay')).toThrowError(
      expect.objectContaining({ code: 'PAYMENTS_UNKNOWN_METHOD' }),
    );
  });
  it('refuses two methods with the same id', () => {
    expect(() => createPaymentRegistry([upi, upi])).toThrowError(
      expect.objectContaining({ code: 'PAYMENTS_DUPLICATE_METHOD' }),
    );
  });
  it('a new method is one more entry: booking code treats an automatic method like any other', () => {
    const razorpay: PaymentMethod = {
      id: 'razorpay',
      label: 'Card or UPI online',
      verification: 'automatic',
      needsReference: false,
      instructions: ({ amount, reference }) => ({
        methodId: 'razorpay',
        title: 'Pay online',
        lines: [
          { label: 'Amount', value: paiseToDecimal(amount) },
          { label: 'Order', value: reference },
        ],
      }),
      checkReference: () => ({ ok: true, reference: null }),
    };
    const r = createPaymentRegistry([upi, bank, cash, razorpay]);
    expect(r.get('razorpay').verification).toBe('automatic');
    expect(r.list().filter((m) => m.verification === 'manual')).toHaveLength(3);
  });
});
