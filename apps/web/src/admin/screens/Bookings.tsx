import { formatINR } from '@studio/booking-core';
import { useState } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Loading, Title, useFeedback } from '../ui';
import { RefundPaidDialog } from './CancelDialogs';
import {
  dayText,
  METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  STATUS_LABEL,
  waitedText,
  type BookingRow,
  type CancelItem,
  type RefundRow,
  type RescheduleItem,
  type QueueItem,
  type QuoteRequest,
} from './bookingParts';

function CancelAndRefunds() {
  const { say, fail } = useFeedback();
  const cancels = useResource(['cancellation-requests'], () =>
    api<{ items: CancelItem[] }>('GET', '/cancellation-requests'),
  );
  const refunds = useResource(['refunds', 'pending'], () =>
    api<{ items: RefundRow[] }>('GET', '/refunds?status=pending'),
  );
  const resched = useResource(['reschedule-requests'], () =>
    api<{ items: RescheduleItem[] }>('GET', '/reschedule-requests'),
  );
  const [paying, setPaying] = useState<RefundRow | null>(null);
  const reloadAll = async () => {
    await Promise.all([cancels.reload(), refunds.reload(), resched.reload()]);
  };
  return (
    <>
      {cancels.data && cancels.data.items.length > 0 && (
        <>
          <h2 className="a-subtitle">Cancellation requests</h2>
          <ul className="a-list" aria-label="Cancellation requests">
            {cancels.data.items.map((c) => (
              <li key={c.id}>
                <Link className="a-item" href={`/bookings/${c.id}`}>
                  <strong>
                    {c.customerName} · {dayText(c.firstDate)}
                  </strong>
                  <span className="muted">
                    {c.code} · {c.cancelReason}
                  </span>
                  <span>
                    Policy refund {formatINR(c.suggestion.amount)} of {formatINR(c.suggestion.paid)} paid
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {refunds.data && refunds.data.items.length > 0 && (
        <>
          <h2 className="a-subtitle">Refunds to pay</h2>
          <ul className="a-list" aria-label="Refunds to pay">
            {refunds.data.items.map((r) => (
              <li key={r.id} className="a-item">
                <strong>
                  {r.customerName} · {formatINR(r.amount)}
                </strong>
                <span className="muted">{r.code}</span>
                <button type="button" className="btn btn--ghost" onClick={() => setPaying(r)}>
                  Mark as refunded
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {resched.data && resched.data.items.length > 0 && (
        <>
          <h2 className="a-subtitle">Requests for new dates</h2>
          <ul className="a-list" aria-label="Requests for new dates">
            {resched.data.items.map((q) => (
              <li key={q.id} className="a-item">
                <strong>
                  {q.customerName} · now {dayText(q.firstDate)}
                </strong>
                <span className="muted">
                  {q.code} · wants {q.days.map((x) => dayText(x.date)).join(', ')}
                  {q.note ? ` · ${q.note}` : ''}
                </span>
                <span className="a-row">
                  <Link className="btn btn--ghost" href={`/bookings/${q.bookingId}`}>
                    Open the booking
                  </Link>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={async () => {
                      try {
                        await api('POST', `/reschedule-requests/${q.id}/decline`, {});
                        await reloadAll();
                        say('Request declined.');
                      } catch (err) {
                        fail(err);
                      }
                    }}
                  >
                    Decline
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {paying && (
        <RefundPaidDialog
          refundId={paying.id}
          amount={paying.amount}
          onClose={() => setPaying(null)}
          onDone={async (t) => {
            setPaying(null);
            await reloadAll();
            say(t);
          }}
        />
      )}
    </>
  );
}

const STATUSES = Object.entries(STATUS_LABEL);

export function Bookings() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [payment, setPayment] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const queue = useResource(['booking-queue'], () => api<{ items: QueueItem[] }>('GET', '/payments/queue'));
  const quotes = useResource(['quote-requests', 'new'], () =>
    api<{ items: QuoteRequest[] }>('GET', '/quote-requests?status=new'),
  );
  const filters = new URLSearchParams(
    Object.entries({ status, payment, from, to, q: q.trim() }).filter(([, v]) => v),
  ).toString();
  const list = useResource(['bookings', filters], () =>
    api<{ items: BookingRow[]; total: number }>('GET', `/bookings?limit=50${filters ? `&${filters}` : ''}`),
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
        <Link className="btn btn--ghost" href="/ledger">
          Payments ledger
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

      <CancelAndRefunds />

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
      <div className="a-field">
        <label htmlFor="bk-payment">Payment</label>
        <select id="bk-payment" value={payment} onChange={(e) => setPayment(e.target.value)}>
          <option value="">Any</option>
          {Object.entries(PAYMENT_STATUS_LABEL).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="a-field">
        <label htmlFor="bk-from">Event from</label>
        <input id="bk-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div className="a-field">
        <label htmlFor="bk-to">Event to</label>
        <input id="bk-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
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
                <span>
                  {STATUS_LABEL[b.status] ?? b.status} · {PAYMENT_STATUS_LABEL[b.paymentStatus]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
