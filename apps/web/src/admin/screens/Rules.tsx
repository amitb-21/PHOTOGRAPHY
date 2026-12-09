import { useEffect, useState } from 'react';
import { api } from '../api';
import { Field, Loading, Title, useFeedback } from '../ui';
import { useResource } from '../queries';
import { DEFAULT_RULES, getRules, PricingNav, toPaise, toRupeeText } from './catalog';

type Zone = { name: string; price: string; quoted: boolean };

export function Rules() {
  const { saved, fail, say } = useFeedback();
  const { data, error, reload } = useResource(['rules'], getRules);
  const [lead, setLead] = useState('');
  const [months, setMonths] = useState('');
  const [mode, setMode] = useState<'percent' | 'fixed'>('percent');
  const [advance, setAdvance] = useState('');
  const [zones, setZones] = useState<Zone[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!data) return;
    setLead(String(data.minLeadDays));
    setMonths(String(data.maxHorizonMonths));
    setMode(data.advanceMode);
    setAdvance(data.advanceMode === 'fixed' ? toRupeeText(data.advanceValue) : String(data.advanceValue));
    setZones(
      data.travelZones.map((z) => ({
        name: z.name,
        price: z.price === null ? '' : toRupeeText(z.price),
        quoted: z.price === null,
      })),
    );
  }, [data]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const minLeadDays = Number(lead);
    const maxHorizonMonths = Number(months);
    if (!Number.isInteger(minLeadDays) || minLeadDays < 0 || minLeadDays > 365)
      return fail(new Error('Days ahead: a whole number from 0 to 365'));
    if (!Number.isInteger(maxHorizonMonths) || maxHorizonMonths < 1 || maxHorizonMonths > 36)
      return fail(new Error('Months ahead: a whole number from 1 to 36'));
    const advanceValue = mode === 'percent' ? Number(advance) : toPaise(advance);
    if (
      advanceValue === null ||
      !Number.isInteger(advanceValue) ||
      advanceValue < 0 ||
      (mode === 'percent' && advanceValue > 100)
    )
      return fail(new Error('Advance: a percent from 0 to 100, or an amount in rupees'));
    const travelZones: { name: string; price: number | null }[] = [];
    for (const z of zones) {
      if (!z.name.trim()) return fail(new Error('Every travel zone needs a name'));
      const price = z.quoted ? null : z.price.trim() ? toPaise(z.price) : 0;
      if (price === undefined || (!z.quoted && price === null))
        return fail(new Error(`Price for “${z.name}”: enter rupees, for example 2000`));
      travelZones.push({ name: z.name.trim(), price });
    }
    setBusy(true);
    try {
      await api('PUT', '/pricing-settings', {
        minLeadDays,
        maxHorizonMonths,
        travelZones,
        advanceMode: mode,
        advanceValue,
      });
      await reload();
      await saved(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  const setZone = (i: number, patch: Partial<Zone>) =>
    setZones((z) => z.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <>
      <Title>Rules</Title>
      <PricingNav />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <form onSubmit={submit}>
          <h2 className="a-subtitle">When customers can book</h2>
          <Field label="Earliest: days from today" hint="Customers cannot book a date sooner than this.">
            {(p) => (
              <input {...p} inputMode="numeric" value={lead} onChange={(e) => setLead(e.target.value)} />
            )}
          </Field>
          <Field label="Furthest: months from today" hint="Customers cannot book a date later than this.">
            {(p) => (
              <input {...p} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
            )}
          </Field>

          <h2 className="a-subtitle">Advance to hold the dates</h2>
          <Field label="The advance is">
            {(p) => (
              <select {...p} value={mode} onChange={(e) => setMode(e.target.value as 'percent' | 'fixed')}>
                <option value="percent">A percent of the total</option>
                <option value="fixed">A fixed amount</option>
              </select>
            )}
          </Field>
          <Field
            label={mode === 'percent' ? 'Percent' : 'Amount (₹)'}
            hint="A package can use its own advance instead."
          >
            {(p) => (
              <input
                {...p}
                inputMode="decimal"
                value={advance}
                onChange={(e) => setAdvance(e.target.value)}
              />
            )}
          </Field>

          <h2 className="a-subtitle">Travel</h2>
          <p className="muted">
            Customers choose a zone. A zone you quote by hand shows “Quoted by the studio” and the estimate
            says “+ travel”.
          </p>
          <ul className="a-zones">
            {zones.map((z, i) => (
              <li key={i} className="a-zone">
                <Field label={`Zone ${i + 1} name`}>
                  {(p) => (
                    <input
                      {...p}
                      maxLength={60}
                      value={z.name}
                      onChange={(e) => setZone(i, { name: e.target.value })}
                    />
                  )}
                </Field>
                <Field label="Price (₹)">
                  {(p) => (
                    <input
                      {...p}
                      inputMode="decimal"
                      disabled={z.quoted}
                      value={z.quoted ? '' : z.price}
                      onChange={(e) => setZone(i, { price: e.target.value })}
                    />
                  )}
                </Field>
                <label className="a-check">
                  <input
                    type="checkbox"
                    checked={z.quoted}
                    onChange={(e) => setZone(i, { quoted: e.target.checked })}
                  />
                  <span>I quote this one by hand</span>
                </label>
                <button
                  type="button"
                  className="a-link a-link--danger"
                  onClick={() => setZones((all) => all.filter((_, j) => j !== i))}
                >
                  Remove zone {i + 1}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => setZones((z) => [...z, { name: '', price: '', quoted: false }])}
          >
            Add travel zone
          </button>

          <p className="a-hint">
            Applies to new bookings only. {data.bookingsInProgress}{' '}
            {data.bookingsInProgress === 1 ? 'booking' : 'bookings'} in progress keep their current price.
          </p>
          <div className="a-row">
            <button type="submit" className="btn" disabled={busy}>
              {busy ? 'Saving…' : 'Save rules'}
            </button>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setLead(String(DEFAULT_RULES.minLeadDays));
                setMonths(String(DEFAULT_RULES.maxHorizonMonths));
                setMode(DEFAULT_RULES.advanceMode);
                setAdvance(String(DEFAULT_RULES.advanceValue));
                say('Back to the usual values: 7 days, 18 months, 25%. Press Save rules to keep them.');
              }}
            >
              Use the usual values
            </button>
          </div>
        </form>
      )}
    </>
  );
}
