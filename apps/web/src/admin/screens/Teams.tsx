import { formatDay } from '@studio/booking-core';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { Dialog, Field, Loading, Title, useFeedback } from '../ui';
import { useResource } from '../queries';
import { getTeams, getTiers, PricingNav, type Team, type Tier } from './catalog';

export function Teams() {
  const { saved, fail, say, confirm } = useFeedback();
  const { data, error, reload } = useResource(['teams-screen'], async () => {
    const [tiers, teams] = await Promise.all([getTiers(), getTeams()]);
    return { tiers, teams };
  });
  const [tierName, setTierName] = useState('');
  const [adding, setAdding] = useState<Tier | null>(null);
  const [renaming, setRenaming] = useState<
    { kind: 'tier'; tier: Tier } | { kind: 'team'; team: Team } | null
  >(null);
  const [warn, setWarn] = useState<{ team: Team; body: Record<string, unknown>; dates: string[] } | null>(
    null,
  );

  async function act(work: () => Promise<unknown>, message?: string) {
    try {
      await work();
      await reload();
      if (message) say(message);
      else void saved(false);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }

  /** Turning a team off (or moving it) can leave booked dates without a team: the server says which, and asks first. */
  async function updateTeam(team: Team, patch: Partial<Team>, confirmed = false) {
    const body = { tierId: team.tierId, name: team.name, active: team.active, ...patch, confirm: confirmed };
    try {
      await api('PUT', `/teams/${team.id}`, body);
      setWarn(null);
      await reload();
      say(patch.active === false ? `${team.name} is off. It is not counted for free dates.` : 'Saved.');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PACKAGES_CAPACITY_BELOW_BOOKED') {
        setWarn({ team, body, dates: (err.data?.dates as string[]) ?? [] });
      } else fail(err);
    }
  }

  async function removeTier(t: Tier) {
    const yes = await confirm({
      title: `Delete “${t.name}”?`,
      body: "The tier has no teams or packages. This can't be undone.",
      action: 'Delete tier',
    });
    if (yes) await act(() => api('DELETE', `/tiers/${t.id}`), 'Tier deleted.');
  }

  return (
    <>
      <Title>Teams</Title>
      <PricingNav />
      <p className="muted">
        A tier is a kind of team, for example Premium. Each active team can take one event a day, so a tier
        with two active teams takes two events on the same date. Turn a team off, not delete it, when it is
        away or leaves.
      </p>
      <form
        onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          if (
            tierName.trim() &&
            (await act(() => api('POST', '/tiers', { name: tierName.trim() }), 'Tier added.'))
          )
            setTierName('');
        }}
      >
        <Field label="New tier">
          {(p) => (
            <input
              {...p}
              required
              maxLength={60}
              value={tierName}
              onChange={(e) => setTierName(e.target.value)}
            />
          )}
        </Field>
        <button type="submit" className="btn btn--ghost">
          Add tier
        </button>
      </form>
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : data.tiers.length === 0 ? (
        <p className="a-empty">No tiers yet. Add one, for example Premium, then add its teams.</p>
      ) : (
        data.tiers.map((t) => {
          const teams = data.teams.filter((x) => x.tierId === t.id);
          return (
            <section key={t.id} className="a-tier">
              <div className="a-tier__head">
                <h2 className="a-subtitle">{t.name}</h2>
                <p className="a-meta">
                  {t.activeTeams} active {t.activeTeams === 1 ? 'team' : 'teams'} · {t.packageCount}{' '}
                  {t.packageCount === 1 ? 'package' : 'packages'}
                </p>
              </div>
              {teams.length === 0 ? (
                <p className="muted">
                  No teams in this tier. Without an active team its packages have no free dates.
                </p>
              ) : (
                <ul className="a-list">
                  {teams.map((m) => (
                    <li key={m.id} className="a-card a-team">
                      <button
                        type="button"
                        className="a-item"
                        onClick={() => setRenaming({ kind: 'team', team: m })}
                      >
                        <strong>{m.name}</strong>
                        <span className="a-meta">
                          {m.active ? 'Active' : <span className="a-badge">Off</span>} · Rename
                        </span>
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost"
                        aria-label={`${m.active ? 'Turn off' : 'Turn on'} ${m.name}`}
                        onClick={() => void updateTeam(m, { active: !m.active })}
                      >
                        {m.active ? 'Turn off' : 'Turn on'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="a-row">
                <button type="button" className="btn btn--ghost" onClick={() => setAdding(t)}>
                  Add team to {t.name}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setRenaming({ kind: 'tier', tier: t })}
                >
                  Rename tier
                </button>
                {t.activeTeams === 0 && teams.length === 0 && t.packageCount === 0 && (
                  <button type="button" className="a-link a-link--danger" onClick={() => void removeTier(t)}>
                    Delete tier
                  </button>
                )}
              </div>
            </section>
          );
        })
      )}

      {adding && (
        <NameDialog
          title={`New team in ${adding.name}`}
          label="Team name"
          initial=""
          onClose={() => setAdding(null)}
          onSave={async (name) => {
            if (await act(() => api('POST', '/teams', { tierId: adding.id, name }), 'Team added.'))
              setAdding(null);
          }}
        />
      )}
      {renaming && (
        <NameDialog
          title={renaming.kind === 'tier' ? 'Rename tier' : 'Rename team'}
          label="Name"
          initial={renaming.kind === 'tier' ? renaming.tier.name : renaming.team.name}
          onClose={() => setRenaming(null)}
          onSave={async (name) => {
            const ok =
              renaming.kind === 'tier'
                ? await act(() => api('PUT', `/tiers/${renaming.tier.id}`, { name }), 'Saved.')
                : await act(
                    () =>
                      api('PUT', `/teams/${renaming.team.id}`, {
                        tierId: renaming.team.tierId,
                        name,
                        active: renaming.team.active,
                      }),
                    'Saved.',
                  );
            if (ok) setRenaming(null);
          }}
        />
      )}
      {warn && (
        <Dialog title="Some dates would not have a team" onClose={() => setWarn(null)}>
          <p>
            With {warn.team.name} off, these dates have more bookings than teams. The bookings stay, but you
            would need to find another team for them:
          </p>
          <ul className="a-dates">
            {warn.dates.map((d) => (
              <li key={d}>{formatDay(d)}</li>
            ))}
          </ul>
          <div className="a-row">
            <button type="button" className="btn btn--ghost" onClick={() => setWarn(null)}>
              Keep the team on
            </button>
            <button
              type="button"
              className="btn a-danger"
              onClick={() =>
                void updateTeam(
                  warn.team,
                  { active: warn.body.active as boolean, tierId: warn.body.tierId as string },
                  true,
                )
              }
            >
              Turn it off anyway
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function NameDialog({
  title,
  label,
  initial,
  onClose,
  onSave,
}: {
  title: string;
  label: string;
  initial: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <Field label={label}>
          {(p) => (
            <input {...p} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
