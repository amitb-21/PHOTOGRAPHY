import { formatINR } from '@studio/booking-core';
import { useState } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Loading, Title } from '../ui';
import {
  dayText,
  METHOD_LABEL,
  STATUS_LABEL,
  waitedText,
  type BookingRow,
  type QueueItem,
  type QuoteRequest,
} from './bookingParts';

const STATUSES = Object.entries(STATUS_LABEL);

export function Bookings() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const queue = useResource(['booking-queue'], () => api<{ items: QueueItem[] }>('GET', '/payments/queue'));
  const quotes = useResource(['quote-requests', 'new'], () =>
    api<{ items: QuoteRequest[] }>('GET', '/quote-requests?status=new'),
  );
  const list = useResource(['bookings', status, q], () =>
    api<{ items: BookingRow[]; total: number }>(
      'GET',
      `/bookings?limit=50${status ? `&status=${status}` : ''}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`,
    ),
  );

  return (
    <>
      <Title>Bookings</Title>
      <div className="a-row">
        <Link className="btn" href="/bookings/new">
          New booking
        </Link>
        <Link className="btn btn--ghost" href="/quotes">
          Quote requests
          {quotes.data && quotes.data.items.length > 0 ? ` (${quotes.data.items.length} new)` : ''}
        </Link>
      </div>

      <h2 className="a-subtitle">Payments to check</h2>
      {!queue.data ? (
        <Loading error={queue.error} onRetry={queue.reload} />
      ) : queue.data.items.length === 0 ? (
        <p className="muted">Nothing is waiting for you. New payments appear here.</p>
      ) : (
        <ul className="a-list" aria-label="Payments to check">
          {queue.data.items.map((p) => (
            <li key={p.paymentId}>
              <Link className={`a-item${p.stale ? ' a-item--stale' : ''}`} href={`/bookings/${p.bookingId}`}>
                <strong>
                  {p.customerName} · {formatINR(p.amount)}
                </strong>
                <span className="muted">
                  {p.code} · {METHOD_LABEL[p.method] ?? p.method}
                  {p.kind === 'balance' ? ' · balance' : ''}
                </span>
                <span className={p.stale ? 'a-waiting a-waiting--stale' : 'a-waiting'}>
                  Waiting {waitedText(p.waitedMinutes)}
                  {p.stale ? ' · over 24 hours, please check' : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <h2 className="a-subtitle">All bookings</h2>
      <div className="a-field">
        <label htmlFor="bk-search">Search by code, name or phone</label>
        <input id="bk-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="a-field">
        <label htmlFor="bk-status">Show</label>
        <select id="bk-status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All bookings</option>
          {STATUSES.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {!list.data ? (
        <Loading error={list.error} onRetry={list.reload} />
      ) : list.data.items.length === 0 ? (
        <p className="muted">No bookings match.</p>
      ) : (
        <ul className="a-list" aria-label="Bookings">
          {list.data.items.map((b) => (
            <li key={b.id}>
              <Link className="a-item" href={`/bookings/${b.id}`}>
                <strong>
                  {b.customerName} · {dayText(b.firstDate)}
                </strong>
                <span className="muted">
                  {b.code} · {b.packageName} · {formatINR(b.total)}
                  {b.source === 'admin' ? ' · made by you' : ''}
                </span>
                <span>{STATUS_LABEL[b.status] ?? b.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
