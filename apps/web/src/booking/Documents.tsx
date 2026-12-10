import { formatINR } from '@studio/booking-core';
import { useEffect, useState } from 'react';
import { receiptSheet, refundSheet, type Sheet } from '../documents/model';
import { downloadPdf } from '../documents/pdf';
import { asError, request } from './http';
import type { BookingView, ReceiptDoc, RefundDoc } from './types';

type Docs = { receipts: ReceiptDoc[]; refundNotes: RefundDoc[] };

/** Receipts and refund notes, each drawn into a PDF on this device when asked for. */
export function Documents({ view }: { view: BookingView }) {
  const [docs, setDocs] = useState<Docs | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const any =
    view.payments.some((p) => p.status === 'verified') || view.refunds.some((r) => r.status === 'refunded');

  useEffect(() => {
    if (!any) return;
    request<Docs>('GET', `/bookings/${view.code}/documents`)
      .then(setDocs)
      .catch((e) => setProblem(asError(e).message));
  }, [any, view]);

  if (!any) return null;
  const save = async (sheet: Sheet) => {
    setBusy(sheet.file);
    setProblem('');
    try {
      await downloadPdf(sheet);
    } catch {
      setProblem('The PDF could not be made on this device. Please try another browser.');
    } finally {
      setBusy('');
    }
  };
  const rows = docs
    ? [
        ...docs.receipts.map((r) => ({
          sheet: receiptSheet(r),
          what: r.type === 'tax_invoice' ? 'Tax invoice' : 'Receipt',
          number: r.number,
          amount: r.payment.amount,
        })),
        ...docs.refundNotes.map((r) => ({
          sheet: refundSheet(r),
          what: 'Refund note',
          number: r.number,
          amount: r.amount,
        })),
      ]
    : [];
  return (
    <section className="bk-card" aria-labelledby="docs-h">
      <h2 id="docs-h" className="bk-h">
        Receipts
      </h2>
      {!docs && !problem && <p>Fetching your receipts…</p>}
      <ul className="bk-docs">
        {rows.map((d) => (
          <li key={d.number}>
            <span>
              {d.what} {d.number}, {formatINR(d.amount)}
            </span>
            <button
              type="button"
              className="pill line small"
              disabled={busy === d.sheet.file}
              aria-label={`Download PDF: ${d.what.toLowerCase()} ${d.number}`}
              onClick={() => void save(d.sheet)}
            >
              {busy === d.sheet.file ? 'Making…' : 'Download PDF'}
            </button>
          </li>
        ))}
      </ul>
      {problem && (
        <p className="bk-error" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
