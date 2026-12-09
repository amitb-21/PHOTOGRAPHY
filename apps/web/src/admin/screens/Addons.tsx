import { formatINR } from '@studio/booking-core';
import { useState } from 'react';
import { api } from '../api';
import { Check, Dialog, Field, Loading, Title, useFeedback } from '../ui';
import { useResource } from '../queries';
import {
  getAddons,
  getPackages,
  getRules,
  PRICING_LABEL,
  PricingNav,
  toPaise,
  toRupeeText,
  type Addon,
  type Pkg,
  type Rules,
} from './catalog';

type Values = {
  name: string;
  description: string;
  pricingType: Addon['pricingType'];
  unitPrice: string;
  visible: boolean;
  packageIds: string[];
};
const blank: Values = {
  name: '',
  description: '',
  pricingType: 'flat',
  unitPrice: '',
  visible: true,
  packageIds: [],
};
const UNIT = { flat: 'once', per_unit: 'each', per_hour: 'per hour', per_day: 'per day' } as const;

export function Addons() {
  const { saved, fail, confirm } = useFeedback();
  const { data, error, reload } = useResource(['addons-screen'], async () => {
    const [addons, packages, rules] = await Promise.all([getAddons(), getPackages(), getRules()]);
    return { addons, packages, rules };
  });
  const [editing, setEditing] = useState<{ id: string | null; values: Values } | null>(null);

  async function save(id: string | null, body: Record<string, unknown>) {
    try {
      await (id ? api('PUT', `/addons/${id}`, body) : api('POST', '/addons', body));
      setEditing(null);
      await reload();
      await saved(true);
    } catch (err) {
      fail(err);
    }
  }
  async function remove(a: Addon) {
    setEditing(null);
    const yes = await confirm({
      title: `Delete “${a.name}”?`,
      body: "This can't be undone.",
      action: 'Delete add-on',
    });
    if (!yes) return;
    try {
      await api('DELETE', `/addons/${a.id}`);
      await reload();
      await saved(true);
    } catch (err) {
      fail(err);
    }
  }

  return (
    <>
      <Title>Add-ons</Title>
      <PricingNav />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <p className="muted">
            Extras a client can add to a package: a drone, a second photographer, more album pages.
          </p>
          <button type="button" className="btn" onClick={() => setEditing({ id: null, values: blank })}>
            Add add-on
          </button>
          {data.addons.length === 0 ? (
            <p className="a-empty">No add-ons yet.</p>
          ) : (
            <ul className="a-list">
              {data.addons.map((a) => (
                <li key={a.id} className="a-card">
                  <button
                    type="button"
                    className="a-item"
                    onClick={() =>
                      setEditing({
                        id: a.id,
                        values: {
                          name: a.name,
                          description: a.description,
                          pricingType: a.pricingType,
                          unitPrice: toRupeeText(a.unitPrice),
                          visible: a.visible,
                          packageIds: a.packageIds,
                        },
                      })
                    }
                  >
                    <strong>{a.name}</strong>
                    <span className="a-meta">
                      {!a.visible && <span className="a-badge">Hidden</span>}
                      <span className="a-price">{formatINR(a.unitPrice)}</span> {UNIT[a.pricingType]} · Edit
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {editing && (
            <Edit
              key={editing.id ?? 'new'}
              id={editing.id}
              initial={editing.values}
              packages={data.packages}
              rules={data.rules}
              onClose={() => setEditing(null)}
              onSave={save}
              onDelete={
                editing.id ? () => void remove(data.addons.find((a) => a.id === editing.id)!) : undefined
              }
            />
          )}
        </>
      )}
    </>
  );
}

function Edit({
  id,
  initial,
  packages,
  rules,
  onClose,
  onSave,
  onDelete,
}: {
  id: string | null;
  initial: Values;
  packages: Pkg[];
  rules: Rules;
  onClose: () => void;
  onSave: (id: string | null, body: Record<string, unknown>) => void;
  onDelete?: () => void;
}) {
  const [v, setV] = useState(initial);
  const [problem, setProblem] = useState('');
  const set = (patch: Partial<Values>) => setV((o) => ({ ...o, ...patch }));
  return (
    <Dialog title={id ? 'Edit add-on' : 'New add-on'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const price = toPaise(v.unitPrice);
          if (!v.name.trim()) return setProblem('Give the add-on a name');
          if (price === null) return setProblem('Enter the price in rupees, for example 12000');
          setProblem('');
          onSave(id, {
            name: v.name.trim(),
            description: v.description.trim(),
            pricingType: v.pricingType,
            unitPrice: price,
            visible: v.visible,
            packageIds: v.packageIds,
          });
        }}
      >
        <Field label="Name">
          {(p) => (
            <input
              {...p}
              required
              maxLength={80}
              value={v.name}
              onChange={(e) => set({ name: e.target.value })}
            />
          )}
        </Field>
        <Field label="A line about it (optional)">
          {(p) => (
            <input
              {...p}
              maxLength={200}
              value={v.description}
              onChange={(e) => set({ description: e.target.value })}
            />
          )}
        </Field>
        <Field label="How it is priced">
          {(p) => (
            <select
              {...p}
              value={v.pricingType}
              onChange={(e) => set({ pricingType: e.target.value as Addon['pricingType'] })}
            >
              {(Object.keys(PRICING_LABEL) as (keyof typeof PRICING_LABEL)[]).map((k) => (
                <option key={k} value={k}>
                  {PRICING_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Price (₹)">
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              value={v.unitPrice}
              onChange={(e) => set({ unitPrice: e.target.value })}
            />
          )}
        </Field>
        <fieldset className="a-fieldset">
          <legend>Offered with</legend>
          <p className="a-hint">Tick none to offer it with every package.</p>
          {packages.map((p) => (
            <Check
              key={p.id}
              label={p.name}
              checked={v.packageIds.includes(p.id)}
              onChange={(on) =>
                set({ packageIds: on ? [...v.packageIds, p.id] : v.packageIds.filter((x) => x !== p.id) })
              }
            />
          ))}
        </fieldset>
        <Check label="Show on the site" checked={v.visible} onChange={(visible) => set({ visible })} />
        <p className="a-hint">
          Applies to new bookings only. {rules.bookingsInProgress}{' '}
          {rules.bookingsInProgress === 1 ? 'booking' : 'bookings'} in progress keep their current price.
        </p>
        {problem && (
          <p className="a-error" role="alert">
            {problem}
          </p>
        )}
        <div className="a-row">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn">
            Save
          </button>
        </div>
      </form>
      {onDelete && (
        <button type="button" className="a-link a-link--danger" onClick={onDelete}>
          Delete add-on
        </button>
      )}
    </Dialog>
  );
}
