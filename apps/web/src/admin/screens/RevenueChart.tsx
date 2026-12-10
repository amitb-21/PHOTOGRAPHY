import { formatINR } from '@studio/booking-core';
import { useState } from 'react';
import { api } from '../api';
import { monthName, niceMax, shortINR } from '../lib/months';
import { useResource } from '../queries';
import { Loading } from '../ui';

interface Revenue {
  year: number;
  months: { month: string; received: number; refunded: number }[];
}

/** Money received per month of a financial year: one series of bars, with the same figures as a table. */
export function RevenueChart({ year, onYear }: { year: number; onYear: (y: number) => void }) {
  const revenue = useResource(['revenue', year], () => api<Revenue>('GET', `/revenue?year=${year}`));
  const [picked, setPicked] = useState<string | null>(null);
  const months = revenue.data?.months ?? [];
  const top = niceMax(months.map((m) => m.received));
  const total = months.reduce((s, m) => s + m.received, 0);
  const label = `April ${year} to March ${year + 1}`;
  const chosen = months.find((m) => m.month === picked);

  return (
    <>
      <h2 className="a-subtitle">Money received by month</h2>
      <div className="a-monthbar">
        <button
          type="button"
          className="btn btn--ghost"
          aria-label="Previous year"
          onClick={() => onYear(year - 1)}
        >
          ‹
        </button>
        <h3 aria-live="polite">{label}</h3>
        <button
          type="button"
          className="btn btn--ghost"
          aria-label="Next year"
          onClick={() => onYear(year + 1)}
        >
          ›
        </button>
      </div>
      {!revenue.data ? (
        <Loading error={revenue.error} onRetry={revenue.reload} />
      ) : (
        <>
          <p className="a-readout" role="status">
            {chosen
              ? `${monthName(chosen.month)}: ${formatINR(chosen.received)}`
              : `Whole year: ${formatINR(total)}`}
          </p>
          <div className="a-chart">
            <div className="a-chart-scale" aria-hidden="true">
              <span>{total ? shortINR(top) : ''}</span>
              <span>{total ? shortINR(top / 2) : ''}</span>
              <span>₹0</span>
            </div>
            <ul className="a-bars" aria-label={`Money received, ${label}`}>
              {months.map((m) => (
                <li key={m.month}>
                  <button
                    type="button"
                    aria-label={`${monthName(m.month, 'short')}: ${formatINR(m.received)}`}
                    aria-pressed={picked === m.month}
                    onClick={() => setPicked(m.month)}
                    onFocus={() => setPicked(m.month)}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && setPicked(m.month)}
                    onPointerLeave={(e) => e.pointerType === 'mouse' && setPicked(null)}
                  >
                    <span className="a-bar" style={{ height: `${total ? (m.received / top) * 100 : 0}%` }} />
                  </button>
                  <span aria-hidden="true">{monthName(m.month, 'short').slice(0, 3)}</span>
                </li>
              ))}
            </ul>
          </div>
          <details className="a-chart-table">
            <summary>Show as a table</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Received</th>
                  <th scope="col">Paid back</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month}>
                    <th scope="row">{monthName(m.month)}</th>
                    <td>{formatINR(m.received)}</td>
                    <td>{formatINR(m.refunded)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </>
  );
}
