import { formatINR } from '@studio/booking-core';
import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { Dialog, Field, useFeedback } from '../ui';
import { toPaise, toRupeeText } from './catalog';
import { dayText, type RefundSuggestion } from './bookingParts';

type Done = (text: string) => Promise<void> | void;

/** Approve a cancellation request, or cancel directly. The refund starts at what the booking's own tiers suggest. */
export function CancelDialog({
  bookingId,
  customer,
  suggestion,
  asRequest,
  onClose,
  onDone,
}: {
  bookingId: string;
  customer: string;
  suggestion: RefundSuggestion;
  asRequest: boolean;
  onClose: () => void;
  onDone: Done;
}) {
  const { fail } = useFeedback();
  const [amount, setAmount] = useState(toRupeeText(suggestion.amount));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const refundAmount = toPaise(amount);
      if (refundAmount === null) throw new Error('Type the refund amount in rupees, for example 12500.');
      await api('POST', `/bookings/${bookingId}/cancel`, { refundAmount, reason });
      await onDone(
        refundAmount > 0
          ? `Cancelled. The dates are free again. A refund of ${formatINR(refundAmount)} is waiting for you to pay.`
          : 'Cancelled. The dates are free again. No refund.',
      );
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title={asRequest ? 'Approve the cancellation' : 'Cancel this booking'} onClose={onClose}>
      <form onSubmit={go}>
        <p>
          {customer}: {formatINR(suggestion.paid)} paid.
          {suggestion.firstEventDay
            ? ` The first event day is ${dayText(suggestion.firstEventDay)}, ${suggestion.days} days away: the policy gives ${suggestion.pct}%, which is ${formatINR(suggestion.amount)}.`
            : ''}
        </p>
        <Field
          label="Refund amount (₹)"
          hint={`At most ${formatINR(suggestion.refundable)}. Use 0 for no refund.`}
        >
          {(p) => (
            <input
              {...p}
              required
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label="Note (optional)">
          {(p) => <input {...p} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <p className="muted">The dates are released straight away. The money is paid by you afterwards.</p>
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Back
          </button>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Cancel the booking'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** The owner paid the refund; this gives it its refund-note number. */
export function RefundPaidDialog({
  refundId,
  amount,
  onClose,
  onDone,
}: {
  refundId: string;
  amount: number;
  onClose: () => void;
  onDone: Done;
}) {
  const { fail } = useFeedback();
  const [method, setMethod] = useState('upi');
  const [utr, setUtr] = useState('');
  const [paidOn, setPaidOn] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ number: string }>('POST', `/refunds/${refundId}/paid`, {
        method,
        utr,
        paidOn,
        note: '',
      });
      await onDone(`Refund marked as paid. Refund note ${r.number} issued.`);
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  }
  return (
    <Dialog title="Refund paid" onClose={onClose}>
      <form onSubmit={go}>
        <p>Did you send {formatINR(amount)} to the customer?</p>
        <Field label="How">
          {(p) => (
            <select {...p} value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="upi">UPI</option>
              <option value="bank">Bank transfer</option>
              <option value="cash">Cash</option>
            </select>
          )}
        </Field>
        <Field label="Reference (UTR), if any">
          {(p) => <input {...p} maxLength={40} value={utr} onChange={(e) => setUtr(e.target.value)} />}
        </Field>
        <Field label="Paid on">
          {(p) => (
            <input {...p} type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          )}
        </Field>
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Back
          </button>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? 'Saving…' : 'Yes, it is paid'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
