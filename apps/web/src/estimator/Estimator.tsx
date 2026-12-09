import { bookingWindow, formatDay, formatINR, todayIST } from '@studio/booking-core';
import { MAX_EVENT_DAYS, type PublicPackages } from '@studio/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, type Free } from './Calendar';
import { EVENT_LABELS, type Selection } from './types';
import { useCountUp } from './useCountUp';
import './estimator.css';

interface Props {
  data: PublicPackages;
  /** Package to start on (the packages page links here with ?package=). */
  initialPackageId?: string;
  /** What the main button says. Phase 3 uses "Book these dates". */
  continueLabel?: string;
  /** Without it the button sends a `estimator:continue` event on window (a page cannot pass a function to an island). */
  onContinue?: (selection: Selection) => void;
}

type Est = Selection['estimate'];
const UNIT = {
  flat: 'once',
  per_hour: 'per hour, per day',
  per_unit: 'each',
  per_day: 'per event day',
} as const;

export function Estimator({ data, initialPackageId, continueLabel = 'Book these dates', onContinue }: Props) {
  const proceed = (s: Selection) =>
    onContinue ? onContinue(s) : window.dispatchEvent(new CustomEvent('estimator:continue', { detail: s }));
  const { packages, addons, travelZones } = data;
  const [packageId, setPackageId] = useState(initialPackageId ?? packages[0]?.id ?? '');
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [hours, setHours] = useState(0);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [zone, setZone] = useState<string | null>(travelZones[0]?.name ?? null);
  const [est, setEst] = useState<Est | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // live prices, so a price the owner changed a minute ago is what the customer sees
  const [live, setLive] = useState<Record<string, number>>({});
  useEffect(() => {
    const url = new URL(window.location.href).searchParams.get('package');
    if (url && packages.some((p) => p.id === url)) setPackageId(url);
    void fetch('/api/prices', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: { packages: { id: string; basePrice: number }[] } | null) => {
        if (p) setLive(Object.fromEntries(p.packages.map((x) => [x.id, x.basePrice])));
      })
      .catch(() => {});
  }, [packages]);

  const pkg = packages.find((p) => p.id === packageId);
  const offered = useMemo(() => addons.filter((a) => pkg?.addonIds.includes(a.id)), [addons, pkg]);
  const dates = useMemo(() => Object.keys(labels).sort(), [labels]);
  const categories = useMemo(
    () => [...new Map(packages.map((p) => [p.category.slug, p.category.name])).entries()],
    [packages],
  );
  const category = pkg?.category.slug ?? categories[0]?.[0];

  // changing the package starts the add-ons over (they differ) and resets the hours to what it includes
  useEffect(() => {
    setHours(packages.find((p) => p.id === packageId)?.includedHours ?? 0);
    setPicked({});
  }, [packageId, packages]);

  // ---- free dates
  const [window_, setWindow] = useState(() =>
    bookingWindow(todayIST(), data.minLeadDays, data.maxHorizonMonths),
  );
  const [free, setFree] = useState<Free>({});
  const [loadingDays, setLoadingDays] = useState(false);
  const cache = useRef<{ pkg: string; free: Free }>({ pkg: '', free: {} });
  const askMonth = useCallback(
    (from: string, to: string) => {
      if (!packageId) return;
      if (cache.current.pkg !== packageId) cache.current = { pkg: packageId, free: {} };
      setFree({ ...cache.current.free });
      setLoadingDays(true);
      void fetch(`/api/availability?package=${packageId}&from=${from}&to=${to}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('availability'))))
        .then((r: { dates: { date: string; free: number }[]; window: { first: string; last: string } }) => {
          if (cache.current.pkg !== packageId) return;
          for (const d of r.dates) cache.current.free[d.date] = d.free;
          setFree({ ...cache.current.free });
          setWindow(r.window);
        })
        .catch(() => setError('We could not check the free dates. Please try again in a moment.'))
        .finally(() => setLoadingDays(false));
    },
    [packageId],
  );
  // a new package may be handled by a different team tier: forget the chosen dates that are not free for it
  useEffect(() => {
    cache.current = { pkg: packageId, free: {} };
    setLabels({});
    setEst(null);
  }, [packageId]);

  // ---- the estimate (live, from the server)
  useEffect(() => {
    if (!pkg || !dates.length || !hours) {
      setEst(null);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setBusy(true);
      void fetch('/api/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          packageId,
          days: dates.map((date) => ({ date, label: labels[date] ?? '' })),
          hours,
          addons: Object.entries(picked).map(([id, qty]) => ({ id, qty })),
          travelZone: zone,
        }),
      })
        .then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body?.error?.message ?? 'Could not work out the price');
          setEst(body as Est);
          setError('');
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setError(e.message);
        })
        .finally(() => setBusy(false));
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [packageId, dates, labels, hours, picked, zone, pkg]);

  const shown = useCountUp(est?.total ?? 0);
  const toggleDate = (d: string) =>
    setLabels((cur) => {
      const { [d]: gone, ...rest } = cur;
      if (gone !== undefined) return rest;
      return Object.keys(cur).length >= MAX_EVENT_DAYS ? cur : { ...cur, [d]: '' };
    });

  if (!pkg) {
    return (
      <p className="est-empty">
        Packages will appear here soon. <a href="/contact/">Ask us about your day</a>.
      </p>
    );
  }
  const price = (id: string, built: number) => live[id] ?? built;

  return (
    <div className="est">
      <div className="est-steps">
        <section aria-labelledby="s1">
          <p className="est-step">Step 1 of 5 · Package</p>
          <h2 id="s1" className="est-h">
            What are we photographing?
          </h2>
          <div className="est-chips" role="group" aria-label="Event type">
            {categories.map(([slug, name]) => (
              <button
                key={slug}
                type="button"
                className="est-chip"
                aria-pressed={slug === category}
                onClick={() => setPackageId(packages.find((p) => p.category.slug === slug)!.id)}
              >
                {name}
              </button>
            ))}
          </div>
          <ul className="est-rows">
            {packages
              .filter((p) => p.category.slug === category)
              .map((p) => (
                <li key={p.id}>
                  <label className={`est-row${p.id === packageId ? ' is-on' : ''}`}>
                    <input
                      type="radio"
                      name="package"
                      checked={p.id === packageId}
                      onChange={() => setPackageId(p.id)}
                    />
                    <span className="est-name">{p.name}</span>
                    <span className="est-meta">
                      {p.includedHours} hours a day · {p.inclusions.slice(0, 2).join(' · ')}
                    </span>
                    <span className="est-price">From {formatINR(price(p.id, p.basePrice))}</span>
                  </label>
                </li>
              ))}
          </ul>
        </section>

        <section aria-labelledby="s2">
          <p className="est-step">Step 2 of 5 · Dates</p>
          <h2 id="s2" className="est-h">
            Which days?
          </h2>
          <p className="est-help">
            Choose every day we should be there, up to {MAX_EVENT_DAYS}. Days that are taken cannot be chosen.
          </p>
          <Calendar
            window={window_}
            free={free}
            chosen={dates}
            max={MAX_EVENT_DAYS}
            onMonth={askMonth}
            onToggle={toggleDate}
            loading={loadingDays}
          />
          {dates.length > 0 && (
            <ul className="est-days">
              {dates.map((d) => (
                <li key={d}>
                  <span>{formatDay(d)}</span>
                  <label>
                    <span className="sr-only">Event on {formatDay(d)}</span>
                    <select value={labels[d]} onChange={(e) => setLabels({ ...labels, [d]: e.target.value })}>
                      <option value="">Event (optional)</option>
                      {EVENT_LABELS.map((l) => (
                        <option key={l}>{l}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="est-x"
                    onClick={() => toggleDate(d)}
                    aria-label={`Remove ${formatDay(d)}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="s3">
          <p className="est-step">Step 3 of 5 · Hours</p>
          <h2 id="s3" className="est-h">
            How long each day?
          </h2>
          <div className="est-stepper">
            <button
              type="button"
              onClick={() => setHours(Math.max(pkg.includedHours, hours - 1))}
              disabled={hours <= pkg.includedHours}
              aria-label="One hour less"
            >
              −
            </button>
            <output aria-live="polite">{hours} hours</output>
            <button
              type="button"
              onClick={() => setHours(Math.min(24, hours + 1))}
              disabled={hours >= 24}
              aria-label="One hour more"
            >
              +
            </button>
          </div>
          <p className="est-help">
            {pkg.includedHours} hours a day are included.
            {pkg.extraHourPrice > 0 && ` Each extra hour is ${formatINR(pkg.extraHourPrice)}, on every day.`}
          </p>
        </section>

        <section aria-labelledby="s4">
          <p className="est-step">Step 4 of 5 · Add-ons</p>
          <h2 id="s4" className="est-h">
            Anything extra?
          </h2>
          {offered.length === 0 ? (
            <p className="est-help">No add-ons for this package.</p>
          ) : (
            <ul className="est-rows">
              {offered.map((a) => (
                <li key={a.id}>
                  <label className={`est-row${picked[a.id] ? ' is-on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={Boolean(picked[a.id])}
                      onChange={(e) => {
                        const { [a.id]: _gone, ...rest } = picked;
                        setPicked(e.target.checked ? { ...rest, [a.id]: 1 } : rest);
                      }}
                    />
                    <span className="est-name">{a.name}</span>
                    <span className="est-meta">{a.description}</span>
                    <span className="est-price">
                      {formatINR(a.unitPrice)} <small>{UNIT[a.pricingType]}</small>
                    </span>
                  </label>
                  {a.pricingType === 'per_unit' && picked[a.id] && (
                    <div className="est-qty">
                      <span>How many?</span>
                      <div className="est-stepper small">
                        <button
                          type="button"
                          onClick={() => setPicked({ ...picked, [a.id]: Math.max(1, picked[a.id]! - 1) })}
                          aria-label={`One fewer ${a.name}`}
                        >
                          −
                        </button>
                        <output>{picked[a.id]}</output>
                        <button
                          type="button"
                          onClick={() => setPicked({ ...picked, [a.id]: Math.min(99, picked[a.id]! + 1) })}
                          aria-label={`One more ${a.name}`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="s5">
          <p className="est-step">Step 5 of 5 · Travel</p>
          <h2 id="s5" className="est-h">
            Where is the event?
          </h2>
          {travelZones.length === 0 ? (
            <p className="est-help">No travel charge.</p>
          ) : (
            <ul className="est-rows">
              {travelZones.map((z) => (
                <li key={z.name}>
                  <label className={`est-row${zone === z.name ? ' is-on' : ''}`}>
                    <input
                      type="radio"
                      name="zone"
                      checked={zone === z.name}
                      onChange={() => setZone(z.name)}
                    />
                    <span className="est-name">{z.name}</span>
                    <span className="est-meta" />
                    <span className="est-price">
                      {z.price === null ? 'Quoted by the studio' : formatINR(z.price)}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside className="est-sum" aria-label="Your estimate">
        <p className="est-step">Your estimate</p>
        {est ? (
          <>
            <p className="est-total" aria-live="polite" aria-busy={busy}>
              <span data-total>{formatINR(shown)}</span>
              {est.travelQuoted && <span className="est-plus"> + travel</span>}
            </p>
            {est.travelQuoted && <p className="est-quote">Travel: quoted by the studio</p>}
            <p className="est-advance">
              Advance to hold the dates: <b>{formatINR(est.advanceDue)}</b>
            </p>
            <details className="est-lines">
              <summary>How this adds up</summary>
              <ul>
                {est.lines.map((l) => (
                  <li key={l.key}>
                    <span>
                      {l.label} <small>{l.detail}</small>
                    </span>
                    <span>{l.key === 'travel' && est.travelQuoted ? 'Quoted' : formatINR(l.amount)}</span>
                  </li>
                ))}
              </ul>
            </details>
            {
              <button
                type="button"
                className="est-go"
                onClick={() =>
                  proceed({
                    packageId,
                    days: dates.map((date) => ({ date, label: labels[date] ?? '' })),
                    hours,
                    addons: Object.entries(picked).map(([id, qty]) => ({ id, qty })),
                    travelZone: zone,
                    estimate: est,
                  })
                }
              >
                {continueLabel}
              </button>
            }
          </>
        ) : (
          <p className="est-help">
            {dates.length ? 'Working out the price…' : 'Choose your package and dates to see the price.'}
          </p>
        )}
        {error && (
          <p className="est-error" role="alert">
            {error}
          </p>
        )}
      </aside>
    </div>
  );
}
