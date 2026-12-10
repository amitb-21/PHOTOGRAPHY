import { todayIST } from '@studio/booking-core';
import { useState } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { addMonths, monthGrid, monthName } from '../lib/months';
import { useResource } from '../queries';
import { Loading, Title } from '../ui';
import { dayText } from './bookingParts';

interface Booked {
  date: string;
  bookingId: string;
  code: string;
  customerName: string;
  packageName: string;
  tierName: string;
  teamId: string | null;
  teamName: string | null;
  state: 'held' | 'confirmed';
}
interface Block {
  date: string;
  tierName: string;
  maxBookings: number | null;
  reason: string;
}

const NONE = 'none';
const blockText = (b: Block) =>
  `${b.tierName}: ${b.maxBookings === null ? 'closed' : `at most ${b.maxBookings}`}${b.reason ? ` (${b.reason})` : ''}`;

export function Calendar() {
  const [month, setMonth] = useState(todayIST().slice(0, 7));
  const [team, setTeam] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const weeks = monthGrid(month);
  const days = weeks.flat().filter((d): d is string => !!d);
  const cal = useResource(['calendar', month], () =>
    api<{ days: Booked[]; blocks: Block[] }>('GET', `/calendar?from=${days[0]}&to=${days[days.length - 1]}`),
  );

  const all = cal.data?.days ?? [];
  const teams = new Map(all.flatMap((d) => (d.teamId ? [[d.teamId, d.teamName!] as const] : [])));
  const shown = all.filter((d) => !team || (d.teamId ?? NONE) === team);
  const of = (date: string) => ({
    booked: shown.filter((d) => d.date === date),
    blocks: (cal.data?.blocks ?? []).filter((b) => b.date === date),
  });
  const busy = days.filter((d) => (picked ? d === picked : of(d).booked.length || of(d).blocks.length));
  const go = (n: number) => {
    setMonth(addMonths(month, n));
    setPicked(null);
  };

  return (
    <>
      <Title>Calendar</Title>
      <div className="a-monthbar">
        <button type="button" className="btn btn--ghost" aria-label="Previous month" onClick={() => go(-1)}>
          ‹
        </button>
        <h2 aria-live="polite">{monthName(month)}</h2>
        <button type="button" className="btn btn--ghost" aria-label="Next month" onClick={() => go(1)}>
          ›
        </button>
      </div>
      <div className="a-field">
        <label htmlFor="cal-team">Team</label>
        <select id="cal-team" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">All teams</option>
          {[...teams].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
          <option value={NONE}>No team yet</option>
        </select>
      </div>

      {!cal.data ? (
        <Loading error={cal.error} onRetry={cal.reload} />
      ) : (
        <>
          <p className="a-legend muted">
            <span className="a-mark a-mark--confirmed" aria-hidden="true" /> booked
            <span className="a-mark a-mark--held" aria-hidden="true" /> on hold
            <span className="a-mark a-mark--block" aria-hidden="true" /> closed or limited
          </p>
          <table className="a-cal">
            <caption className="sr-only">{monthName(month)}: choose a date to see only that day</caption>
            <thead>
              <tr>
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <th key={d} scope="col">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, i) => (
                <tr key={i}>
                  {week.map((date, j) => {
                    if (!date) return <td key={j} />;
                    const { booked, blocks } = of(date);
                    const confirmed = booked.filter((b) => b.state === 'confirmed').length;
                    const held = booked.length - confirmed;
                    const words = [
                      confirmed && `${confirmed} booked`,
                      held && `${held} on hold`,
                      ...blocks.map(blockText),
                    ].filter(Boolean);
                    return (
                      <td key={date}>
                        <button
                          type="button"
                          aria-pressed={picked === date}
                          aria-label={`${Number(date.slice(8))} ${monthName(month)}${words.length ? `: ${words.join(', ')}` : ''}`}
                          onClick={() => setPicked(picked === date ? null : date)}
                        >
                          <span className="a-cal-day">{Number(date.slice(8))}</span>
                          <span className="a-cal-marks" aria-hidden="true">
                            {booked.map((b) => (
                              <span key={b.bookingId} className={`a-mark a-mark--${b.state}`} />
                            ))}
                            {blocks.length > 0 && <span className="a-mark a-mark--block" />}
                          </span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className="a-subtitle">{picked ? dayText(picked) : 'This month, date by date'}</h2>
          {picked && (
            <button type="button" className="btn btn--ghost" onClick={() => setPicked(null)}>
              Show the whole month
            </button>
          )}
          {busy.length === 0 ? (
            <p className="muted">Nothing is booked or closed.</p>
          ) : (
            <ul className="a-list" aria-label="Dates">
              {busy.map((date) => {
                const { booked, blocks } = of(date);
                return (
                  <li key={date} className="a-item">
                    <strong>{dayText(date)}</strong>
                    {blocks.map((b) => (
                      <span key={b.tierName} className="muted">
                        {blockText(b)}
                      </span>
                    ))}
                    {booked.map((b) => (
                      <Link key={b.bookingId} className="a-cal-line" href={`/bookings/${b.bookingId}`}>
                        {b.teamName ?? 'No team yet'} · {b.customerName} · {b.tierName}
                        {b.state === 'held' ? ' · on hold' : ''}
                      </Link>
                    ))}
                    {booked.length === 0 && blocks.length === 0 && (
                      <span className="muted">Nothing booked.</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p>
            <Link href="/dates">Close or limit a date</Link>
          </p>
        </>
      )}
    </>
  );
}
