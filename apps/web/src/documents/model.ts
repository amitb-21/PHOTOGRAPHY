/**
 * What a receipt or refund note says, as plain data. The drawing is in pdf.ts. The same layout serves a plain
 * receipt and a tax invoice (DESIGN §6a). Money is integer paise.
 */
import { billRows, formatDay, formatINR, todayIST } from '@studio/booking-core';
import type { ReceiptDoc, RefundDoc } from '../booking/types';

export type Row = [label: string, value: string];
export interface Sheet {
  file: string;
  studio: { name: string; lines: string[] };
  title: string;
  head: Row[];
  items: Row[];
  totals: Row[];
  strong: Row;
  foot: string;
}

const METHOD: Record<string, string> = { upi: 'UPI', bank: 'Bank transfer', cash: 'Cash' };
const studio = (s: ReceiptDoc['studio'], gstin?: string | null) => ({
  name: s.name,
  lines: [s.address, [s.phone, s.email].filter(Boolean).join('  '), gstin ? `GSTIN ${gstin}` : ''].filter(
    Boolean,
  ),
});
const day = (iso: string) => formatDay(iso.length > 10 ? todayIST(new Date(iso)) : iso);
const fileName = (n: string) => `${n.replace(/[^A-Za-z0-9]+/g, '-')}.pdf`;

export function receiptSheet(r: ReceiptDoc): Sheet {
  const invoice = r.type === 'tax_invoice';
  const totals: Row[] = [];
  // receipts issued before photo selection existed carry no `extraPhotos`
  for (const row of billRows(r.quoteTotal, r.total, r.extraPhotos))
    totals.push([row.label, formatINR(row.amount)]);
  totals.push(['Booking total', formatINR(r.total)]);
  if (invoice) {
    totals.push(['Taxable value of this payment', formatINR(r.taxable)]);
    totals.push([`GST ${(r.gstRateBp ?? 0) / 100}%`, formatINR(r.tax)]);
  }
  totals.push(['Paid to date', formatINR(r.paidToDate)]);
  totals.push(['Balance', formatINR(r.balance)]);
  return {
    file: fileName(r.number),
    studio: studio(r.studio, r.gstin),
    title: invoice ? 'Tax invoice' : 'Receipt',
    head: [
      ['Number', r.number],
      ['Date', day(r.issuedAt)],
      ['Received from', r.booking.customerName],
      ['Booking', r.booking.code],
      ['Package', r.booking.packageName],
      [
        'Paid by',
        `${METHOD[r.payment.method] ?? r.payment.method}${r.payment.utr ? `, ref ${r.payment.utr}` : ''}`,
      ],
    ],
    items: r.lines.map((l) => [l.detail ? `${l.label} (${l.detail})` : l.label, formatINR(l.amount)]),
    totals,
    strong: ['Received now', formatINR(r.payment.amount)],
    foot: 'This document was made from the studio’s records. No signature is needed.',
  };
}

export function refundSheet(r: RefundDoc): Sheet {
  return {
    file: fileName(r.number),
    studio: studio(r.studio),
    title: 'Refund note',
    head: [
      ['Number', r.number],
      ['Date', day(r.paidOn)],
      ['Paid to', r.customerName],
      ['Booking', r.code],
      ['Package', r.packageName],
      ['Paid by', `${METHOD[r.method] ?? r.method}${r.utr ? `, ref ${r.utr}` : ''}`],
    ],
    items: [],
    totals: [],
    strong: ['Refunded', formatINR(r.amount)],
    foot: 'This document was made from the studio’s records. No signature is needed.',
  };
}
