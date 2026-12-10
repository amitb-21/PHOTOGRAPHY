/**
 * GST (SPEC §6). A setting: with no GSTIN the document is a "Payment receipt"; with one it is a "Tax invoice" with a
 * tax breakup. The owner sets the rate and whether prices include tax. Confirm the exact fields with the studio's
 * accountant before launch (DECISIONS.md #10). Rates are in basis points (1800 = 18%).
 */
import { assertPaise } from './money';

export type DocumentType = 'receipt' | 'tax_invoice';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const isGstin = (value: string) => GSTIN.test(value.trim().toUpperCase());

export const documentType = (gstin: string): DocumentType => (isGstin(gstin) ? 'tax_invoice' : 'receipt');

const roundDiv = (a: number, d: number) => Math.floor((2 * a + d) / (2 * d));

export interface TaxSplit {
  /** Amount before tax. */
  taxable: number;
  tax: number;
  /** What the customer pays: the same as the amount when tax is included, the amount plus tax otherwise. */
  total: number;
}

/** Split one amount. Inclusive: the amount already contains the tax. Exclusive: tax is added on top. */
export function splitTax(input: { amount: number; rateBp: number; inclusive: boolean }): TaxSplit {
  const { amount, rateBp, inclusive } = input;
  assertPaise(amount);
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000)
    throw new RangeError(`Bad GST rate: ${rateBp}`);
  if (inclusive) {
    const tax = roundDiv(amount * rateBp, 10_000 + rateBp);
    return { taxable: amount - tax, tax, total: amount };
  }
  const tax = roundDiv(amount * rateBp, 10_000);
  return { taxable: amount, tax, total: amount + tax };
}
