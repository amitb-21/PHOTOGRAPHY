import { formatINR } from '@studio/booking-core';
import { useState } from 'react';
import { api } from '../api';
import { Check, Dialog, Field, Loading, Title, useFeedback } from '../ui';
import { useResource } from '../queries';
import {
  getPackages,
  getRules,
  getTiers,
  PricingNav,
  toPaise,
  toRupeeText,
  type Pkg,
  type Rules,
  type Tier,
} from './catalog';
import { getCategories, type Category } from './portfolio';

type Values = {
  categoryId: string;
  tierId: string;
  name: string;
  basePrice: string;
  extraDayPrice: string;
  extraHourPrice: string;
  includedHours: string;
  photosIncluded: string;
  inclusions: string;
  ownAdvance: boolean;
  advanceMode: 'percent' | 'fixed';
  advanceValue: string;
  visible: boolean;
};

const blank = (categoryId = '', tierId = ''): Values => ({
  categoryId,
  tierId,
  name: '',
  basePrice: '',
  extraDayPrice: '',
  extraHourPrice: '',
  includedHours: '6',
  photosIncluded: '',
  inclusions: '',
  ownAdvance: false,
  advanceMode: 'percent',
  advanceValue: '25',
  visible: true,
});
const toValues = (p: Pkg): Values => ({
  categoryId: p.categoryId,
  tierId: p.tierId,
  name: p.name,
  basePrice: toRupeeText(p.basePrice),
  extraDayPrice: toRupeeText(p.extraDayPrice),
  extraHourPrice: toRupeeText(p.extraHourPrice),
  includedHours: String(p.includedHours),
  photosIncluded: p.photosIncluded === null ? '' : String(p.photosIncluded),
  inclusions: p.inclusions.join('\n'),
  ownAdvance: p.advanceMode !== null,
  advanceMode: p.advanceMode ?? 'percent',
  advanceValue: p.advanceMode === 'fixed' ? toRupeeText(p.advanceValue ?? 0) : String(p.advanceValue ?? 25),
  visible: p.visible,
});

/** Form values to the API body, or the first thing the owner needs to fix. */
function toBody(v: Values): { body: Record<string, unknown> } | { problem: string } {
  if (!v.name.trim()) return { problem: 'Give the package a name' };
  const base = toPaise(v.basePrice);
  if (base === null) return { problem: 'Enter the package price in rupees, for example 95000' };
  const day = v.extraDayPrice.trim() ? toPaise(v.extraDayPrice) : 0;
  if (day === null) return { problem: 'Enter the price of each more day in rupees, or leave it empty' };
  const hour = v.extraHourPrice.trim() ? toPaise(v.extraHourPrice) : 0;
  if (hour === null) return { problem: 'Enter the price of each extra hour in rupees, or leave it empty' };
  const hours = Number(v.includedHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 24)
    return { problem: 'Included hours: a whole number from 1 to 24' };
  const photos = v.photosIncluded.trim() ? Number(v.photosIncluded) : null;
  if (photos !== null && (!Number.isInteger(photos) || photos < 1 || photos > 5000))
    return { problem: 'Photos included: a whole number up to 5000, or leave it empty' };
  let advanceValue: number | null = null;
  if (v.ownAdvance) {
    advanceValue = v.advanceMode === 'percent' ? Number(v.advanceValue) : toPaise(v.advanceValue);
    if (
      advanceValue === null ||
      !Number.isInteger(advanceValue) ||
      advanceValue < 0 ||
      (v.advanceMode === 'percent' && advanceValue > 100)
    )
      return { problem: 'Advance: a percent from 0 to 100, or an amount in rupees' };
  }
  return {
    body: {
      categoryId: v.categoryId,
      tierId: v.tierId,
      name: v.name.trim(),
      basePrice: base,
      extraDayPrice: day,
      extraHourPrice: hour,
      includedHours: hours,
      photosIncluded: photos,
      inclusions: v.inclusions
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      advanceMode: v.ownAdvance ? v.advanceMode : null,
      advanceValue: v.ownAdvance ? advanceValue : null,
      visible: v.visible,
    },
  };
}

