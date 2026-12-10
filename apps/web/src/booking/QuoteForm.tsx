import { formatDay, todayIST } from '@studio/booking-core';
import { quoteRequestBody } from '@studio/shared';
import { useCallback, useState, type FormEvent } from 'react';
import { Field, focusInvalid } from './Field';
import { asError, request } from './http';
import { Turnstile } from './Turnstile';
import { fieldErrors } from './words';

/** "Request a custom quote": nothing is held and nothing is paid. The studio answers. */
export function QuoteForm({ onBack }: { onBack?: () => void }) {
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    eventType: '',
    location: '',
    notes: '',
  });
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState('');
  const [round, setRound] = useState(0);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const withDate = () => (date && !dates.includes(date) ? [...dates, date].sort() : dates).slice(0, 10);

  // the form, and later the thank-you, replace what was on screen: focus follows to the new heading
  const arrive = useCallback((h: HTMLHeadingElement | null) => h?.focus({ preventScroll: true }), []);

  async function send(e: FormEvent) {
    e.preventDefault();
    setProblem('');
    const body = { ...form, dates: withDate(), turnstileToken: token || 'pending' };
    const parsed = quoteRequestBody.safeParse(body);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return void focusInvalid();
    }
    setErrors({});
    if (!token) return setProblem('One moment: we are still checking you are not a robot.');
    setBusy(true);
    try {
      await request('POST', '/quote-requests', body);
      setSent(true);
    } catch (err) {
      setProblem(asError(err).message);
      setRound((n) => n + 1);
      setBusy(false);
    }
  }

  if (sent)
    return (
      <section className="bk-card">
        <h2 className="bk-h" tabIndex={-1} ref={arrive}>
          Your request is with us
        </h2>
        <p>We will get back to you with a price. Nothing has been held or paid yet.</p>
        <a className="pill line" href="/portfolio/">
          See our work meanwhile
        </a>
      </section>
    );

  return (
    <form className="bk-form" onSubmit={send} noValidate aria-labelledby="quote-h">
      <h2 id="quote-h" className="bk-h" tabIndex={-1} ref={arrive}>
        Request a custom quote
      </h2>
      <p className="bk-hint">Tell us about your day. No dates are held and nothing is paid.</p>
      <Field label="What is the event?" error={errors.eventType}>
        {(p) => <input {...p} value={form.eventType} onChange={set('eventType')} maxLength={60} />}
      </Field>
      <Field label="Dates, if you know them" error={errors.dates}>
        {(p) => (
          <span className="bk-inline">
            <input
              {...p}
              type="date"
              min={todayIST()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <button
              type="button"
              className="pill line small"
              disabled={!date}
              onClick={() => {
                setDates(withDate());
                setDate('');
              }}
            >
              Add date
            </button>
          </span>
        )}
      </Field>
      {dates.length > 0 && (
        <ul className="bk-tags" aria-label="Chosen dates">
          {dates.map((d) => (
            <li key={d}>
              {formatDay(d)}
              <button
                type="button"
                aria-label={`Remove ${formatDay(d)}`}
                onClick={() => setDates(dates.filter((x) => x !== d))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field label="Where is it?" error={errors.location}>
        {(p) => <input {...p} value={form.location} onChange={set('location')} maxLength={200} />}
      </Field>
      <Field label="Anything we should know" error={errors.notes}>
        {(p) => <textarea {...p} rows={4} value={form.notes} onChange={set('notes')} maxLength={2000} />}
      </Field>
      <Field label="Your name" error={errors.name}>
        {(p) => <input {...p} value={form.name} onChange={set('name')} autoComplete="name" maxLength={80} />}
      </Field>
      <Field label="Phone" error={errors.phone}>
        {(p) => (
          <input
            {...p}
            type="tel"
            value={form.phone}
            onChange={set('phone')}
            autoComplete="tel"
            maxLength={30}
          />
        )}
      </Field>
      <Field label="Email" error={errors.email}>
        {(p) => (
          <input
            {...p}
            type="email"
            value={form.email}
            onChange={set('email')}
            autoComplete="email"
            maxLength={200}
          />
        )}
      </Field>
      <Turnstile onToken={setToken} round={round} />
      {problem && (
        <p className="bk-error" role="alert">
          {problem}
        </p>
      )}
      <div className="bk-actions">
        <button type="submit" className="pill" disabled={busy}>
          {busy ? 'Sending…' : 'Send my request'}
        </button>
        {onBack && (
          <button type="button" className="pill line" onClick={onBack}>
            Back
          </button>
        )}
      </div>
    </form>
  );
}
