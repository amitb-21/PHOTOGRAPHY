import { financialYearOf, formatINR, todayIST } from '@studio/booking-core';
import { useState } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { addMonths, monthName } from '../lib/months';
import { useResource } from '../queries';
import { Loading, Title, useFeedback } from '../ui';
import { dayText, type RefundRow } from './bookingParts';
import { RefundPaidDialog } from './CancelDialogs';
import { GalleryAlerts } from './GalleryAlerts';
import { LockedGalleries } from './GalleryLocks';
import { RevenueChart } from './RevenueChart';
import type { Summary } from './summary';

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

function NeedsYou({ s }: { s: Summary }) {
  const items = [
    s.waiting.count > 0 && {
      href: '/bookings',
      title: `${many(s.waiting.count, 'payment')} to check`,
      note: formatINR(s.waiting.amount),
    },
    s.requests.cancellations > 0 && {
      href: '/bookings',
      title: many(s.requests.cancellations, 'cancellation request'),
    },
    s.requests.reschedules > 0 && {
      href: '/bookings',
      title: many(s.requests.reschedules, 'request for new dates', 'requests for new dates'),
    },
    s.requests.quotes > 0 && { href: '/quotes', title: many(s.requests.quotes, 'new quote request') },
    s.requests.enquiries > 0 && {
      href: '/enquiries',
      title: many(s.requests.enquiries, 'new enquiry', 'new enquiries'),
    },
  ].filter((x): x is { href: string; title: string; note?: string } => !!x);
  return (
    <>
      <h2 className="a-subtitle">Waiting for you</h2>
      {items.length === 0 ? (
        <p className="muted">Nothing is waiting for you.</p>
      ) : (
        <ul className="a-list" aria-label="Waiting for you">
          {items.map((i) => (
            <li key={i.title}>
              <Link className="a-item" href={i.href}>
                <strong>{i.title}</strong>
                {i.note && <span className="muted">{i.note}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Refunds({ onPaid }: { onPaid: () => Promise<void> }) {
  const { say } = useFeedback();
  const refunds = useResource(['refunds', 'all'], () => api<{ items: RefundRow[] }>('GET', '/refunds'));
  const [paying, setPaying] = useState<RefundRow | null>(null);
  const [all, setAll] = useState(false);
  if (!refunds.data) return <Loading error={refunds.error} onRetry={refunds.reload} />;
  // what is still owed first, then what was paid, newest first
  const rows = [...refunds.data.items].sort(
    (a, b) => Number(a.status !== 'pending') - Number(b.status !== 'pending'),
  );
  if (rows.length === 0) return <p className="muted">No refunds yet.</p>;
  return (
    <>
      <ul className="a-list" aria-label="Refunds">
        {rows.slice(0, all ? rows.length : 5).map((r) => (
          <li key={r.id} className="a-item">
            <strong>
              {r.customerName} · {formatINR(r.amount)}
            </strong>
            <Link className="a-cal-line" href={`/bookings/${r.bookingId}`}>
              {r.code}
            </Link>
            {r.status === 'pending' ? (
              <button type="button" className="btn btn--ghost" onClick={() => setPaying(r)}>
                Mark as refunded
              </button>
            ) : (
              <span className="muted">
                Paid back{r.refundedAt ? ` on ${dayText(r.refundedAt.slice(0, 10))}` : ''}
                {r.number ? ` · ${r.number}` : ''}
              </span>
            )}
          </li>
        ))}
      </ul>
      {rows.length > 5 && (
        <button type="button" className="btn btn--ghost" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
      {paying && (
        <RefundPaidDialog
          refundId={paying.id}
          amount={paying.amount}
          onClose={() => setPaying(null)}
          onDone={async (t) => {
            setPaying(null);
            await Promise.all([refunds.reload(), onPaid()]);
            say(t);
          }}
        />
      )}
    </>
  );
}

export function Dashboard() {
  const today = todayIST();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, setYear] = useState(financialYearOf(today));
  const summary = useResource(['summary', month], () => api<Summary>('GET', `/summary?month=${month}`));
  const s = summary.data;

  return (
    <>
      <Title>Home</Title>
      <LockedGalleries />
      <GalleryAlerts />

      <div className="a-monthbar">
        <button
          type="button"
          className="btn btn--ghost"
          aria-label="Previous month"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          ‹
        </button>
        <h2 aria-live="polite">{monthName(month)}</h2>
        <button
          type="button"
          className="btn btn--ghost"
          aria-label="Next month"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          ›
        </button>
      </div>

      {!s ? (
        <Loading error={summary.error} onRetry={summary.reload} />
      ) : (
        <>
          <dl className="a-stats">
            <div>
              <dt>Events</dt>
              <dd>{s.events.bookings}</dd>
              <dd className="muted">{many(s.events.days, 'shoot day')}</dd>
            </div>
            <div>
              <dt>Booking value</dt>
              <dd>{formatINR(s.bookingValue)}</dd>
              <dd className="muted">events starting this month</dd>
            </div>
            <div>
              <dt>Received</dt>
              <dd>{formatINR(s.received)}</dd>
              <dd className="muted">money that came in this month</dd>
            </div>
            <div>
              <dt>Balance due</dt>
              <dd>{formatINR(s.balanceDue)}</dd>
              <dd className="muted">events starting this month</dd>
            </div>
            <div>
              <dt>Waiting to be checked</dt>
              <dd>{formatINR(s.waiting.amount)}</dd>
              <dd className="muted">{many(s.waiting.count, 'payment')}, all months</dd>
            </div>
            <div>
              <dt>Refunds you owe</dt>
              <dd>{formatINR(s.refundsOwed.amount)}</dd>
              <dd className="muted">{many(s.refundsOwed.count, 'refund')}, all months</dd>
            </div>
          </dl>

          <NeedsYou s={s} />

          <h2 className="a-subtitle">Teams in {monthName(month)}</h2>
          {s.teams.length === 0 ? (
            <p className="muted">No booked events start this month.</p>
          ) : (
            <ul className="a-list" aria-label="Teams">
              {s.teams.map((t) => (
                <li key={t.teamId ?? 'none'} className="a-item">
                  <strong>
                    {t.name ?? 'No team yet'}
                    {t.tierName ? ` · ${t.tierName}` : ''}
                  </strong>
                  <span className="muted">
                    {many(t.days, 'shoot day')} · value {formatINR(t.value)} · balance {formatINR(t.balance)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <h2 className="a-subtitle">Coming up</h2>
          {s.upcoming.length === 0 ? (
            <p className="muted">No confirmed events ahead.</p>
          ) : (
            <ul className="a-list" aria-label="Coming up">
              {s.upcoming.map((u) => (
                <li key={`${u.bookingId}-${u.date}`}>
                  <Link className="a-item" href={`/bookings/${u.bookingId}`}>
                    <strong>
                      {dayText(u.date)} · {u.customerName}
                    </strong>
                    <span className="muted">
                      {u.code} · {u.packageName} · {u.teamName ?? 'No team yet'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <RevenueChart year={year} onYear={setYear} />

      <h2 className="a-subtitle">Refunds</h2>
      <Refunds onPaid={summary.reload} />
    </>
  );
}
