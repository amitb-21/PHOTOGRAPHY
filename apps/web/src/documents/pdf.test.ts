import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it, vi } from 'vitest';
import { receiptSheet } from './model';
import { makePdf } from './pdf';
import type { ReceiptDoc } from '../booking/types';

const file = (subset: string, weight: number) =>
  new Uint8Array(
    readFileSync(
      createRequire(import.meta.url).resolve(
        `@fontsource/schibsted-grotesk/files/schibsted-grotesk-${subset}-${weight}-normal.woff`,
      ),
    ),
  );
const fonts = async () => ({
  regular: [file('latin', 400), file('latin-ext', 400)],
  bold: [file('latin', 700), file('latin-ext', 700)],
});

const receipt = (customerName: string): ReceiptDoc => ({
  paymentId: 'p1',
  number: 'AS/26-27/0001',
  type: 'receipt',
  issuedAt: '2026-12-10T09:00:00.000Z',
  studio: { name: 'Aarambh Studio', address: 'Bhubaneswar', phone: '+91 90000 00000', email: 'a@b.test' },
  booking: { code: 'AS-7K3M9QX2', customerName, packageName: 'Essential' },
  lines: [{ label: 'Package', detail: 'First day', amount: 95_000_00 }],
  quoteTotal: 95_000_00,
  adjustment: 0,
  total: 95_000_00,
  paidToDate: 23_750_00,
  balance: 71_250_00,
  payment: { kind: 'advance', amount: 23_750_00, method: 'upi', utr: '123456789012' },
  gstin: null,
  gstRateBp: null,
  taxable: 0,
  tax: 0,
});

/** The words a reader could select or search for, with the gaps between pieces closed. */
async function textIn(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice() }).promise;
  const { items } = await (await doc.getPage(1)).getTextContent();
  return items.map((i) => ('str' in i ? i.str : '')).join('');
}

describe('receipt PDFs', { timeout: 30_000 }, () => {
  it('an English receipt is real text, with the rupee sign and the receipt number', async () => {
    const picture = vi.fn();
    const bytes = await makePdf(receiptSheet(receipt('Asha Rao')), { fonts, picture });
    const text = await textIn(bytes);
    expect(text).toContain('AS/26-27/0001');
    expect(text).toContain('₹23,750');
    expect(text).toContain('Asha Rao');
    expect(text).toContain('Received now');
    expect(picture).not.toHaveBeenCalled();
    expect(bytes.length).toBeLessThan(60_000); // a subset of the face, not all of it
  });

  it.each([
    ['Odia', 'ଆଶା ରାଓ'],
    ['Hindi', 'आशा राव'],
  ])('a name in %s uses the picture fallback', async (_script, name) => {
    const drawn = new Uint8Array([1, 2, 3]);
    const picture = vi.fn(async () => drawn);
    expect(await makePdf(receiptSheet(receipt(name)), { fonts, picture })).toBe(drawn);
    expect(picture).toHaveBeenCalledOnce();
  });

  it('a font that cannot be fetched still gives the customer a document', async () => {
    const picture = vi.fn(async () => new Uint8Array([1]));
    await makePdf(receiptSheet(receipt('Asha')), {
      fonts: () => Promise.reject(new Error('offline')),
      picture,
    });
    expect(picture).toHaveBeenCalledOnce();
  });
});
