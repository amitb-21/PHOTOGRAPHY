import { useState } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Loading, Title, useFeedback } from '../ui';
import { dayText, whatsappLink, type QuoteRequest } from './bookingParts';

const FILTERS = [
  ['new', 'New'],
  ['booked', 'Booked'],
  ['declined', 'Declined'],
] as const;

export function QuoteRequests() {
  const { say, fail, confirm } = useFeedback();
  const [status, setStatus] = useState<(typeof FILTERS)[number][0]>('new');
  const { data, error, reload } = useResource(['quote-requests', status], () =>
    api<{ items: QuoteRequest[] }>('GET', `/quote-requests?status=${status}`),
  );

  async function decline(q: QuoteRequest) {
    const yes = await confirm({
      title: `Decline the request from ${q.name}?`,
      body: 'It moves to Declined. The customer is not emailed.',
      action: 'Decline',
    });
    if (!yes) return;
    try {
      await api('POST', `/quote-requests/${q.id}/decline`);
      await reload();
      say('Declined.');
    } catch (err) {
      fail(err);
    }
  }

  return (
    <>
      <Title>Quote requests</Title>
      <p className="muted">
        <Link href="/bookings">← Bookings</Link>
      </p>
      <div className="a-row" role="group" aria-label="Show">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="a-small"
            aria-pressed={status === id}
            onClick={() => setStatus(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.items.length === 0 ? (
        <p className="muted">Nothing here.</p>
      ) : (
        <ul className="a-list" aria-label="Quote requests">
          {data.items.map((q) => (
            <li key={q.id} className="a-panel">
              <p>
                <strong>{q.name}</strong> · {q.eventType}
              </p>
              <p>
                <a href={`tel:${q.phone}`}>{q.phone}</a> · <a href={`mailto:${q.email}`}>{q.email}</a>
              </p>
              {q.dates.length > 0 && <p>Dates: {q.dates.map(dayText).join(', ')}</p>}
              {q.location && <p>Place: {q.location}</p>}
              {q.notes && <p>{q.notes}</p>}
              <p className="muted">Sent {new Date(q.createdAt).toLocaleString('en-IN')}</p>
              <div className="a-row">
                {q.status === 'new' && (
                  <>
                    <Link className="btn" href={`/bookings/new?quote=${q.id}`}>
                      Make a booking
                    </Link>
                    <a
                      className="btn btn--ghost"
                      href={whatsappLink(
                        q.phone,
                        `Hello ${q.name}, thank you for your enquiry about your ${q.eventType}.`,
                      )}
                      target="_blank"
                      rel="noopener"
                    >
                      WhatsApp
                    </a>
                    <button type="button" className="btn btn--ghost" onClick={() => decline(q)}>
                      Decline
                    </button>
                  </>
                )}
                {q.status === 'booked' && q.bookingId && (
                  <Link className="btn btn--ghost" href={`/bookings/${q.bookingId}`}>
                    Open the booking
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
