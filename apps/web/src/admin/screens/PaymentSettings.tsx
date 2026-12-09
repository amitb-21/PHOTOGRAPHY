import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { paymentSettingsInput, type PaymentSettingsInput } from '@studio/shared';
import { api } from '../api';
import { useResource } from '../queries';
import { Check, Field, Loading, Submit, Title, useFeedback } from '../ui';
import { getRules, toRupeeText } from './catalog';

type Loaded = PaymentSettingsInput & {
  documentType: 'receipt' | 'tax_invoice';
  nextReceiptNumber: string;
  nextRefundNumber: string;
};
type Tier = { minDays: string; pct: string };
type Method = PaymentSettingsInput['enabledMethods'][number];
const METHODS: [Method, string][] = [
  ['upi', 'UPI'],
  ['bank', 'Bank transfer'],
  ['cash', 'Cash (you record it)'],
];

export function PaymentSettings() {
  const { saved, fail } = useFeedback();
  const { data, error, reload } = useResource(['payment-settings'], () =>
    api<Loaded>('GET', '/payment-settings'),
  );
  const { data: rules } = useResource(['rules'], getRules);
  const [form, setForm] = useState<PaymentSettingsInput | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [rate, setRate] = useState('18');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setForm(data);
    setTiers(data.refundPolicy.map((t) => ({ minDays: String(t.minDays), pct: String(t.pct) })));
    setRate(String(data.gstRateBp / 100));
  }, [data]);

  const set = (patch: Partial<PaymentSettingsInput>) => setForm((f) => f && { ...f, ...patch });
  const toggle = (m: Method, on: boolean) =>
    set({
      enabledMethods: METHODS.map(([id]) => id).filter((id) =>
        id === m ? on : form?.enabledMethods.includes(id),
      ),
    });
  const hold = (key: keyof PaymentSettingsInput['holdHours'], v: string) =>
    form && set({ holdHours: { ...form.holdHours, [key]: Number(v) } });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const body = {
      ...form,
      refundPolicy: tiers.map((t) => ({ minDays: Number(t.minDays), pct: Number(t.pct) })),
      gstRateBp: Math.round(Number(rate) * 100),
    };
    const parsed = paymentSettingsInput.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      return fail(new Error(issue.message));
    }
    setBusy(true);
    try {
      await api('PUT', '/payment-settings', parsed.data);
      await reload();
      await saved(false);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  const on = (m: Method) => !!form?.enabledMethods.includes(m);
  return (
    <>
      <Title>Payments and bookings</Title>
      <p className="muted">
        <Link href="/more">← More</Link>
      </p>
      {!form || !data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <form onSubmit={submit}>
          <h2 className="a-subtitle">How customers can pay</h2>
          {METHODS.map(([id, label]) => (
            <Check key={id} label={label} checked={on(id)} onChange={(v) => toggle(id, v)} />
          ))}

          {on('upi') && (
            <>
              <Field label="UPI ID" hint="For example name@bank. Customers pay to this.">
                {(p) => (
                  <input
                    {...p}
                    maxLength={80}
                    autoCapitalize="none"
                    value={form.upiId}
                    onChange={(e) => set({ upiId: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Name shown to payers">
                {(p) => (
                  <input
                    {...p}
                    maxLength={60}
                    value={form.upiName}
                    onChange={(e) => set({ upiName: e.target.value })}
                  />
                )}
              </Field>
            </>
          )}

          {on('bank') && (
            <>
              <Field label="Account holder name">
                {(p) => (
                  <input
                    {...p}
                    maxLength={80}
                    value={form.bankAccountName}
                    onChange={(e) => set({ bankAccountName: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Account number">
                {(p) => (
                  <input
                    {...p}
                    inputMode="numeric"
                    maxLength={18}
                    value={form.bankAccountNo}
                    onChange={(e) => set({ bankAccountNo: e.target.value })}
                  />
                )}
              </Field>
              <Field label="IFSC">
                {(p) => (
                  <input
                    {...p}
                    maxLength={11}
                    autoCapitalize="characters"
                    value={form.ifsc}
                    onChange={(e) => set({ ifsc: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Bank name">
                {(p) => (
                  <input
                    {...p}
                    maxLength={80}
                    value={form.bankName}
                    onChange={(e) => set({ bankName: e.target.value })}
                  />
                )}
              </Field>
            </>
          )}

          <h2 className="a-subtitle">How long a date is held while waiting for payment</h2>
          <p className="muted">After this many hours without a payment, the date is released again.</p>
          {(
            [
              ['upi', 'UPI (hours)'],
              ['bank', 'Bank transfer (hours)'],
              ['cash', 'Cash (hours)'],
              ['admin', 'A booking you create yourself (hours)'],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              {(p) => (
                <input
                  {...p}
                  inputMode="numeric"
                  value={String(form.holdHours[key])}
                  onChange={(e) => hold(key, e.target.value)}
                />
              )}
            </Field>
          ))}

          <h2 className="a-subtitle">Refunds when a customer cancels</h2>
          <p className="muted">
            Days before the first event day, and the share of the paid amount that is refunded. Each booking
            keeps the policy it was made under.
          </p>
          <ul className="a-zones">
            {tiers.map((t, i) => (
              <li key={i} className="a-zone">
                <Field label={`Tier ${i + 1}: at least this many days before`}>
                  {(p) => (
                    <input
                      {...p}
                      inputMode="numeric"
                      value={t.minDays}
                      onChange={(e) =>
                        setTiers((all) =>
                          all.map((x, j) => (j === i ? { ...x, minDays: e.target.value } : x)),
                        )
                      }
                    />
                  )}
                </Field>
                <Field label={`Tier ${i + 1}: percent refunded`}>
                  {(p) => (
                    <input
                      {...p}
                      inputMode="numeric"
                      value={t.pct}
                      onChange={(e) =>
                        setTiers((all) => all.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))
                      }
                    />
                  )}
                </Field>
                <button
                  type="button"
                  className="a-link a-link--danger"
                  onClick={() => setTiers((all) => all.filter((_, j) => j !== i))}
                >
                  Remove tier {i + 1}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setTiers((all) => [...all, { minDays: '', pct: '' }])}
          >
            Add refund tier
          </button>

          <h2 className="a-subtitle">Booking codes and receipt numbers</h2>
          <Field
            label="Booking code prefix"
            hint="2 to 4 capitals or digits, for example AS gives AS-7K3M9QX2."
          >
            {(p) => (
              <input
                {...p}
                maxLength={4}
                autoCapitalize="characters"
                value={form.bookingPrefix}
                onChange={(e) => set({ bookingPrefix: e.target.value })}
              />
            )}
          </Field>
          <Field label="Receipt prefix" hint="1 to 3 capitals or digits.">
            {(p) => (
              <input
                {...p}
                maxLength={3}
                autoCapitalize="characters"
                value={form.receiptPrefix}
                onChange={(e) => set({ receiptPrefix: e.target.value })}
              />
            )}
          </Field>
          <Field label="Refund note prefix" hint="1 to 3 capitals or digits.">
            {(p) => (
              <input
                {...p}
                maxLength={3}
                autoCapitalize="characters"
                value={form.refundPrefix}
                onChange={(e) => set({ refundPrefix: e.target.value })}
              />
            )}
          </Field>
          <p className="a-hint">
            Next receipt: {data.nextReceiptNumber}. Next refund note: {data.nextRefundNumber}. Numbers start
            again at 1 each financial year (April to March).
          </p>

          <h2 className="a-subtitle">GST</h2>
          <Field
            label="GSTIN"
            hint="Leave empty if you are not registered: receipts say Payment receipt. With a GSTIN they say Tax invoice."
          >
            {(p) => (
              <input
                {...p}
                maxLength={15}
                autoCapitalize="characters"
                value={form.gstin}
                onChange={(e) => set({ gstin: e.target.value })}
              />
            )}
          </Field>
          <Field label="GST rate (%)">
            {(p) => (
              <input {...p} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            )}
          </Field>
          <Check
            label="Prices already include GST"
            checked={form.gstInclusive}
            onChange={(v) => set({ gstInclusive: v })}
          />
          <p className="a-hint">
            Your documents are now:{' '}
            {data.documentType === 'tax_invoice' ? 'Tax invoices' : 'Payment receipts'}. Confirm the exact
            invoice fields with your accountant before launch.
          </p>

          <h2 className="a-subtitle">Advance and booking window</h2>
          {rules ? (
            <p>
              Advance:{' '}
              {rules.advanceMode === 'percent' ? `${rules.advanceValue}%` : toRupeeText(rules.advanceValue)}{' '}
              of the total. Customers can book from {rules.minLeadDays} days to {rules.maxHorizonMonths}{' '}
              months ahead. <Link href="/pricing">Change these in Rules</Link>
            </p>
          ) : (
            <p className="muted">Loading…</p>
          )}

          <div className="a-row">
            <Submit busy={busy}>Save</Submit>
          </div>
        </form>
      )}
    </>
  );
}
