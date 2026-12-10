import { formatINR, todayIST } from '@studio/booking-core';
import { useState } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { downloadText, toCsv } from '../lib/csv';
import { useResource } from '../queries';
import { Loading, Title, useFeedback } from '../ui';
import { dayText, METHOD_LABEL } from './bookingParts';

interface Row {
  id: string;
  on: string;
  method: string;
  kind: string;
  amount: number;
  utr: string | null;
  status: 'submitted' | 'verified' | 'rejected';
  receiptNumber: string | null;
  bookingId: string;
  code: string;
  customerName: string;
}
interface Page {
  items: Row[];
  total: number;
  amount: number;
}

const STATUS = {
  verified: 'Received',
  submitted: 'Waiting to be checked',
  rejected: 'Not received',
} as const;
const SHOW = 50;

export function Ledger() {
  const { say, fail } = useFeedback();
  const [status, setStatus] = useState('verified');
  const [from, setFrom] = useState(`${todayIST().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayIST());
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const query = (limit: number, skip: number) =>
    `/payments?limit=${limit}&offset=${skip}${status ? `&status=${status}` : ''}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`;
  const page = useResource(['ledger', status, from, to, offset], () => api<Page>('GET', query(SHOW, offset)));
  const filter = (set: (v: string) => void) => (v: string) => {
    set(v);
    setOffset(0);
  };

  /** Everything the filters match, fetched a page at a time and put together here, not on the server. */
  async function download() {
    setBusy(true);
    try {
      const all: Row[] = [];
      for (let skip = 0; ; skip += 200) {
        const next = await api<Page>('GET', query(200, skip));
        all.push(...next.items);
        if (next.items.length < 200 || all.length >= next.total) break;
      }
      const rows = all.map((p) => [
        p.on,
        METHOD_LABEL[p.method] ?? p.method,
        p.kind,
        p.code,
        p.customerName,
        p.amount / 100,
        p.utr,
        p.receiptNumber,
        STATUS[p.status],
      ]);
      downloadText(
        `payments-${from || 'start'}-to-${to || 'today'}.csv`,
        toCsv([
          ['Date', 'Mode', 'For', 'Booking', 'Customer', 'Amount (INR)', 'UTR', 'Receipt', 'Status'],
          ...rows,
        ]),
      );
      say(`${all.length} payments saved to a file.`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Title>Payments ledger</Title>
      <div className="a-field">
        <label htmlFor="lg-from">From</label>
        <input id="lg-from" type="date" value={from} onChange={(e) => filter(setFrom)(e.target.value)} />
      </div>
      <div className="a-field">
        <label htmlFor="lg-to">To</label>
        <input id="lg-to" type="date" value={to} onChange={(e) => filter(setTo)(e.target.value)} />
      </div>
      <div className="a-field">
        <label htmlFor="lg-status">Show</label>
        <select id="lg-status" value={status} onChange={(e) => filter(setStatus)(e.target.value)}>
          <option value="verified">Money received</option>
          <option value="submitted">Waiting to be checked</option>
          <option value="rejected">Not received</option>
          <option value="">Everything</option>
        </select>
      </div>

      {!page.data ? (
        <Loading error={page.error} onRetry={page.reload} />
      ) : (
        <>
          <p role="status">
            {page.data.total} {page.data.total === 1 ? 'payment' : 'payments'}, {formatINR(page.data.amount)}
          </p>
          <div className="a-row">
            <button type="button" className="btn" disabled={busy || !page.data.total} onClick={download}>
              {busy ? 'Preparing…' : 'Download for Excel (CSV)'}
            </button>
          </div>
          <ul className="a-list" aria-label="Payments">
            {page.data.items.map((p) => (
              <li key={p.id}>
                <Link className="a-item" href={`/bookings/${p.bookingId}`}>
                  <strong>
                    {dayText(p.on)} · {formatINR(p.amount)}
                  </strong>
                  <span className="muted">
                    {METHOD_LABEL[p.method] ?? p.method} · {p.code} · {p.customerName}
                  </span>
                  <span className="muted">
                    {p.utr ? `UTR ${p.utr}` : 'No UTR'}
                    {p.receiptNumber ? ` · ${p.receiptNumber}` : ''}
                    {status ? '' : ` · ${STATUS[p.status]}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {page.data.total > SHOW && (
            <div className="a-row">
              <button
                type="button"
                className="btn btn--ghost"
                disabled={offset === 0}
                onClick={() => setOffset(offset - SHOW)}
              >
                Newer
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={offset + SHOW >= page.data.total}
                onClick={() => setOffset(offset + SHOW)}
              >
                Older
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
