import { ENQUIRY_STATUSES, type EnquiryStatus } from '@studio/shared';
import { useState } from 'react';
import { api } from '../api';
import { useResource } from '../queries';
import { Loading, Title, useFeedback } from '../ui';
import { dayText, whatsappLink } from './bookingParts';

interface Enquiry {
  id: string;
  name: string;
  phone: string;
  email: string;
  eventType: string;
  date: string;
  venue: string;
  budget: string;
  message: string;
  status: EnquiryStatus;
  createdAt: string;
}

const LABEL: Record<EnquiryStatus, string> = { new: 'New', contacted: 'Contacted', converted: 'Converted' };

export function Enquiries() {
  const { say, fail } = useFeedback();
  const [status, setStatus] = useState('');
  const list = useResource(['enquiries', status], () =>
    api<{ items: Enquiry[] }>('GET', `/enquiries${status ? `?status=${status}` : ''}`),
  );
  return (
    <>
      <Title>Enquiries</Title>
      <div className="a-field">
        <label htmlFor="enq-status">Show</label>
        <select id="enq-status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All enquiries</option>
          {ENQUIRY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      {!list.data ? (
        <Loading error={list.error} onRetry={list.reload} />
      ) : list.data.items.length === 0 ? (
        <p className="muted">No enquiries here. Messages from the contact page appear in this list.</p>
      ) : (
        <ul className="a-list" aria-label="Enquiries">
          {list.data.items.map((e) => (
            <li key={e.id} className="a-item">
              <strong>
                {e.name} · {e.eventType}
              </strong>
              <span className="muted">
                {[e.date && dayText(e.date), e.venue, e.budget].filter(Boolean).join(' · ')}
              </span>
              {e.message && <span>{e.message}</span>}
              <span className="a-row">
                <a className="btn btn--ghost" href={`tel:${e.phone.replace(/[^\d+]/g, '')}`}>
                  Call {e.phone}
                </a>
                <a
                  className="btn btn--ghost"
                  href={whatsappLink(e.phone, `Hello ${e.name}, thank you for writing to us.`)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  WhatsApp
                </a>
                {e.email && (
                  <a className="btn btn--ghost" href={`mailto:${e.email}`}>
                    Email
                  </a>
                )}
              </span>
              <label className="a-field">
                <span>Status of {e.name}</span>
                <select
                  value={e.status}
                  onChange={async (ev) => {
                    try {
                      await api('PATCH', `/enquiries/${e.id}`, { status: ev.target.value });
                      say('Saved.');
                    } catch (err) {
                      fail(err);
                    }
                    await list.reload();
                  }}
                >
                  {ENQUIRY_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
