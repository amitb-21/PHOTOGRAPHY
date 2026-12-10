import { formatDay, formatINR, normalizeBookingCode } from '@studio/booking-core';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { initPetals } from '../motion/petals';
import { Actions } from './Actions';
import { Documents } from './Documents';
import { Field } from './Field';
import { asError, request } from './http';
import { PayPanel } from './PayPanel';
import { Policy } from './Policy';
import type { BookingView } from './types';
import { HEADLINE, istTime, progress } from './words';
import './booking.css';

const STEPS = ['Requested', 'Payment sent', 'Confirmed'];

/** /booking/?c=CODE: where the booking is, what to pay, receipts, and how to change it. */
export function BookingPage() {
  const [code, setCode] = useState<string | null>(null);
  const [view, setView] = useState<BookingView | null>(null);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');

  useEffect(() => {
    setCode(normalizeBookingCode(new URLSearchParams(location.search).get('c') ?? ''));
  }, []);

  const load = useCallback(async () => {
    if (!code) return;
    try {
      setView(await request<BookingView>('GET', `/bookings/${encodeURIComponent(code)}`));
      setProblem('');
    } catch (e) {
      setProblem(asError(e).message);
    }
  }, [code]);
  useEffect(() => void load(), [load]);

  const done = async (text: string) => {
    await load();
    setSaid(text);
    window.scrollTo({ top: 0, behavior: 'auto' });
    // what was pressed is gone: start again from the message
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.bk-said')?.focus());
  };

  if (code === '') return <Lookup />;
  if (problem && !view)
    return (
      <section className="bk-card">
        <p className="bk-price-changed">{problem}</p>
        <button type="button" className="pill line" onClick={() => void load()}>
          Try again
        </button>
        <Lookup />
      </section>
    );
  if (!view) return <p role="status">Finding your booking…</p>;

  const at = progress(view.status);
  return (
    <div className="bk-page">
      <p role="status" className="bk-said" tabIndex={-1}>
        {said}
      </p>
      <Hero view={view} />
      {at >= 0 && (
        <ol className="bk-timeline" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s} className={i <= at ? 'is-done' : ''} aria-current={i === at ? 'step' : undefined}>
              {s}
            </li>
          ))}
        </ol>
      )}

      <Notices view={view} />
      <PayPanel view={view} onDone={done} />

      <section className="bk-card" aria-labelledby="sum-h">
        <h2 id="sum-h" className="bk-h">
          {view.packageName}
        </h2>
        <p>
          {view.dates.map(formatDay).join(', ')}
          {view.hours ? `, ${view.hours} hours a day` : ''}
        </p>
        <dl className="bk-rows">
          {view.adjustment !== 0 && (
            <>
              <div>
                <dt>Quoted</dt>
                <dd>{formatINR(view.quoteTotal)}</dd>
              </div>
              <div>
                <dt>{view.adjustment < 0 ? 'Discount' : 'Extra'}</dt>
                <dd>{formatINR(Math.abs(view.adjustment))}</dd>
              </div>
            </>
          )}
          <div>
            <dt>Total</dt>
            <dd>{formatINR(view.total)}</dd>
          </div>
          <div>
            <dt>Paid</dt>
            <dd>{formatINR(view.paid)}</dd>
          </div>
          {(view.status === 'pending_payment' || view.status === 'payment_submitted') && (
            <div>
              <dt>Advance to confirm</dt>
              <dd>{formatINR(view.advanceDue)}</dd>
            </div>
          )}
        </dl>
        <Policy tiers={view.refundPolicy} />
      </section>

      <Documents view={view} />
      <Actions view={view} onDone={done} />
    </div>
  );
}

/** The headline and the code, shown large. A confirmed booking gets the petals, once on each device. */
function Hero({ view }: { view: BookingView }) {
  const host = useRef<HTMLElement>(null);
  const confirmed = view.status === 'confirmed';
  useEffect(() => {
    if (!confirmed || !host.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const key = `petals-${view.code}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {
      /* private mode: the petals fall again next time */
    }
    initPetals(host.current);
  }, [confirmed, view.code]);
  return (
    <header ref={host} className={`bk-hero${confirmed ? ' is-confirmed' : ''}`}>
      <h2 className="bk-h">
        {HEADLINE[view.holdOver && view.status === 'pending_payment' ? 'expired' : view.status]}
      </h2>
      <p>
        {view.customer.name}, your booking code is
        <strong className="bk-code">{view.code}</strong>
      </p>
      <p className="bk-hint">Keep this page's link: it is your way back.</p>
    </header>
  );
}

function Notices({ view }: { view: BookingView }) {
  const rejected = view.payments.at(-1)?.status === 'rejected' ? view.payments.at(-1)! : null;
  const waiting = view.payments.find((p) => p.status === 'submitted');
  return (
    <>
      {view.status === 'pending_payment' && view.holdExpiresAt && !view.holdOver && (
        <p className="bk-notice">Your dates are held until {istTime(view.holdExpiresAt)} (India time).</p>
      )}
      {(view.holdOver || view.status === 'expired') && (
        <div className="bk-notice">
          <p>The hold ran out before a payment reached us, so the dates are no longer kept for you.</p>
          <a className="pill" href="/book/">
            Book again
          </a>
        </div>
      )}
      {waiting && (
        <p className="bk-notice">
          You told us you paid {formatINR(waiting.amount)}. We check it against our account and email you.
        </p>
      )}
      {rejected && view.status !== 'expired' && (
        <p className="bk-notice" role="alert">
          We could not find your last payment: {rejected.rejectedReason} Please check and send it again.
        </p>
      )}
      {view.cancellation && view.status === 'cancellation_requested' && (
        <p className="bk-notice">Your dates stay held until the studio answers your request.</p>
      )}
      {view.refunds.map((r) => (
        <p key={r.id} className="bk-notice">
          {r.status === 'refunded'
            ? `Your refund of ${formatINR(r.amount)} has been sent.`
            : `A refund of ${formatINR(r.amount)} is on its way. We email you when it is paid.`}
        </p>
      ))}
    </>
  );
}

function Lookup() {
  const [code, setCode] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const c = normalizeBookingCode(code);
    if (c) location.assign(`/booking/?c=${encodeURIComponent(c)}`);
  };
  return (
    <form className="bk-form" onSubmit={submit}>
      <Field label="Booking code" hint="It is in the email we sent you, for example AS-7K3M9QX2.">
        {(p) => (
          <input {...p} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" required />
        )}
      </Field>
      <button type="submit" className="pill">
        Find my booking
      </button>
    </form>
  );
}
