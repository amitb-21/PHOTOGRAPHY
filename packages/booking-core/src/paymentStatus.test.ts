import { describe, expect, it } from 'vitest';
import { derivePaymentStatus, netPaid, nextAmountDue } from './paymentStatus';

const base = { total: 10_000_00, advanceDue: 2_500_00, verifiedPaid: 0, refunded: 0 };
const status = (p: Partial<typeof base>) => derivePaymentStatus({ ...base, ...p });

describe('derived payment status', () => {
  it('unpaid, partly paid, advance paid, fully paid', () => {
    expect(status({})).toBe('unpaid');
    expect(status({ verifiedPaid: 1_000_00 })).toBe('partly_paid');
    expect(status({ verifiedPaid: 2_500_00 })).toBe('advance_paid');
    expect(status({ verifiedPaid: 9_999_99 })).toBe('advance_paid');
    expect(status({ verifiedPaid: 10_000_00 })).toBe('fully_paid');
    expect(status({ verifiedPaid: 12_000_00 })).toBe('fully_paid');
  });
  it('refunds paid out are subtracted', () => {
    expect(netPaid({ verifiedPaid: 5_000_00, refunded: 2_000_00 })).toBe(3_000_00);
    expect(status({ verifiedPaid: 2_500_00, refunded: 2_500_00 })).toBe('unpaid');
    expect(status({ verifiedPaid: 10_000_00, refunded: 8_000_00 })).toBe('partly_paid');
    expect(status({ verifiedPaid: 1_000_00, refunded: 5_000_00 })).toBe('unpaid');
  });
  it('a total changed at billing moves the status', () => {
    expect(status({ verifiedPaid: 2_500_00, total: 2_500_00 })).toBe('fully_paid');
  });
});

describe('next amount due (fixed by the server)', () => {
  const due = (p: Partial<typeof base>) => nextAmountDue({ ...base, ...p });
  it('the advance first, then the balance, then nothing', () => {
    expect(due({})).toEqual({ kind: 'advance', amount: 2_500_00 });
    expect(due({ verifiedPaid: 1_000_00 })).toEqual({ kind: 'advance', amount: 1_500_00 });
    expect(due({ verifiedPaid: 2_500_00 })).toEqual({ kind: 'balance', amount: 7_500_00 });
    expect(due({ verifiedPaid: 10_000_00 })).toEqual({ kind: 'none', amount: 0 });
  });
  it('follows a custom advance at once', () => {
    expect(due({ advanceDue: 4_000_00 })).toEqual({ kind: 'advance', amount: 4_000_00 });
  });
});
