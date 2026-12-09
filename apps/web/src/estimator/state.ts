import { inWindow, isDay, type BookingWindow } from '@studio/booking-core';
import { MAX_EVENT_DAYS, type PublicPackages } from '@studio/shared';
import { EVENT_LABELS } from './types';

/** Everything the customer has chosen. The estimate itself is derived from this by the server. */
export interface State {
  packageId: string;
  /** Chosen event days, each with an optional label ('' = none). */
  labels: Record<string, string>;
  hours: number;
  /** Add-on id -> quantity (1 for a yes/no add-on). */
  picked: Record<string, number>;
  zone: string | null;
}

export type Action =
  | { type: 'package'; id: string }
  | { type: 'toggleDate'; date: string }
  | { type: 'label'; date: string; label: string }
  | { type: 'hours'; hours: number }
  | { type: 'addon'; id: string; on: boolean }
  | { type: 'quantity'; id: string; qty: number }
  | { type: 'zone'; name: string | null }
  | { type: 'restore'; state: State };

export type Catalog = Pick<PublicPackages, 'packages' | 'addons' | 'travelZones'>;

export const MAX_HOURS = 24;
export const MAX_QUANTITY = 99;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function initialState(data: Catalog, packageId?: string): State {
  const pkg = data.packages.find((p) => p.id === packageId) ?? data.packages[0];
  return {
    packageId: pkg?.id ?? '',
    labels: {},
    hours: pkg?.includedHours ?? 0,
    picked: {},
    zone: data.travelZones[0]?.name ?? null,
  };
}

/** The reducer for one catalog. Pure: the same state and action always give the same new state. */
export function createReducer(data: Catalog) {
  const included = (id: string) => data.packages.find((p) => p.id === id)?.includedHours ?? 0;
  return function reduce(state: State, action: Action): State {
    switch (action.type) {
      case 'package':
        if (!data.packages.some((p) => p.id === action.id) || action.id === state.packageId) return state;
        // a different package has different add-ons and may use a different team tier: start those over
        return { ...state, packageId: action.id, labels: {}, hours: included(action.id), picked: {} };
      case 'toggleDate': {
        if (action.date in state.labels) {
          const { [action.date]: _gone, ...rest } = state.labels;
          return { ...state, labels: rest };
        }
        if (Object.keys(state.labels).length >= MAX_EVENT_DAYS) return state;
        return { ...state, labels: { ...state.labels, [action.date]: '' } };
      }
      case 'label':
        return action.date in state.labels
          ? { ...state, labels: { ...state.labels, [action.date]: action.label } }
          : state;
      case 'hours':
        return { ...state, hours: clamp(action.hours, included(state.packageId), MAX_HOURS) };
      case 'addon': {
        const { [action.id]: _gone, ...rest } = state.picked;
        return { ...state, picked: action.on ? { ...rest, [action.id]: 1 } : rest };
      }
      case 'quantity':
        return state.picked[action.id] === undefined
          ? state
          : { ...state, picked: { ...state.picked, [action.id]: clamp(action.qty, 1, MAX_QUANTITY) } };
      case 'zone':
        return { ...state, zone: action.name };
      case 'restore':
        return action.state;
    }
  };
}

// ---------------------------------------------------------------- the address bar
// ?package=<id>&days=2027-03-04:Haldi,2027-03-05&hours=6&addons=<id>:2,<id>&zone=Up+to+50+km
// A refresh or the Back button brings the same choices back. Nothing in it is trusted: `parseSelection`
// keeps only what the current catalog and booking window allow.

export function toSearch(state: State): string {
  const q = new URLSearchParams();
  if (state.packageId) q.set('package', state.packageId);
  const days = Object.keys(state.labels).sort();
  if (days.length)
    q.set('days', days.map((d) => (state.labels[d] ? `${d}:${state.labels[d]}` : d)).join(','));
  if (state.hours) q.set('hours', String(state.hours));
  const addons = Object.entries(state.picked);
  if (addons.length) q.set('addons', addons.map(([id, n]) => (n > 1 ? `${id}:${n}` : id)).join(','));
  if (state.zone) q.set('zone', state.zone);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export function parseSelection(search: string, data: Catalog, window: BookingWindow): State {
  const q = new URLSearchParams(search);
  const base = initialState(data, q.get('package') ?? undefined);
  const pkg = data.packages.find((p) => p.id === base.packageId);
  if (!pkg) return base;

  const labels: Record<string, string> = {};
  for (const part of (q.get('days') ?? '').split(',')) {
    const [date, ...rest] = part.split(':');
    const label = rest.join(':');
    if (!date || !isDay(date) || !inWindow(date, window)) continue;
    if (Object.keys(labels).length >= MAX_EVENT_DAYS) break;
    labels[date] = (EVENT_LABELS as readonly string[]).includes(label) ? label : '';
  }

  const hours = Number(q.get('hours'));
  const offered = new Set(pkg.addonIds);
  const picked: Record<string, number> = {};
  for (const part of (q.get('addons') ?? '').split(',')) {
    const [id, n] = part.split(':');
    if (!id || !offered.has(id)) continue;
    picked[id] = clamp(Math.trunc(Number(n ?? 1)) || 1, 1, MAX_QUANTITY);
  }
  const zone = q.get('zone');

  return {
    ...base,
    labels,
    hours: Number.isInteger(hours) && hours > 0 ? clamp(hours, pkg.includedHours, MAX_HOURS) : base.hours,
    picked,
    zone: zone !== null && data.travelZones.some((z) => z.name === zone) ? zone : base.zone,
  };
}
