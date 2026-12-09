import { addDays, addMonths, formatDay, type BookingWindow } from '@studio/booking-core';
import { useEffect, useMemo, useState } from 'react';

export type Free = Record<string, number>;

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const first = (d: string) => `${d.slice(0, 7)}-01`;
const lastOf = (d: string) => addDays(addMonths(first(d), 1), -1);
/** 0 = Monday. The date is a calendar day, so UTC fields are the day itself. */
const weekday = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;

interface Props {
  window: BookingWindow;
  free: Free;
  chosen: string[];
  max: number;
  /** Asks the owner of the data for these days (called when the visible month changes). */
  onMonth: (from: string, to: string) => void;
  onToggle: (date: string) => void;
  loading: boolean;
}

export function Calendar({ window: w, free, chosen, max, onMonth, onToggle, loading }: Props) {
  const [month, setMonth] = useState(first(w.first));
  useEffect(() => onMonth(month, lastOf(month)), [month, onMonth]);
  const days = useMemo(() => {
    const n = Number(lastOf(month).slice(8));
    return Array.from({ length: n }, (_, i) => `${month.slice(0, 7)}-${String(i + 1).padStart(2, '0')}`);
  }, [month]);
  const canBack = first(w.first) < month;
  const canNext = addMonths(month, 1) <= w.last;
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const full = chosen.length >= max;

  return (
    <div className="cal" aria-busy={loading}>
      <div className="cal-head">
        <button
          type="button"
          className="cal-nav"
          onClick={() => setMonth(addMonths(month, -1))}
          disabled={!canBack}
          aria-label="Previous month"
        >
          ‹
        </button>
        <h3 className="cal-title" aria-live="polite">
          {MONTHS[m - 1]} {y}
        </h3>
        <button
          type="button"
          className="cal-nav"
          onClick={() => setMonth(addMonths(month, 1))}
          disabled={!canNext}
          aria-label="Next month"
        >
          ›
        </button>
      </div>
      <div className="cal-grid" role="group" aria-label={`${MONTHS[m - 1]} ${y}`}>
        {WEEK.map((d) => (
          <span key={d} className="cal-dow" aria-hidden="true">
            {d}
          </span>
        ))}
        {Array.from({ length: weekday(days[0]!) }, (_, i) => (
          <span key={`s${i}`} />
        ))}
        {days.map((d) => {
          const inside = d >= w.first && d <= w.last;
          const known = free[d];
          const open = inside && known !== undefined && known > 0;
          const on = chosen.includes(d);
          const label = !inside
            ? `${formatDay(d)}, outside the booking dates`
            : known === undefined
              ? `${formatDay(d)}, checking`
              : known > 0
                ? `${formatDay(d)}, available`
                : `${formatDay(d)}, not available`;
          return (
            <button
              key={d}
              type="button"
              className={`cal-day${on ? ' is-on' : ''}${open ? '' : ' is-off'}`}
              aria-pressed={on}
              aria-label={label}
              disabled={!on && (!open || full)}
              onClick={() => onToggle(d)}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      <p className="cal-key">
        <span className="dot on" /> chosen <span className="dot free" /> available{' '}
        <span className="dot off" /> not available
      </p>
    </div>
  );
}
