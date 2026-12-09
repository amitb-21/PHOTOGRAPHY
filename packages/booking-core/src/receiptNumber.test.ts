import { describe, expect, it } from 'vitest';
import { allocateNumber, financialYear, formatReceiptNumber } from './receiptNumber';

describe('financial year (1 April to 31 March)', () => {
  it('changes on 1 April', () => {
    expect(financialYear('2027-03-31')).toBe('26-27');
    expect(financialYear('2027-04-01')).toBe('27-28');
    expect(financialYear('2026-12-09')).toBe('26-27');
    expect(financialYear('2027-01-01')).toBe('26-27');
    expect(financialYear('2099-04-01')).toBe('99-00');
  });
});

describe('receipt number', () => {
  it('is PREFIX/YY-YY/NNNN and at most 16 characters', () => {
    expect(formatReceiptNumber('AS', '26-27', 42)).toBe('AS/26-27/0042');
    expect(formatReceiptNumber('RN', '26-27', 3)).toBe('RN/26-27/0003');
    expect(formatReceiptNumber('ABC', '26-27', 123456)).toBe('ABC/26-27/123456'); // exactly 16
    expect(() => formatReceiptNumber('ABC', '26-27', 1_234_567)).toThrow(/16/);
  });
  it('rejects a bad prefix, year or number', () => {
    expect(() => formatReceiptNumber('abcd', '26-27', 1)).toThrow();
    expect(() => formatReceiptNumber('as', '26-27', 1)).toThrow();
    expect(() => formatReceiptNumber('AS', '2026', 1)).toThrow();
    expect(() => formatReceiptNumber('AS', '26-27', 0)).toThrow();
  });
});

describe('allocating numbers', () => {
  it('counts up without gaps inside a year', () => {
    let c = { fy: null as string | null, next: 1 };
    const got: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = allocateNumber(c, '2026-12-09');
      got.push(r.n);
      c = r.counter;
    }
    expect(got).toEqual([1, 2, 3]);
    expect(c).toEqual({ fy: '26-27', next: 4 });
  });
  it('starts again at 1 in a new financial year', () => {
    const r = allocateNumber({ fy: '26-27', next: 120 }, '2027-04-01');
    expect(r).toMatchObject({ n: 1, fy: '27-28', counter: { fy: '27-28', next: 2 } });
  });
  it('the last day of March still belongs to the old year', () => {
    expect(allocateNumber({ fy: '26-27', next: 120 }, '2027-03-31')).toMatchObject({ n: 120, fy: '26-27' });
  });
});
