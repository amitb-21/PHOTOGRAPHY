import { formatDay, formatINR } from '@studio/booking-core';
import { customerInput, type PublicPackages } from '@studio/shared';
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { Estimator } from '../estimator/Estimator';
import { SELECTION_KEY, type Selection } from '../estimator/types';
import { Field, focusInvalid } from './Field';
import { asError, request, type BookingError } from './http';
import { Policy } from './Policy';
import { QuoteForm } from './QuoteForm';
import { Turnstile } from './Turnstile';
import { METHOD_WORDS, type Created, type PaymentOptions } from './types';
import { fieldErrors } from './words';
import './booking.css';

type Step = 'choose' | 'details' | 'quote';

function stored(): Selection | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SELECTION_KEY) ?? 'null') as Selection | null;
    return s?.packageId && s.days?.length && s.estimate ? s : null;
  } catch {
    return null;
  }
}
function keep(s: Selection | null) {
  try {
    if (s) sessionStorage.setItem(SELECTION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(SELECTION_KEY);
  } catch {
    /* private mode: the choice lives in this page only */
  }
}

/** /book: choose (the estimator), then your details and how to pay. The instructions are on the booking page. */
export function Book({ data }: { data: PublicPackages }) {
  const [step, setStep] = useState<Step>('choose');
  const [selection, setSelection] = useState<Selection | null>(null);
  // held here, so going back to change a date does not wipe what was typed
  const [form, setForm] = useState({ name: '', phone: '', email: '' });

  // The step is in the address (?step=details, ?quote=1), so the Back button goes back one step.
  useEffect(() => {
    const read = () => {
      const q = new URLSearchParams(location.search);
      const s = stored();
      if (q.get('quote')) setStep('quote');
      else if (q.get('step') === 'details' && s) {
        setSelection(s);
        setStep('details');
      } else setStep('choose');
    };
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);

  const go = (next: Step) => {
    const q = new URLSearchParams(location.search);
    q.delete('step');
    q.delete('quote');
    if (next === 'details') q.set('step', 'details');
    if (next === 'quote') q.set('quote', '1');
    const s = q.toString();
    history.pushState(null, '', location.pathname + (s ? `?${s}` : ''));
    setStep(next);
    window.scrollTo({ top: 0 });
  };

  if (step === 'quote') return <QuoteForm onBack={() => go('choose')} />;
  if (step === 'details' && selection)
    return (
      <Details
        data={data}
        selection={selection}
        form={form}
        setForm={setForm}
        onBack={() => go('choose')}
        onQuote={() => go('quote')}
      />
    );
  return (
    <>
      <p className="bk-aside">
        Something different, or far away?{' '}
        <button type="button" className="bk-link" onClick={() => go('quote')}>
          Request a custom quote
        </button>
      </p>
      <Estimator
        data={data}
        onContinue={(s) => {
          // travel that the studio quotes by hand cannot be booked at a fixed price
          if (s.estimate.travelQuoted) return go('quote');
          keep(s);
          setSelection(s);
          go('details');
        }}
      />
    </>
  );
}

type Who = { name: string; phone: string; email: string };

function Details({
  data,
  selection,
  form,
  setForm,
  onBack,
  onQuote,
}: {
  data: PublicPackages;
  selection: Selection;
  form: Who;
  setForm: Dispatch<SetStateAction<Who>>;
  onBack: () => void;
  onQuote: () => void;
}) {
  const [method, setMethod] = useState('');
  const [options, setOptions] = useState<PaymentOptions | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<Pick<BookingError, 'code' | 'message'> | null>(null);
  const [price, setPrice] = useState(selection.estimate);
  const [changedFrom, setChangedFrom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [round, setRound] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const pkg = data.packages.find((p) => p.id === selection.packageId);

  useEffect(() => {
    heading.current?.focus();
    request<PaymentOptions>('GET', '/payment-options')
      .then((o) => {
        setOptions(o);
        setMethod(o.methods[0] ?? '');
      })
      .catch((e) => setProblem(asError(e)));
  }, []);

  async function book(quote: Selection['estimate']) {
    setProblem(null);
    const parsed = customerInput.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return void focusInvalid();
    }
    setErrors({});
    if (!token)
      return setProblem({ code: '', message: 'One moment: we are still checking you are not a robot.' });
    setBusy(true);
    try {
      const made = await request<Created>('POST', '/bookings', {
        packageId: selection.packageId,
        days: selection.days,
        hours: selection.hours,
        addons: selection.addons,
        travelZone: selection.travelZone,
        customer: form,
        method,
        priceVersion: quote.priceVersion,
        expectedTotal: quote.total,
        turnstileToken: token,
      });
      keep(null);
      location.assign(`/booking/?c=${encodeURIComponent(made.code)}`);
    } catch (e) {
      const err = asError(e);
      setRound((n) => n + 1);
      setBusy(false);
      if (err.code === 'BOOKINGS_PRICE_CHANGED') {
        setChangedFrom(quote.total);
        setPrice({ ...quote, ...(err.extra as { total: number; advanceDue: number; priceVersion: number }) });
        return;
      }
      setProblem(err);
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void book(price);
  };
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="bk-two">
      <form className="bk-form" onSubmit={submit} noValidate aria-labelledby="details-h">
        <h2 id="details-h" className="bk-h" tabIndex={-1} ref={heading}>
          Your details
        </h2>
        <Field label="Your name" error={errors.name}>
          {(p) => (
            <input {...p} value={form.name} onChange={set('name')} autoComplete="name" maxLength={80} />
          )}
        </Field>
        <Field
          label="Phone"
          hint="You will need this number to change or cancel the booking."
          error={errors.phone}
        >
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
        <Field label="Email" hint="Your booking link and receipts are sent here." error={errors.email}>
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

        <fieldset className="bk-methods">
          <legend>How will you pay the advance?</legend>
          {options?.methods.map((m) => (
            <label key={m}>
              <input
                type="radio"
                name="method"
                value={m}
                checked={method === m}
                onChange={() => setMethod(m)}
              />
              <span>{METHOD_WORDS[m] ?? m}</span>
              <small>Dates held for {options.holdHours[m]} hours</small>
            </label>
          ))}
          {options && options.methods.length === 0 && (
            <p className="bk-error">
              Online booking is not open yet. <a href="/contact/">Ask us directly</a>.
            </p>
          )}
        </fieldset>

        {options && <Policy tiers={options.refundPolicy} />}
        <Turnstile onToken={setToken} round={round} />

        {changedFrom !== null && (
          <div className="bk-notice" role="alert">
            <p className="bk-price-changed">
              Price updated from {formatINR(changedFrom)} to {formatINR(price.total)}.
            </p>
            <p>The advance is now {formatINR(price.advanceDue)}.</p>
            <div className="bk-actions">
              <button
                type="button"
                className="pill"
                disabled={busy}
                onClick={() => {
                  setChangedFrom(null);
                  void book(price);
                }}
              >
                Confirm the new price
              </button>
              <button type="button" className="pill line" onClick={onBack}>
                Back
              </button>
            </div>
          </div>
        )}
        {problem && (
          <div className="bk-notice" role="alert">
            <p>{problem.message}</p>
            {problem.code === 'BOOKINGS_SLOT_TAKEN' && (
              <button type="button" className="pill line" onClick={onBack}>
                Choose other dates
              </button>
            )}
            {problem.code === 'BOOKINGS_QUOTE_NEEDED' && (
              <button type="button" className="pill line" onClick={onQuote}>
                Request a custom quote
              </button>
            )}
          </div>
        )}
        {changedFrom === null && (
          <div className="bk-actions">
            <button type="submit" className="pill" disabled={busy || !method}>
              {busy ? 'Holding your dates…' : 'Hold my dates'}
            </button>
            <button type="button" className="pill line" onClick={onBack}>
              Back
            </button>
          </div>
        )}
      </form>

      <aside className="bk-card bk-summary" aria-label="What you are booking">
        <h3>{pkg?.name ?? 'Your package'}</h3>
        <ul>
          {selection.days.map((d) => (
            <li key={d.date}>
              {formatDay(d.date)}
              {d.label ? `, ${d.label}` : ''}
            </li>
          ))}
        </ul>
        <p>{selection.hours} hours a day</p>
        <p className="bk-total">{formatINR(price.total)}</p>
        <p>
          Advance now: <b>{formatINR(price.advanceDue)}</b>
        </p>
      </aside>
    </div>
  );
}
