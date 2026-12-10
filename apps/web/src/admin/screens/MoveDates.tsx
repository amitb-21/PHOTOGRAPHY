import { todayIST } from '@studio/booking-core';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { Dialog, Field, useFeedback } from '../ui';
import { dayText, type Detail } from './bookingParts';

/** Which request is being answered, if any; its dates fill the boxes. */
export type MoveFrom = { requestId?: string; dates: string[] };

export function MoveDatesDialog({
  d,
  from,
  onClose,
  onDone,
}: {
  d: Detail;
  from: MoveFrom;
  onClose: () => void;
  onDone: (text: string) => Promise<void>;
}) {
  const { fail } = useFeedback();
  const current = d.days.filter((x) => x.state !== 'released').map((x) => x.date);
  const [dates, setDates] = useState(current.map((x, i) => from.dates[i] ?? x));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('POST', `/bookings/${d.id}/reschedule`, {
        days: dates.map((date) => ({ date })),
        reason,
        ...(from.requestId ? { requestId: from.requestId } : {}),
      });
      await onDone('Moved. The customer is emailed the new dates.');
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }

  return (
    <Dialog title="Move to new dates" onClose={onClose}>
      <form onSubmit={go}>
        <p className="muted">
          The price and payments stay as they are. To change the price, use “Change the price” afterwards.
        </p>
        {current.map((was, i) => (
          <Field key={was} label={`New date for ${dayText(was)}`}>
            {(p) => (
              <input
                {...p}
                type="date"
                required
                min={dates[i] === was ? undefined : todayIST()}
                value={dates[i]}
                onChange={(e) => setDates(dates.map((x, j) => (j === i ? e.target.value : x)))}
              />
            )}
          </Field>
        ))}
        <Field label="Reason (optional)">
          {(p) => <input {...p} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <div className="a-row">
          <button type="submit" className="btn" disabled={busy}>
            Move the booking
          </button>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Keep the dates
          </button>
        </div>
      </form>
    </Dialog>
  );
}
