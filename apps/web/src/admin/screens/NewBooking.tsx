import { formatINR } from '@studio/booking-core';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearch } from 'wouter';
import { api } from '../api';
import { useResource } from '../queries';
import { Check, Field, Loading, Title, useFeedback } from '../ui';
import { getAddons, getPackages, getRules, toPaise } from './catalog';
import { bookingLink, METHOD_LABEL, whatsappLink, type QuoteRequest } from './bookingParts';

type Made = { id: string; code: string; total: number; advanceDue: number; holdExpiresAt: string };

export function NewBooking() {
  const { fail, say } = useFeedback();
  const quoteId = new URLSearchParams(useSearch()).get('quote');
  const { data, error, reload } = useResource(['new-booking'], async () => {
    const [packages, addons, rules, settings, quotes] = await Promise.all([
      getPackages(),
      getAddons(),
      getRules(),
      api<{ enabledMethods: string[] }>('GET', '/payment-settings'),
      api<{ items: QuoteRequest[] }>('GET', '/quote-requests'),
    ]);
    return { packages, addons, rules, methods: settings.enabledMethods, quotes: quotes.items };
  });

  const [pkg, setPkg] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [dates, setDates] = useState<string[]>(['']);
  const [hours, setHours] = useState('');
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [zone, setZone] = useState('');
  const [total, setTotal] = useState('');
  const [advMode, setAdvMode] = useState<'default' | 'percent' | 'fixed'>('default');
  const [advValue, setAdvValue] = useState('');
  const [method, setMethod] = useState('');
  const [notes, setNotes] = useState('');
  const [listPrice, setListPrice] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);

  const quote = data?.quotes.find((q) => q.id === quoteId);
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (filled || !data) return;
    setFilled(true);
    if (quote) {
      setName(quote.name);
      setPhone(quote.phone);
      setEmail(quote.email);
      if (quote.dates.length) setDates(quote.dates);
      setNotes(quote.notes);
    }
  }, [data, quote, filled]);

  const chosen = data?.packages.find((p) => p.id === (pkg || data.packages[0]?.id));
  const packageId = chosen?.id ?? '';
  const usedHours = Number(hours) || chosen?.includedHours || 0;
  const cleanDates = [...new Set(dates.filter(Boolean))];
  const addonList =
    data?.addons.filter((a) => a.packageIds.length === 0 || a.packageIds.includes(packageId)) ?? [];

  // The price list total, for reference while typing the agreed total. Only packages shown on the site can be priced here.
  useEffect(() => {
    setListPrice(null);
    if (!packageId || !cleanDates.length || !usedHours) return;
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/estimate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            packageId,
            days: cleanDates.map((date) => ({ date })),
            hours: usedHours,
            addons: Object.entries(picked).map(([id, qty]) => ({ id, qty })),
            travelZone: zone || null,
          }),
        });
        if (res.ok) setListPrice(((await res.json()) as { total: number }).total);
      } catch {
        /* the reference price is a convenience only */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [packageId, cleanDates.join(','), usedHours, JSON.stringify(picked), zone]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!chosen) return fail(new Error('Choose a package'));
    if (!cleanDates.length) return fail(new Error('Add at least one date'));
    const body: Record<string, unknown> = {
      packageId,
      days: cleanDates.map((date) => ({ date })),
      hours: usedHours,
      addons: Object.entries(picked).map(([id, qty]) => ({ id, qty })),
      travelZone: zone || null,
      customer: { name, phone, email },
      method: method || data!.methods[0],
      notes,
    };
    if (quoteId && quote?.status === 'new') body.quoteRequestId = quoteId;
    if (total.trim()) {
      const p = toPaise(total);
      if (!p) return fail(new Error('Agreed total: enter an amount in rupees'));
      body.customTotal = p;
    }
    if (advMode !== 'default') {
      const v = advMode === 'percent' ? Number(advValue) : toPaise(advValue);
      if (!v || !Number.isInteger(v)) return fail(new Error('Advance: enter a number'));
      body.advance = { mode: advMode, value: v };
    }
    setBusy(true);
    try {
      setMade(await api<Made>('POST', '/bookings', body));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  if (made) {
    const link = bookingLink(made.code);
    return (
      <>
        <Title>Booking made</Title>
        <p>
          <strong>{made.code}</strong> is held for {name}. Total {formatINR(made.total)}; advance{' '}
          {formatINR(made.advanceDue)}.
        </p>
        <p className="muted">Held until {new Date(made.holdExpiresAt).toLocaleString('en-IN')}.</p>
        <p>
          The customer pays at: <a href={link}>{link}</a>
        </p>
        <div className="a-row">
          <a
            className="btn"
            href={whatsappLink(
              phone,
              `Hello ${name}, your booking page: ${link} (booking ${made.code}). The advance is ${formatINR(made.advanceDue)}.`,
            )}
            target="_blank"
            rel="noopener"
          >
            Send on WhatsApp
          </a>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() =>
              void navigator.clipboard?.writeText(link).then(
                () => say('Link copied.'),
                () => fail(new Error('Could not copy')),
              )
            }
          >
            Copy the link
          </button>
          <Link className="btn btn--ghost" href={`/bookings/${made.id}`}>
            Open the booking
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <Title>New booking</Title>
      <p className="muted">
        <Link href={quoteId ? '/quotes' : '/bookings'}>← Back</Link>
      </p>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.packages.length === 0 ? (
        <p>Add a package first (Packages tab).</p>
      ) : (
        <form onSubmit={submit}>
          {quote && (
            <p className="muted">
              From the request by {quote.name} ({quote.eventType}).
            </p>
          )}
          <Field label="Package">
            {(p) => (
              <select {...p} value={packageId} onChange={(e) => setPkg(e.target.value)}>
                {data.packages.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.visible ? '' : ' (hidden from the site)'}
                  </option>
                ))}
              </select>
            )}
          </Field>

          <h2 className="a-subtitle">Customer</h2>
          <Field label="Name">
            {(p) => (
              <input {...p} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            )}
          </Field>
          <Field label="Phone">
            {(p) => (
              <input
                {...p}
                required
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            )}
          </Field>
          <Field label="Email">
            {(p) => (
              <input {...p} required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            )}
          </Field>

          <h2 className="a-subtitle">Event</h2>
          {dates.map((d, i) => (
            <div key={i} className="a-row">
              <Field label={`Day ${i + 1}`}>
                {(p) => (
                  <input
                    {...p}
                    type="date"
                    required
                    value={d}
                    onChange={(e) => setDates(dates.map((x, j) => (j === i ? e.target.value : x)))}
                  />
                )}
              </Field>
              {dates.length > 1 && (
                <button
                  type="button"
                  className="a-small"
                  aria-label={`Remove day ${i + 1}`}
                  onClick={() => setDates(dates.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn btn--ghost" onClick={() => setDates([...dates, ''])}>
            Add another day
          </button>
          <Field
            label="Hours each day"
            hint={chosen ? `The package includes ${chosen.includedHours} hours.` : undefined}
          >
            {(p) => (
              <input
                {...p}
                inputMode="numeric"
                placeholder={String(chosen?.includedHours ?? '')}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            )}
          </Field>

          {addonList.length > 0 && (
            <>
              <h2 className="a-subtitle">Add-ons</h2>
              {addonList.map((a) => (
                <div key={a.id}>
                  <Check
                    label={`${a.name} (${formatINR(a.unitPrice)})`}
                    checked={a.id in picked}
                    onChange={(on) =>
                      setPicked((cur) => {
                        const next = { ...cur };
                        if (on) next[a.id] = 1;
                        else delete next[a.id];
                        return next;
                      })
                    }
                  />
                  {a.id in picked && a.pricingType === 'per_unit' && (
                    <Field label={`How many ${a.name}`}>
                      {(p) => (
                        <input
                          {...p}
                          inputMode="numeric"
                          value={picked[a.id]}
                          onChange={(e) =>
                            setPicked({ ...picked, [a.id]: Math.max(1, Number(e.target.value) || 1) })
                          }
                        />
                      )}
                    </Field>
                  )}
                </div>
              ))}
            </>
          )}

          {data.rules.travelZones.length > 0 && (
            <Field label="Travel">
              {(p) => (
                <select {...p} value={zone} onChange={(e) => setZone(e.target.value)}>
                  <option value="">No travel charge</option>
                  {data.rules.travelZones.map((z) => (
                    <option key={z.name} value={z.name}>
                      {z.name}
                      {z.price === null ? ' (you set the price)' : ` (${formatINR(z.price)})`}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}

          <h2 className="a-subtitle">Price and advance</h2>
          <p className="muted">
            {listPrice !== null
              ? `Price list total: ${formatINR(listPrice)}.`
              : 'The price list total shows here for packages that are on the site.'}
          </p>
          <Field label="Agreed total (₹), if different" hint="Leave empty to use the price list.">
            {(p) => (
              <input {...p} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
            )}
          </Field>
          <Field label="Advance">
            {(p) => (
              <select {...p} value={advMode} onChange={(e) => setAdvMode(e.target.value as typeof advMode)}>
                <option value="default">The usual advance</option>
                <option value="percent">A percent of the total</option>
                <option value="fixed">A fixed amount</option>
              </select>
            )}
          </Field>
          {advMode !== 'default' && (
            <Field label={advMode === 'percent' ? 'Percent' : 'Amount (₹)'}>
              {(p) => (
                <input
                  {...p}
                  inputMode="decimal"
                  required
                  value={advValue}
                  onChange={(e) => setAdvValue(e.target.value)}
                />
              )}
            </Field>
          )}
          <Field label="How will they pay?">
            {(p) => (
              <select {...p} value={method || data.methods[0]} onChange={(e) => setMethod(e.target.value)}>
                {data.methods.map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABEL[m] ?? m}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Note (only you see it)">
            {(p) => <input {...p} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          <div className="a-row">
            <button type="submit" className="btn" disabled={busy}>
              {busy ? 'Saving…' : 'Make the booking'}
            </button>
          </div>
        </form>
      )}
    </>
  );
}
