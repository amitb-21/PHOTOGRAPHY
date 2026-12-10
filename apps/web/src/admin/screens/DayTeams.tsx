import { api } from '../api';
import { useFeedback } from '../ui';
import { dayText, type Detail } from './bookingParts';

/** The booking's dates, with a team picker on each confirmed one. */
export function DayTeams({ days, onChange }: { days: Detail['days']; onChange: () => Promise<void> }) {
  const { say, fail } = useFeedback();
  return (
    <ul className="a-plain">
      {days.map((x) => (
        <li key={x.id}>
          {dayText(x.date)} · {x.hours} hours
          {x.state === 'held' ? ' · held' : x.state === 'released' ? ' · released' : ''}
          {x.state === 'confirmed' && (
            <div className="a-field">
              <label htmlFor={`team-${x.id}`}>Team for {dayText(x.date)}</label>
              <select
                id={`team-${x.id}`}
                value={x.teamId ?? ''}
                onChange={async (e) => {
                  try {
                    await api('PATCH', `/booking-days/${x.id}`, { teamId: e.target.value || null });
                    say('Team saved.');
                  } catch (err) {
                    fail(err);
                  }
                  await onChange();
                }}
              >
                <option value="">No team yet</option>
                {/* a team taken out of use stays listed on the day it was given */}
                {x.teamId && !x.teams.some((t) => t.id === x.teamId) && (
                  <option value={x.teamId}>{x.teamName}</option>
                )}
                {x.teams.map((t) => (
                  <option key={t.id} value={t.id} disabled={t.busy}>
                    {t.name}
                    {t.busy ? ' (busy that day)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
