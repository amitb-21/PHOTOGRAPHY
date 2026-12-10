import { formatDay, formatINR, todayIST } from '@studio/booking-core';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Field } from './Field';
import { asError, request } from './http';
import type { BookingView } from './types';

type Open = null | 'cancel' | 'dates';
type Done = (said: string) => Promise<void>;

/** Cancel and ask for new dates. Both need the phone used at booking: a forwarded link is not enough. */
export function Actions({ view, onDone }: { view: BookingView; onDone: Done }) {
  const [open, setOpen] = useState<Open>(null);
  const section = useRef<HTMLElement>(null);
  const was = useRef<Open>(null);
  // the button and the form take each other's place: focus follows, both ways
  useEffect(() => {
    const target = open ? 'form input, form textarea' : was.current && `[data-open="${was.current}"]`;
    if (target) section.current?.querySelector<HTMLElement>(target)?.focus();
    was.current = open;
  }, [open]);
  if (!view.canCancel && !view.canReschedule && !view.cancelBlocked) return null;
  const finish: Done = async (said) => {
    setOpen(null);
    await onDone(said);
  };
  return (
    <section className="bk-card" aria-labelledby="change-h" ref={section}>
      <h2 id="change-h" className="bk-h">
        Change this booking
      </h2>
      {view.cancelBlocked && <p className="bk-notice">{view.cancelBlocked}</p>}
      {view.reschedule && (
        <p className="bk-notice">
          You asked to move to {view.reschedule.days.map((d) => formatDay(d.date)).join(', ')}. The studio
          will get back to you.
        </p>
      )}
      {open === null && (
        <div className="bk-actions">
          {view.canReschedule && !view.reschedule && (
            <button type="button" className="pill line" data-open="dates" onClick={() => setOpen('dates')}>
              Request new dates
            </button>
          )}
          {view.canCancel && (
            <button type="button" className="pill line" data-open="cancel" onClick={() => setOpen('cancel')}>
              Request cancellation
            </button>
          )}
        </div>
      )}
      {open === 'cancel' && <Cancel view={view} onBack={() => setOpen(null)} onDone={finish} />}
      {open === 'dates' && <NewDates view={view} onBack={() => setOpen(null)} onDone={finish} />}
    </section>
  );
}

type Props = { view: BookingView; onBack: () => void; onDone: Done };

const PhoneField = ({
  view,
  value,
  onChange,
}: {
  view: BookingView;
  value: string;
  onChange: (v: string) => void;
}) => (
  <Field label="Phone number used for the booking" hint={`It ends in ${view.customer.phone.slice(-4)}.`}>
    {(p) => (
      <input {...p} type="tel" autoComplete="tel" value={value} onChange={(e) => onChange(e.target.value)} />
    )}
  </Field>
);

function Cancel({ view, onBack, onDone }: Props) {
  const [reason, setReason] = useState('');
  const [phone, setPhone] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const unpaid = view.status === 'pending_payment';

  async function send(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 3) return setProblem('Please tell us why, in a few words.');
    if (phone.trim().length < 5) return setProblem('Enter the phone number used for the booking.');
    setBusy(true);
    setProblem('');
    try {
      const r = await request<{ status: string }>('POST', `/bookings/${view.code}/cancel`, { reason, phone });
      await onDone(
        r.status === 'cancelled'
          ? 'Your booking is cancelled.'
          : 'Your request is with the studio. Your dates stay held until they answer.',
      );
    } catch (err) {
      setProblem(asError(err).message);
      setBusy(false);
    }
  }

  return (
    <form className="bk-form" onSubmit={send} noValidate aria-label="Cancel this booking">
      <p>
        {unpaid
          ? 'Nothing has been paid, so your booking is cancelled at once and the dates are released.'
          : view.refundPreview
            ? `Going by the policy, ${view.refundPreview.pct}% would be returned today: ${formatINR(view.refundPreview.amount)}. The studio decides the final amount.`
            : 'The studio will answer your request.'}
      </p>
      <Field label="Why are you cancelling?">
        {(p) => (
          <textarea
            {...p}
            rows={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <PhoneField view={view} value={phone} onChange={setPhone} />
      {problem && (
        <p className="bk-error" role="alert">
          {problem}
        </p>
      )}
      <div className="bk-actions">
        <button type="submit" className="pill" disabled={busy}>
          {busy ? 'Sending…' : unpaid ? 'Cancel my booking' : 'Send cancellation request'}
        </button>
        <button type="button" className="pill line" onClick={onBack}>
          Keep my booking
        </button>
      </div>
    </form>
  );
}

function NewDates({ view, onBack, onDone }: Props) {
  const [dates, setDates] = useState<string[]>(view.dates.map(() => ''));
  const [note, setNote] = useState('');
  const [phone, setPhone] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(e: FormEvent) {
    e.preventDefault();
    const days = dates.filter(Boolean).map((date) => ({ date }));
    if (!days.length) return setProblem('Choose at least one new date.');
    if (phone.trim().length < 5) return setProblem('Enter the phone number used for the booking.');
    setBusy(true);
    setProblem('');
    try {
      await request('POST', `/bookings/${view.code}/reschedule-requests`, { days, note, phone });
      await onDone('Your request is with the studio. Your current dates stay as they are until they answer.');
    } catch (err) {
      setProblem(asError(err).message);
      setBusy(false);
    }
  }

  return (
    <form className="bk-form" onSubmit={send} noValidate aria-label="Request new dates">
      {dates.map((value, i) => (
        <Field key={view.dates[i]} label={`New date instead of ${formatDay(view.dates[i]!)}`}>
          {(p) => (
            <input
              {...p}
              type="date"
              min={todayIST()}
              value={value}
              onChange={(e) => setDates(dates.map((d, n) => (n === i ? e.target.value : d)))}
            />
          )}
        </Field>
      ))}
      <Field label="A note for the studio (optional)">
        {(p) => (
          <textarea {...p} rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        )}
      </Field>
      <PhoneField view={view} value={phone} onChange={setPhone} />
      {problem && (
        <p className="bk-error" role="alert">
          {problem}
        </p>
      )}
      <div className="bk-actions">
        <button type="submit" className="pill" disabled={busy}>
          {busy ? 'Sending…' : 'Send the request'}
        </button>
        <button type="button" className="pill line" onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  );
}
