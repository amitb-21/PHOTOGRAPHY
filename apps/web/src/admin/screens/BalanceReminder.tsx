import { formatINR } from '@studio/booking-core';
import { useState } from 'react';
import { api } from '../api';
import { useFeedback } from '../ui';
import { bookingLink, whatsappLink, type Detail } from './bookingParts';

/** Shown while a confirmed or finished booking still owes money. Nothing is sent until a button is pressed. */
export function BalanceReminder({ d }: { d: Detail }) {
  const { say, fail } = useFeedback();
  const [busy, setBusy] = useState(false);
  const balance = d.total - d.paid;
  if (!['confirmed', 'completed'].includes(d.status) || balance <= 0) return null;
  const waiting = d.payments.some((p) => p.status === 'submitted');
  const message =
    `Hello ${d.customer.name}, the balance for your booking ${d.code} is ${formatINR(balance)}. ` +
    `You can pay and send us the reference here: ${bookingLink(d.code)}`;
  return (
    <>
      <h2 className="a-subtitle">Balance due: {formatINR(balance)}</h2>
      {waiting ? (
        <p className="muted">
          A payment is waiting for you to check, so there is nothing to remind about yet.
        </p>
      ) : (
        <div className="a-row">
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api('POST', `/bookings/${d.id}/balance-reminder`);
                say(`Reminder on its way to ${d.customer.email}.`);
              } catch (err) {
                fail(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            Email a balance reminder
          </button>
          <a
            className="btn btn--ghost"
            href={whatsappLink(d.customer.phone, message)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Remind on WhatsApp
          </a>
        </div>
      )}
    </>
  );
}
