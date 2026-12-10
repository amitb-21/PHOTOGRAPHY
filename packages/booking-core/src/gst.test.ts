import { describe, expect, it } from 'vitest';
import { documentType, isGstin, splitTax } from './gst';

describe('document type', () => {
  it('is a payment receipt without a GSTIN and a tax invoice with a valid one', () => {
    expect(documentType('')).toBe('receipt');
    expect(documentType('not a gstin')).toBe('receipt');
    expect(documentType('21ABCDE1234F1Z5')).toBe('tax_invoice');
    expect(isGstin(' 21abcde1234f1z5 ')).toBe(true);
    expect(isGstin('21ABCDE1234F1Z')).toBe(false);
  });
});

describe('tax split', () => {
  it('exclusive: tax is added on top', () => {
    expect(splitTax({ amount: 10_000_00, rateBp: 1800, inclusive: false })).toEqual({
      taxable: 10_000_00,
      tax: 1_800_00,
      total: 11_800_00,
    });
  });
  it('inclusive: the amount already contains the tax, and the parts add up', () => {
    const s = splitTax({ amount: 11_800_00, rateBp: 1800, inclusive: true });
    expect(s).toEqual({ taxable: 10_000_00, tax: 1_800_00, total: 11_800_00 });
    for (const amount of [1, 99, 12_345, 2_375_000, 9_999_999]) {
      const r = splitTax({ amount, rateBp: 1800, inclusive: true });
      expect(r.taxable + r.tax).toBe(amount);
    }
  });
  it('rounds to the nearest paisa', () => {
    expect(splitTax({ amount: 1_00, rateBp: 1800, inclusive: true })).toEqual({
      taxable: 85,
      tax: 15,
      total: 100,
    });
    expect(splitTax({ amount: 5, rateBp: 500, inclusive: false })).toEqual({ taxable: 5, tax: 0, total: 5 });
    expect(splitTax({ amount: 10, rateBp: 500, inclusive: false }).tax).toBe(1);
  });
  it('a zero rate adds nothing; a bad rate throws', () => {
    expect(splitTax({ amount: 500, rateBp: 0, inclusive: false })).toEqual({
      taxable: 500,
      tax: 0,
      total: 500,
    });
    expect(() => splitTax({ amount: 500, rateBp: -1, inclusive: false })).toThrow();
    expect(() => splitTax({ amount: 500.5, rateBp: 100, inclusive: false })).toThrow();
  });
});
