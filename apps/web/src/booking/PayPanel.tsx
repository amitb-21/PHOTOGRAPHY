import { formatINR } from '@studio/booking-core';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Field } from './Field';
import { asError, request } from './http';
import type { BookingView } from './types';

/** The QR is made in the browser, and its code is fetched only when a UPI payment is on screen. */
function Qr({ text }: { text: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let on = true;
    void import('uqr').then(({ renderSVG }) => on && setSvg(renderSVG(text, { border: 2 })));
    return () => {
      on = false;
    };
  }, [text]);
  return (
    <div
      className="bk-qr"
      role="img"
      aria-label="UPI QR code. Scan it with any UPI app, or use the details below."
      // an SVG drawn here from the studio's own payment link, never from anything a visitor typed
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function Copy({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <button
        type="button"
        className="bk-copy"
        aria-label={done ? `Copied ${label}` : `Copy ${label}`}
        onClick={() =>
          void navigator.clipboard?.writeText(value).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          })
        }
      >
        {done ? 'Copied' : 'Copy'}
      </button>
      <span role="status" className="bk-sr">
        {done ? `${label} copied` : ''}
      </span>
    </>
  );
}

/** How to pay what is due now, and "I have paid": the reference, and optionally a screenshot. */
export function PayPanel({ view, onDone }: { view: BookingView; onDone: (said: string) => Promise<void> }) {
  const { instructions, next, code } = view;
  const [utr, setUtr] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  // the advance is asked for straight away; the balance waits behind a button until the customer wants to pay it
  const [open, setOpen] = useState(false);
  const arrive = useCallback((h: HTMLHeadingElement | null) => h?.focus({ preventScroll: true }), []);
  if (!instructions || next.kind === 'none') return null;

  async function send(e: FormEvent) {
    e.preventDefault();
    setProblem('');
    if (!utr.trim()) return setProblem('Type the reference number your payment app shows.');
    if (file && file.size > 5 * 1024 * 1024) return setProblem('The picture must be 5 MB or smaller.');
    setBusy(true);
    try {
      const made = await request<{ paymentId: string }>('POST', `/bookings/${code}/payments`, { utr });
      let said = 'Thank you. We will check the payment and email you.';
      if (file) {
        // the payment is already recorded: a picture that fails to upload must not look like a failed payment
        const ok = await fetch(`/api/bookings/${code}/payments/${made.paymentId}/screenshot`, {
          method: 'PUT',
          body: file,
        }).then(
          (r) => r.ok,
          () => false,
        );
        if (!ok)
          said = 'Your reference is with us, but the picture did not upload. We will check the payment.';
      }
      await onDone(said);
    } catch (err) {
      setProblem(asError(err).message);
      setBusy(false);
    }
  }

  if (next.kind === 'balance' && !open)
    return (
      <section className="bk-card" aria-labelledby="pay-h">
        <h2 id="pay-h" className="bk-h">
          Balance {formatINR(next.amount)}
        </h2>
        <p>Your booking is confirmed. Pay the balance whenever you are ready.</p>
        <button type="button" className="pill line" onClick={() => setOpen(true)}>
          Pay balance
        </button>
      </section>
    );

  return (
    <section className="bk-card" aria-labelledby="pay-h">
      <h2
        id="pay-h"
        className="bk-h"
        tabIndex={-1}
        // opened by "Pay balance", which is gone now: focus moves to what it opened
        ref={open ? arrive : undefined}
      >
        Pay {formatINR(next.amount)}
        {next.kind === 'balance' ? ' (balance)' : ' to confirm'}
      </h2>
      <p>{instructions.title}</p>
      {instructions.link?.startsWith('upi:') && (
        <div className="bk-upi">
          <Qr text={instructions.link} />
          <a className="pill bk-upi-app" href={instructions.link}>
            Pay with a UPI app
          </a>
        </div>
      )}
      <dl className="bk-rows">
        {instructions.lines.map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            <dd>
              {l.value} <Copy value={l.value} label={l.label} />
            </dd>
          </div>
        ))}
      </dl>
      {view.method === 'cash' ? (
        <p className="bk-hint">Bring the amount to the studio. We record it and your receipt appears here.</p>
      ) : (
        <form className="bk-form" onSubmit={send} noValidate>
          <Field
            label="Transaction reference (UTR)"
            hint="After paying, your app shows a reference number. We check it against our account."
            error={problem}
          >
            {(p) => (
              <input
                {...p}
                value={utr}
                onChange={(e) => setUtr(e.target.value)}
                maxLength={40}
                autoComplete="off"
              />
            )}
          </Field>
          <Field label="Screenshot of the payment (optional)">
            {(p) => (
              <input
                {...p}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            )}
          </Field>
          <button type="submit" className="pill" disabled={busy}>
            {busy ? 'Sending…' : 'I have paid'}
          </button>
        </form>
      )}
    </section>
  );
}
