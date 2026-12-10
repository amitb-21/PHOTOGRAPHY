import { describe, expect, it } from 'vitest';
import type { ReceiptDoc } from '../booking/types';
import { receiptSheet, refundSheet } from './model';

const studio = { name: 'Aarambh Studio', address: 'MG Road', phone: '', email: 'hello@example.com' };
const base: ReceiptDoc = {
  paymentId: 'p1',
  number: 'AS/26-27/0007',
  type: 'receipt',
  issuedAt: '2026-12-09T20:00:00.000Z', // 10 December in India
  studio,
  gstin: null,
  gstRateBp: null,
  booking: { code: 'AS-7K3M9QX2', packageName: 'Signature', customerName: 'आशा राव' },
  lines: [{ label: 'Signature', detail: '1 day', amount: 100_000_00 }],
  quoteTotal: 100_000_00,
  total: 90_000_00,
  adjustment: -10_000_00,
  payment: { method: 'upi', kind: 'advance', amount: 25_000_00, utr: '123456789012' },
  paidToDate: 25_000_00,
  balance: 65_000_00,
  taxable: 25_000_00,
  tax: 0,
};

describe('the words on a receipt', () => {
  it('shows number, Indian date, discount, balance and the amount received', () => {
    const s = receiptSheet(base);
    expect(s.title).toBe('Receipt');
    expect(s.file).toBe('AS-26-27-0007.pdf');
    expect(s.head).toContainEqual(['Date', expect.stringContaining('10')]);
    expect(s.head).toContainEqual(['Received from', 'आशा राव']);
    expect(s.totals).toContainEqual(['Discount', '₹10,000']);
    expect(s.totals).toContainEqual(['Balance', '₹65,000']);
    expect(s.strong).toEqual(['Received now', '₹25,000']);
    expect(s.totals.some(([l]) => l.startsWith('GST'))).toBe(false);
  });

  it('a tax invoice adds the GSTIN, the taxable value and the tax', () => {
    const s = receiptSheet({
      ...base,
      type: 'tax_invoice',
      gstin: '29ABCDE1234F1Z5',
      gstRateBp: 1800,
      taxable: 21_186_44,
      tax: 3_813_56,
    });
    expect(s.title).toBe('Tax invoice');
    expect(s.studio.lines).toContain('GSTIN 29ABCDE1234F1Z5');
    expect(s.totals).toContainEqual(['GST 18%', '₹3,813.56']);
  });

  it('a refund note says what was returned and how', () => {
    const s = refundSheet({
      refundId: 'r1',
      number: 'RN/26-27/0001',
      amount: 12_500_00,
      method: 'bank',
      utr: null,
      paidOn: '2026-12-10',
      code: 'AS-7K3M9QX2',
      customerName: 'Asha',
      packageName: 'Signature',
      studio,
    });
    expect(s.title).toBe('Refund note');
    expect(s.strong).toEqual(['Refunded', '₹12,500']);
    expect(s.head).toContainEqual(['Paid by', 'Bank transfer']);
  });
});
