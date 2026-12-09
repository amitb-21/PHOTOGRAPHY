import { formatDay, todayIST } from '@studio/shared';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { Dialog, Field, Loading, Title, useFeedback, useLoad } from '../ui';
import { getBlocks, getTiers, PricingNav, type Block } from './catalog';

type Mode = 'closed' | 'limit';

export function Dates() {
  const { fail, say, confirm } = useFeedback();
  const { data, error, reload } = useLoad(async () => {
    const [tiers, blocks] = await Promise.all([getTiers(), getBlocks()]);
    return { tiers, blocks };
  }, []);
  const [tierId, setTierId] = useState('');
  const [date, setDate] = useState('');
  const [mode, setMode] = useState<Mode>('closed');
  const [limit, setLimit] = useState('1');
  const [reason, setReason] = useState('');
  const [warn, setWarn] = useState<{ dates: string[]; body: Record<string, unknown> } | null>(null);

  const tier = tierId || data?.tiers[0]?.id || '';

  async function send(body: Record<string, unknown>) {
    try {
      await api('POST', '/date-blocks', body);
      setWarn(null);
      setDate('');
      setReason('');
      await reload();
      say('Saved.');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'capacity_below_booked') {
        setWarn({ dates: (err.data?.dates as string[]) ?? [], body });
      } else fail(err);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(limit);
    if (!date) return fail(new Error('Choose a date'));
    if (mode === 'limit' && (!Number.isInteger(n) || n < 0 || n > 50))
      return fail(new Error('Bookings that day: a whole number from 0 to 50'));
    void send({ tierId: tier, date, reason: reason.trim(), maxBookings: mode === 'closed' ? null : n });
  }
  async function remove(b: Block) {
    const yes = await confirm({
      title: `Open ${formatDay(b.date)} again?`,
      body: 'The date goes back to taking as many bookings as the tier has teams.',
      action: 'Open the date',
    });
    if (!yes) return;
    try {
      await api('DELETE', `/date-blocks/${b.id}`);
      await reload();
      say('The date is open again.');
    } catch (err) {
      fail(err);
    }
  }

  const name = (id: string) => data?.tiers.find((t) => t.id === id)?.name ?? '';
  return (
    <>
      <Title>Dates</Title>
      <PricingNav />
      <p className="muted">
        Close a date for a tier (a holiday, your own event), or allow fewer bookings that day than you have
        teams. Customers cannot book a closed date.
      </p>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.tiers.length === 0 ? (
        <p className="a-empty">Add a team tier first (Teams).</p>
      ) : (
        <>
          <form onSubmit={submit}>
            <Field label="Team tier">
              {(p) => (
                <select {...p} value={tier} onChange={(e) => setTierId(e.target.value)}>
                  {data.tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Date">
              {(p) => (
                <input
                  {...p}
                  type="date"
                  min={todayIST()}
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              )}
            </Field>
            <Field label="That day">
              {(p) => (
                <select {...p} value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                  <option value="closed">Closed: no bookings</option>
                  <option value="limit">Allow only some bookings</option>
                </select>
              )}
            </Field>
            {mode === 'limit' && (
              <Field label="Most bookings that day" hint="Never more than the tier has active teams.">
                {(p) => (
                  <input
                    {...p}
                    inputMode="numeric"
                    value={limit}
                    onChange={(e) => setLimit(e.target.value)}
                  />
                )}
              </Field>
            )}
            <Field label="Reason (only you see this)">
              {(p) => (
                <input {...p} maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
              )}
            </Field>
            <button type="submit" className="btn">
              Save date
            </button>
          </form>
          <h2 className="a-subtitle">Coming up</h2>
          {data.blocks.length === 0 ? (
            <p className="a-empty">No closed or limited dates.</p>
          ) : (
            <ul className="a-list">
              {data.blocks.map((b) => (
                <li key={b.id} className="a-card">
                  <button
                    type="button"
                    className="a-item"
                    aria-label={`${formatDay(b.date)}, ${name(b.tierId)}. Open the date again`}
                    onClick={() => void remove(b)}
                  >
                    <strong>{formatDay(b.date)}</strong>
                    <span className="a-meta">
                      {name(b.tierId)} · {b.maxBookings === null ? 'Closed' : `At most ${b.maxBookings}`}
                      {b.reason ? ` · ${b.reason}` : ''} · Open again
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {warn && (
        <Dialog title="That date already has bookings" onClose={() => setWarn(null)}>
          <p>More bookings are held or confirmed than this would allow, on:</p>
          <ul className="a-dates">
            {warn.dates.map((d) => (
              <li key={d}>{formatDay(d)}</li>
            ))}
          </ul>
          <p>The bookings stay. New customers just cannot book that date.</p>
          <div className="a-row">
            <button type="button" className="btn btn--ghost" onClick={() => setWarn(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn a-danger"
              onClick={() => void send({ ...warn.body, confirm: true })}
            >
              Save anyway
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
