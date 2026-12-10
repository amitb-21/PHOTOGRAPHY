import { todayIST } from '@studio/booking-core';
import { enquiryBody } from '@studio/shared';
import { useCallback, useState, type FormEvent } from 'react';
import './booking.css';
import { Field, focusInvalid } from './Field';
import { asError, request } from './http';
import { Turnstile } from './Turnstile';
import { fieldErrors } from './words';

const EMPTY = {
  name: '',
  phone: '',
  email: '',
  eventType: '',
  date: '',
  venue: '',
  budget: '',
  message: '',
};

/** The contact page's message to the studio. Nothing is held and no price is given here. */
export function EnquiryForm() {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [token, setToken] = useState('');
  const [round, setRound] = useState(0);
  // the robot check is only fetched once someone starts writing
  const [started, setStarted] = useState(false);
  const arrive = useCallback((h: HTMLHeadingElement | null) => h?.focus({ preventScroll: true }), []);

  const input = (k: keyof typeof EMPTY) => ({
    value: form[k],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value })),
  });

  async function send(e: FormEvent) {
    e.preventDefault();
    setStarted(true);
    setProblem('');
    const body = { ...form, turnstileToken: token || 'pending' };
    const parsed = enquiryBody.safeParse(body);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return void focusInvalid();
    }
    setErrors({});
    if (!token) return setProblem('One moment: we are still checking you are not a robot.');
    setBusy(true);
    try {
      await request('POST', '/enquiries', body);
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
          Your message is with us
        </h2>
        <p>We will get back to you soon.</p>
      </section>
    );

  return (
    <form
      className="bk-form"
      onSubmit={send}
      onFocus={() => setStarted(true)}
      noValidate
      aria-labelledby="enquiry-h"
    >
      <h2 id="enquiry-h" className="bk-h">
        Send us a message
      </h2>
      <p className="bk-hint">Only your name, phone and the kind of event are needed.</p>
      <Field label="Your name" error={errors.name}>
        {(p) => <input {...p} {...input('name')} autoComplete="name" maxLength={80} />}
      </Field>
      <Field label="Phone" error={errors.phone}>
        {(p) => <input {...p} {...input('phone')} type="tel" autoComplete="tel" maxLength={30} />}
      </Field>
      <Field label="Email (optional)" error={errors.email}>
        {(p) => <input {...p} {...input('email')} type="email" autoComplete="email" maxLength={200} />}
      </Field>
      <Field label="What is the event?" error={errors.eventType}>
        {(p) => <input {...p} {...input('eventType')} maxLength={60} />}
      </Field>
      <Field label="Date, if you know it" error={errors.date}>
        {(p) => <input {...p} {...input('date')} type="date" min={todayIST()} />}
      </Field>
      <Field label="City or venue" error={errors.venue}>
        {(p) => <input {...p} {...input('venue')} maxLength={200} />}
      </Field>
      <Field label="Budget range" error={errors.budget}>
        {(p) => <input {...p} {...input('budget')} maxLength={80} />}
      </Field>
      <Field label="Your message" error={errors.message}>
        {(p) => <textarea {...p} {...input('message')} rows={4} maxLength={2000} />}
      </Field>
      {started && <Turnstile onToken={setToken} round={round} />}
      {problem && (
        <p className="bk-error" role="alert">
          {problem}
        </p>
      )}
      <div className="bk-actions">
        <button type="submit" className="pill" disabled={busy}>
          {busy ? 'Sending…' : 'Send message'}
        </button>
      </div>
    </form>
  );
}