export function Packages() {
  const { saved, fail, confirm } = useFeedback();
  const { data, error, reload } = useResource(['packages-screen'], async () => {
    const [categories, tiers, packages, rules] = await Promise.all([
      getCategories(),
      getTiers(),
      getPackages(),
      getRules(),
    ]);
    return { categories, tiers, packages, rules };
  });
  const [editing, setEditing] = useState<{ id: string | null; values: Values } | null>(null);

  async function save(id: string | null, body: Record<string, unknown>) {
    try {
      await (id ? api('PUT', `/packages/${id}`, body) : api('POST', '/packages', body));
      setEditing(null);
      await reload();
      await saved(true);
    } catch (err) {
      fail(err);
    }
  }
  async function remove(p: Pkg) {
    setEditing(null);
    const yes = await confirm({
      title: `Delete “${p.name}”?`,
      body: "Packages that bookings use can't be deleted; hide them instead. This can't be undone.",
      action: 'Delete package',
    });
    if (!yes) return;
    try {
      await api('DELETE', `/packages/${p.id}`);
      await reload();
      await saved(true);
    } catch (err) {
      fail(err);
    }
  }

  return (
    <>
      <Title>Packages</Title>
      <PricingNav />
      {!data ? (
        <Loading error={error} onRetry={reload} />
      ) : (
        <>
          <p className="muted">
            What you sell for each kind of event. The price covers the first event day; more days, hours and
            add-ons are added to it.
          </p>
          {data.tiers.length === 0 || data.categories.length === 0 ? (
            <p className="a-empty">
              {data.categories.length === 0 ? 'Add a category first (Categories). ' : ''}
              {data.tiers.length === 0 ? 'Add a team tier first (Teams).' : ''}
            </p>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() =>
                setEditing({ id: null, values: blank(data.categories[0]!.id, data.tiers[0]!.id) })
              }
            >
              Add package
            </button>
          )}
          {data.packages.length === 0 && data.tiers.length > 0 && data.categories.length > 0 && (
            <p className="a-empty">No packages yet. Add the first one, for example Essential.</p>
          )}
          {data.categories.map((c) => {
            const list = data.packages.filter((p) => p.categoryId === c.id);
            if (!list.length) return null;
            return (
              <section key={c.id}>
                <h2 className="a-subtitle">{c.name}</h2>
                <ul className="a-list">
                  {list.map((p) => (
                    <li key={p.id} className="a-card">
                      <button
                        type="button"
                        className="a-item"
                        onClick={() => setEditing({ id: p.id, values: toValues(p) })}
                      >
                        <strong>{p.name}</strong>
                        <span className="a-meta">
                          {!p.visible && <span className="a-badge">Hidden</span>}
                          <span className="a-price">{formatINR(p.basePrice)}</span> · {p.includedHours} h ·
                          Edit
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {editing && (
            <Edit
              key={editing.id ?? 'new'}
              id={editing.id}
              initial={editing.values}
              categories={data.categories}
              tiers={data.tiers}
              rules={data.rules}
              onClose={() => setEditing(null)}
              onSave={save}
              onDelete={
                editing.id ? () => void remove(data.packages.find((p) => p.id === editing.id)!) : undefined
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
  categories,
  tiers,
  rules,
  onClose,
  onSave,
  onDelete,
}: {
  id: string | null;
  initial: Values;
  categories: Category[];
  tiers: Tier[];
  rules: Rules;
  onClose: () => void;
  onSave: (id: string | null, body: Record<string, unknown>) => void;
  onDelete?: () => void;
}) {
  const [v, setV] = useState(initial);
  const [problem, setProblem] = useState('');
  const set = (patch: Partial<Values>) => setV((o) => ({ ...o, ...patch }));
  const base = toPaise(v.basePrice);
  const lines = v.inclusions.split('\n').filter((l) => l.trim());
  return (
    <Dialog title={id ? 'Edit package' : 'New package'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const r = toBody(v);
          if ('problem' in r) return setProblem(r.problem);
          setProblem('');
          onSave(id, r.body);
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
        <Field label="Event type">
          {(p) => (
            <select {...p} value={v.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Team tier" hint="Which kind of team shoots it. Free dates are counted for this tier.">
          {(p) => (
            <select {...p} value={v.tierId} onChange={(e) => set({ tierId: e.target.value })}>
              {tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Price for the first day (₹)" hint="Covers the hours below on that day.">
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              value={v.basePrice}
              onChange={(e) => set({ basePrice: e.target.value })}
            />
          )}
        </Field>
        <Field label="Hours included each day">
          {(p) => (
            <input
              {...p}
              inputMode="numeric"
              value={v.includedHours}
              onChange={(e) => set({ includedHours: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Photos the customer may choose"
          hint="Starts the photo gallery. Leave empty if it varies."
        >
          {(p) => (
            <input
              {...p}
              inputMode="numeric"
              value={v.photosIncluded}
              onChange={(e) => set({ photosIncluded: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Each more day (₹)"
          hint="Added for every extra event day. Leave empty if more days are free."
        >
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              value={v.extraDayPrice}
              onChange={(e) => set({ extraDayPrice: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Each extra hour (₹)"
          hint="Added for every hour beyond the included hours, on every day."
        >
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              value={v.extraHourPrice}
              onChange={(e) => set({ extraHourPrice: e.target.value })}
            />
          )}
        </Field>
        <Field label="What is included" hint="One item on each line.">
          {(p) => (
            <textarea
              {...p}
              rows={4}
              value={v.inclusions}
              onChange={(e) => set({ inclusions: e.target.value })}
            />
          )}
        </Field>
        <Check
          label="Use a different advance for this package"
          checked={v.ownAdvance}
          onChange={(ownAdvance) => set({ ownAdvance })}
        />
        {v.ownAdvance && (
          <div className="a-two">
            <Field label="Advance is">
              {(p) => (
                <select
                  {...p}
                  value={v.advanceMode}
                  onChange={(e) => set({ advanceMode: e.target.value as 'percent' | 'fixed' })}
                >
                  <option value="percent">A percent of the total</option>
                  <option value="fixed">A fixed amount</option>
                </select>
              )}
            </Field>
            <Field label={v.advanceMode === 'percent' ? 'Percent' : 'Amount (₹)'}>
              {(p) => (
                <input
                  {...p}
                  inputMode="decimal"
                  value={v.advanceValue}
                  onChange={(e) => set({ advanceValue: e.target.value })}
                />
              )}
            </Field>
          </div>
        )}
        <Check label="Show on the site" checked={v.visible} onChange={(visible) => set({ visible })} />

        <div className="a-preview" aria-label="How it looks on the site">
          <p className="a-preview__name">{v.name.trim() || 'Package name'}</p>
          <p className="a-price">
            From {base === null ? '₹ —' : formatINR(base)} · {v.includedHours || '—'} hours a day
          </p>
          {lines.length > 0 && (
            <ul>
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
        </div>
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
          Delete package
        </button>
      )}
    </Dialog>
  );
}
