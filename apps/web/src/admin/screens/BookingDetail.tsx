import { formatINR, todayIST, billRows } from '@studio/booking-core';
import { useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Dialog, Field, Loading, Title, useFeedback } from '../ui';
import { toPaise, toRupeeText } from './catalog';
import { GallerySection } from './GallerySection';
import { CancelDialog, RefundPaidDialog } from './CancelDialogs';
import { AdminDocuments } from './AdminDocuments';
import { DayTeams } from './DayTeams';
import { BalanceReminder } from './BalanceReminder';
import { MoveDatesDialog, type MoveFrom } from './MoveDates';
import {
  bookingLink,
  dayText,
  METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  STATUS_LABEL,
  waitedText,
  whatsappLink,
  type Detail,
} from './bookingParts';

type Pay = Detail['payments'][number];
type Which =
  | null
  | 'cash'
  | 'price'
  | 'advance'
  | 'cancel'
  | 'complete'
  | { move: MoveFrom }
  | { refund: Detail['refunds'][number] }
  | { verify: Pay }
  | { reject: Pay };

export function BookingDetail({ id }: { id: string }) {
  const { say, fail } = useFeedback();
  const {
    data: d,
    error,
    reload,
  } = useResource(['booking', id], () => api<Detail>('GET', `/bookings/${id}`));
  const [open, setOpen] = useState<Which>(null);

  if (!d) return <Loading error={error} onRetry={reload} />;
  const link = bookingLink(d.code);
  const waiting = d.payments.filter((p) => p.status === 'submitted');
  const canMoney = ['pending_payment', 'payment_submitted', 'confirmed', 'completed'].includes(d.status);
  const canAdjust = !['cancelled', 'expired', 'cancellation_requested'].includes(d.status);
  const canAdvance = ['pending_payment', 'payment_submitted', 'confirmed'].includes(d.status);
  // the owner may mark it done from the last event day, India time
  const lastDay = d.days
    .map((x) => x.date)
    .sort()
    .at(-1);
  const tooEarly = d.status === 'confirmed' && !!lastDay && lastDay > todayIST();
  const canMove =
    ['pending_payment', 'payment_submitted', 'confirmed'].includes(d.status) &&
    !(d.status === 'pending_payment' && d.holdOver);
  const done = async (text: string) => {
    setOpen(null);
    await reload();
    say(text);
  };

  return (
    <>
      <Title>{d.customer.name}</Title>
      <p className="muted">
        <Link href="/bookings">← Bookings</Link>
      </p>
      <p>
        <strong>{d.code}</strong> · {STATUS_LABEL[d.status] ?? d.status}
        {d.source === 'admin' ? ' · made by you' : ''}
      </p>

      {waiting.map((p) => (
        <section key={p.id} className="a-panel" aria-label="Payment to check">
          <h2 className="a-subtitle">Payment to check</h2>
          <p>
            {formatINR(p.amount)} by {METHOD_LABEL[p.method] ?? p.method}
            {p.kind === 'balance' ? ' (balance)' : ' (advance)'}
          </p>
          {p.utr && <p>Reference (UTR): {p.utr}</p>}
          <p className={(p.waitedMinutes ?? 0) >= 24 * 60 ? 'a-waiting a-waiting--stale' : 'a-waiting'}>
            Waiting {waitedText(p.waitedMinutes ?? 0)}
            {(p.waitedMinutes ?? 0) >= 24 * 60 ? ' · over 24 hours, please check' : ''}
          </p>
          {p.hasScreenshot ? (
            <p>
              <a href={`/api/admin/payments/${p.id}/screenshot`}>Download the customer’s screenshot</a>
              <span className="muted"> (a picture alone is not proof: check your account)</span>
            </p>
          ) : (
            <p className="muted">No screenshot was sent.</p>
          )}
          <div className="a-row">
            <button type="button" className="btn" onClick={() => setOpen({ verify: p })}>
              Mark as received
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setOpen({ reject: p })}>
              Not received
            </button>
          </div>
        </section>
      ))}

      <h2 className="a-subtitle">Dates</h2>
      <DayTeams days={d.days} onChange={reload} />
      <p>{d.packageName}</p>
      {d.status === 'pending_payment' && d.holdExpiresAt && (
        <p className="muted">
          {d.holdOver
            ? 'The hold has run out.'
            : `Held until ${new Date(d.holdExpiresAt).toLocaleString('en-IN')}.`}
        </p>
      )}
      {d.notes && <p>Note: {d.notes}</p>}

      <h2 className="a-subtitle">Customer</h2>
      <p>
        {d.customer.name}
        <br />
        <a href={`tel:${d.customer.phone}`}>{d.customer.phone}</a>
        <br />
        <a href={`mailto:${d.customer.email}`}>{d.customer.email}</a>
      </p>
      <div className="a-row">
        <a
          className="btn btn--ghost"
          href={whatsappLink(
            d.customer.phone,
            `Hello ${d.customer.name}, here is your booking page: ${link} (booking ${d.code})`,
          )}
          target="_blank"
          rel="noopener"
        >
          Send the link on WhatsApp
        </a>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => {
            void navigator.clipboard?.writeText(link).then(
              () => say('Link copied.'),
              () => fail(new Error('Could not copy. Select the link and copy it.')),
            );
          }}
        >
          Copy the booking link
        </button>
      </div>

      <h2 className="a-subtitle">Money</h2>
      <dl className="a-facts">
        <div>
          <dt>Price quoted</dt>
          <dd>{formatINR(d.quoteTotal)}</dd>
        </div>
        {billRows(d.quoteTotal, d.total, d.extraPhotos)
          .slice(1)
          .map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{formatINR(row.amount)}</dd>
            </div>
          ))}
        <div>
          <dt>Total</dt>
          <dd>{formatINR(d.total)}</dd>
        </div>
        <div>
          <dt>Advance asked</dt>
          <dd>{formatINR(d.advanceDue)}</dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd>
            {formatINR(d.paid)} · {PAYMENT_STATUS_LABEL[d.paymentStatus]}
          </dd>
        </div>
        {d.next.kind !== 'none' && (
          <div>
            <dt>Next payment due</dt>
            <dd>
              {formatINR(d.next.amount)} ({d.next.kind === 'advance' ? 'advance' : 'balance'})
            </dd>
          </div>
        )}
      </dl>
      <div className="a-row">
        {canMoney && d.next.kind !== 'none' && (
          <button type="button" className="btn" onClick={() => setOpen('cash')}>
            Record cash received
          </button>
        )}
        {canMove && (
          <button type="button" className="btn btn--ghost" onClick={() => setOpen({ move: { dates: [] } })}>
            Move to new dates
          </button>
        )}
        {d.status === 'confirmed' && (
          <button
            type="button"
            className="btn btn--ghost"
            disabled={tooEarly}
            aria-describedby={tooEarly ? 'complete-from' : undefined}
            onClick={() => setOpen('complete')}
          >
            Mark as completed
          </button>
        )}
        {canAdjust && (
          <button type="button" className="btn btn--ghost" onClick={() => setOpen('price')}>
            Change the price
          </button>
        )}
        {canAdvance && (
          <button type="button" className="btn btn--ghost" onClick={() => setOpen('advance')}>
            Change the advance
          </button>
        )}
      </div>
      {tooEarly && (
        <p className="a-hint" id="complete-from">
          You can mark it completed from {dayText(lastDay!)}.
        </p>
      )}

      <BalanceReminder d={d} />

      {d.cancellation && (
        <section className="a-panel" aria-label="Cancellation request">
          <h2 className="a-subtitle">The customer asked to cancel</h2>
          <p>{d.cancellation.reason}</p>
          <p className="muted">
            {formatINR(d.cancellation.suggestion.paid)} paid. The policy gives {d.cancellation.suggestion.pct}
            %: {formatINR(d.cancellation.suggestion.amount)}.
          </p>
          <div className="a-row">
            <button type="button" className="btn" onClick={() => setOpen('cancel')}>
              Approve the cancellation
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={async () => {
                try {
                  await api('POST', `/bookings/${d.id}/cancel/decline`, {});
                  await done('Request declined. The booking is as before.');
                } catch (err) {
                  fail(err);
                }
              }}
            >
              Decline the request
            </button>
          </div>
        </section>
      )}
      {!d.cancellation &&
        ['pending_payment', 'payment_submitted', 'confirmed'].includes(d.status) &&
        waiting.length === 0 && (
          <div className="a-row">
            <button type="button" className="btn btn--ghost" onClick={() => setOpen('cancel')}>
              Cancel this booking
            </button>
          </div>
        )}

      {d.refunds.length > 0 && (
        <>
          <h2 className="a-subtitle">Refunds</h2>
          <ul className="a-plain" aria-label="Refunds">
            {d.refunds.map((r) => (
              <li key={r.id}>
                {formatINR(r.amount)} ·{' '}
                {r.status === 'refunded' ? `paid, refund note ${r.number}` : 'waiting for you to pay'}{' '}
                {r.status === 'pending' && (
                  <button type="button" className="btn btn--ghost" onClick={() => setOpen({ refund: r })}>
                    Mark as refunded
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {d.reschedules.length > 0 && (
        <>
          <h2 className="a-subtitle">Requests for new dates</h2>
          <ul className="a-plain" aria-label="Requests for new dates">
            {d.reschedules.map((q) => (
              <li key={q.id}>
                {q.days.map((x) => dayText(x.date)).join(', ')} · {q.status === 'open' ? 'open' : q.status}
                {q.note ? ` · ${q.note}` : ''}
                {q.status === 'open' && canMove && (
                  <button
                    type="button"
                    className="btn btn--ghost"
                    onClick={() => setOpen({ move: { requestId: q.id, dates: q.days.map((x) => x.date) } })}
                  >
                    Move to these dates
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="a-subtitle">Payments</h2>
      {d.payments.length === 0 ? (
        <p className="muted">No payments yet.</p>
      ) : (
        <ul className="a-plain" aria-label="Payments">
          {d.payments.map((p) => (
            <li key={p.id}>
              {formatINR(p.amount)} · {METHOD_LABEL[p.method] ?? p.method} · {p.kind} ·{' '}
              {p.status === 'verified' ? 'received' : p.status === 'rejected' ? 'not received' : 'to check'}
              {p.receiptNumber ? ` · receipt ${p.receiptNumber}` : ''}
              {p.rejectedReason ? ` · ${p.rejectedReason}` : ''}
              {p.paidOn ? ` · paid on ${dayText(p.paidOn)}` : ''}
            </li>
          ))}
        </ul>
      )}

      <GallerySection bookingId={d.id} status={d.status} />

      <AdminDocuments
        bookingId={d.id}
        issued={d.payments.filter((p) => p.receiptNumber).length + d.refunds.filter((r) => r.number).length}
      />

      {d.changes.length > 0 && (
        <>
          <h2 className="a-subtitle">Changes</h2>
          <ul className="a-plain" aria-label="Changes">
            {d.changes.map((c) => (
              <li key={c.id}>
                {c.kind === 'dates'
                  ? `Dates: ${(c.before.dates as string[]).map(dayText).join(', ')} → ${(c.after.dates as string[]).map(dayText).join(', ')}`
                  : c.kind === 'price'
                    ? `Price: ${formatINR(Number(c.before.total))} → ${formatINR(Number(c.after.total))}`
                    : `Advance: ${formatINR(Number(c.before.advanceDue))} → ${formatINR(Number(c.after.advanceDue))}`}
                {' · '}
                {c.reason ? `${c.reason} · ` : ''}
                {c.adminEmail ?? (c.reason.startsWith('Photo selection') ? 'customer' : 'owner')} ·{' '}
                {new Date(c.createdAt).toLocaleString('en-IN')}
              </li>
            ))}
          </ul>
        </>
      )}

      {open && typeof open === 'object' && 'verify' in open && (
        <VerifyDialog pay={open.verify} onClose={() => setOpen(null)} onDone={done} />
      )}
      {open && typeof open === 'object' && 'reject' in open && (
        <RejectDialog pay={open.reject} onClose={() => setOpen(null)} onDone={done} />
      )}
      {open === 'cancel' && (
        <CancelDialog
          bookingId={d.id}
          customer={d.customer.name}
          asRequest={d.status === 'cancellation_requested'}
          suggestion={
            d.cancellation?.suggestion ?? {
              days: 0,
              pct: 0,
              amount: 0,
              paid: d.paid,
              refundable: d.paid,
              firstEventDay: d.days[0]?.date ?? null,
            }
          }
          onClose={() => setOpen(null)}
          onDone={done}
        />
      )}
      {open && typeof open === 'object' && 'refund' in open && (
        <RefundPaidDialog
          refundId={open.refund.id}
          amount={open.refund.amount}
          onClose={() => setOpen(null)}
          onDone={done}
        />
      )}
      {open && typeof open === 'object' && 'move' in open && (
        <MoveDatesDialog d={d} from={open.move} onClose={() => setOpen(null)} onDone={done} />
      )}
      {open === 'complete' && <CompleteDialog d={d} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'cash' && <CashDialog d={d} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'price' && <PriceDialog d={d} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'advance' && <AdvanceDialog d={d} onClose={() => setOpen(null)} onDone={done} />}
    </>
  );
}

type DialogProps = { onClose: () => void; onDone: (text: string) => Promise<void> };

function VerifyDialog({ pay, onClose, onDone }: DialogProps & { pay: Pay }) {
  const { fail } = useFeedback();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = await api<{ receiptNumber: string }>('POST', `/payments/${pay.id}/verify`);
      await onDone(`Marked as received. Receipt ${r.receiptNumber} issued.`);
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Did the money arrive?" onClose={onClose}>
      <p>
        Only mark this received once you have seen {formatINR(pay.amount)} in your account
        {pay.utr ? ` (reference ${pay.utr})` : ''}. A receipt number is issued and cannot be taken back.
      </p>
      <div className="a-row">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn" disabled={busy} onClick={go}>
          {busy ? 'Saving…' : 'Yes, it arrived'}
        </button>
      </div>
    </Dialog>
  );
}

function RejectDialog({ pay, onClose, onDone }: DialogProps & { pay: Pay }) {
  const { fail } = useFeedback();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('POST', `/payments/${pay.id}/reject`, { reason });
      await onDone('Marked as not received. The customer can try again.');
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title="The money did not arrive" onClose={onClose}>
      <form onSubmit={go}>
        <Field
          label="What should the customer be told?"
          hint="For example: the amount did not reach our account."
        >
          {(p) => (
            <input
              {...p}
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Mark as not received'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function CompleteDialog({ d, onClose, onDone }: DialogProps & { d: Detail }) {
  const { fail } = useFeedback();
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      await api('POST', `/bookings/${d.id}/complete`);
      await onDone('Marked as completed.');
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Is the work done?" onClose={onClose}>
      <p>
        A completed booking can no longer be moved or cancelled. Any balance can still be paid. This also
        happens by itself the day after the last event day.
      </p>
      <div className="a-row">
        <button type="button" className="btn" disabled={busy} onClick={go}>
          Mark as completed
        </button>
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          Not yet
        </button>
      </div>
    </Dialog>
  );
}

function CashDialog({ d, onClose, onDone }: DialogProps & { d: Detail }) {
  const { fail } = useFeedback();
  const [amount, setAmount] = useState(toRupeeText(d.next.amount));
  const [paidOn, setPaidOn] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    const paise = toPaise(amount);
    if (!paise || paise <= 0) return fail(new Error('Enter the amount you received'));
    setBusy(true);
    try {
      const r = await api<{ receiptNumber: string }>('POST', `/bookings/${d.id}/cash`, {
        amount: paise,
        paidOn,
        note,
      });
      await onDone(`Cash recorded. Receipt ${r.receiptNumber} issued.`);
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Record cash received" onClose={onClose}>
      <form onSubmit={go}>
        <Field label="Amount received (₹)">
          {(p) => (
            <input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          )}
        </Field>
        <Field label="Date received">
          {(p) => (
            <input {...p} type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          )}
        </Field>
        <Field label="Note (optional)">
          {(p) => <input {...p} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Record and issue receipt'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function PriceDialog({ d, onClose, onDone }: DialogProps & { d: Detail }) {
  const { fail } = useFeedback();
  const [kind, setKind] = useState('discount_percent');
  const [value, setValue] = useState('');
  const [label, setLabel] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    let adjustment: Record<string, unknown>;
    if (kind === 'discount_percent') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 100)
        return fail(new Error('Percent: a whole number from 1 to 100'));
      adjustment = { kind, value: n };
    } else {
      const paise = toPaise(value);
      if (!paise || paise <= 0) return fail(new Error('Enter an amount in rupees'));
      adjustment = kind === 'extra' ? { kind, amount: paise, label: label.trim() } : { kind, amount: paise };
    }
    setBusy(true);
    try {
      await api('POST', `/bookings/${d.id}/adjustments`, { adjustment, reason });
      await onDone('Price changed.');
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Change the price" onClose={onClose}>
      <p className="muted">
        Total now {formatINR(d.total)}; the customer’s original quote stays on record. Every change is logged.
      </p>
      <form onSubmit={go}>
        <Field label="What kind of change?">
          {(p) => (
            <select {...p} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="discount_percent">Discount, in percent</option>
              <option value="discount_fixed">Discount, in rupees</option>
              <option value="extra">Extra charge</option>
              <option value="set_total">Set a new total</option>
            </select>
          )}
        </Field>
        <Field label={kind === 'discount_percent' ? 'Percent' : 'Amount (₹)'}>
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
        {kind === 'extra' && (
          <Field label="What is it for?">
            {(p) => (
              <input
                {...p}
                required
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            )}
          </Field>
        )}
        <Field label="Reason" hint="Kept in the log. For example: repeat client.">
          {(p) => (
            <input
              {...p}
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Change the price'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function AdvanceDialog({ d, onClose, onDone }: DialogProps & { d: Detail }) {
  const { fail } = useFeedback();
  const [mode, setMode] = useState<'percent' | 'fixed'>(d.advance.mode);
  const [value, setValue] = useState(
    d.advance.mode === 'fixed' ? toRupeeText(d.advance.value) : String(d.advance.value),
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    const n = mode === 'percent' ? Number(value) : toPaise(value);
    if (!n || !Number.isInteger(n) || n <= 0) return fail(new Error('Enter the advance'));
    setBusy(true);
    try {
      await api('PUT', `/bookings/${d.id}/advance`, { mode, value: n, reason });
      await onDone('The advance was changed. The customer sees it now.');
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Change the advance" onClose={onClose}>
      <p className="muted">
        Now {formatINR(d.advanceDue)}. It cannot be less than what is paid or more than the total.
      </p>
      <form onSubmit={go}>
        <Field label="Ask for">
          {(p) => (
            <select {...p} value={mode} onChange={(e) => setMode(e.target.value as 'percent' | 'fixed')}>
              <option value="percent">A percent of the total</option>
              <option value="fixed">A fixed amount</option>
            </select>
          )}
        </Field>
        <Field label={mode === 'percent' ? 'Percent' : 'Amount (₹)'}>
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
        <Field label="Reason" hint="Kept in the log, with your name and the time.">
          {(p) => (
            <input
              {...p}
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Change the advance'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
