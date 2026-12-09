import { bookingWindow } from '@studio/booking-core';
import { MAX_EVENT_DAYS } from '@studio/shared';
import { describe, expect, it } from 'vitest';
import { createReducer, initialState, parseSelection, toSearch, type Catalog, type State } from './state';

const pkg = (id: string, includedHours: number, addonIds: string[] = []) =>
  ({
    id,
    name: id,
    category: { slug: 'weddings', name: 'Weddings' },
    basePrice: 9_500_000,
    extraDayPrice: 3_000_000,
    extraHourPrice: 200_000,
    includedHours,
    inclusions: [],
    addonIds,
  }) as Catalog['packages'][number];
const data: Catalog = {
  packages: [pkg('essential', 6, ['drone', 'album']), pkg('signature', 8, ['drone'])],
  addons: [
    { id: 'drone', name: 'Drone', description: '', pricingType: 'flat', unitPrice: 1 },
    { id: 'album', name: 'Album pages', description: '', pricingType: 'per_unit', unitPrice: 1 },
  ],
  travelZones: [
    { name: 'Within the city', price: 0 },
    { name: 'Up to 50 km', price: 200_000 },
    { name: 'Outstation', price: null },
  ],
};
const window_ = bookingWindow('2027-01-01', 7, 18); // 2027-01-08 .. 2028-07-01
const reduce = createReducer(data);
const run = (s: State, ...actions: Parameters<typeof reduce>[1][]) => actions.reduce(reduce, s);
const start = () => initialState(data);

describe('estimator reducer', () => {
  it('starts on the first package with its included hours and the first travel zone', () => {
    expect(start()).toEqual({
      packageId: 'essential',
      labels: {},
      hours: 6,
      picked: {},
      zone: 'Within the city',
    });
  });

  it('starts on the package asked for, and on the first one if it is unknown', () => {
    expect(initialState(data, 'signature').hours).toBe(8);
    expect(initialState(data, 'nope').packageId).toBe('essential');
  });

  it('a new package resets dates, hours and add-ons but keeps the travel zone', () => {
    const s = run(
      start(),
      { type: 'toggleDate', date: '2027-03-04' },
      { type: 'hours', hours: 10 },
      { type: 'addon', id: 'album', on: true },
      { type: 'zone', name: 'Up to 50 km' },
      { type: 'package', id: 'signature' },
    );
    expect(s).toEqual({ packageId: 'signature', labels: {}, hours: 8, picked: {}, zone: 'Up to 50 km' });
  });

  it('choosing the package that is already chosen, or an unknown one, changes nothing', () => {
    const s = run(start(), { type: 'toggleDate', date: '2027-03-04' });
    expect(reduce(s, { type: 'package', id: 'essential' })).toBe(s);
    expect(reduce(s, { type: 'package', id: 'ghost' })).toBe(s);
  });

  it('toggles a date on and off, and stops at the maximum number of days', () => {
    let s = run(start(), { type: 'toggleDate', date: '2027-03-04' });
    expect(Object.keys(s.labels)).toEqual(['2027-03-04']);
    s = reduce(s, { type: 'toggleDate', date: '2027-03-04' });
    expect(s.labels).toEqual({});
    for (let i = 1; i <= MAX_EVENT_DAYS + 3; i++)
      s = reduce(s, { type: 'toggleDate', date: `2027-04-${String(i).padStart(2, '0')}` });
    expect(Object.keys(s.labels)).toHaveLength(MAX_EVENT_DAYS);
  });

  it('labels only a date that is chosen', () => {
    const s = run(
      start(),
      { type: 'toggleDate', date: '2027-03-04' },
      { type: 'label', date: '2027-03-04', label: 'Haldi' },
    );
    expect(s.labels['2027-03-04']).toBe('Haldi');
    expect(reduce(s, { type: 'label', date: '2027-03-09', label: 'Haldi' })).toBe(s);
  });

  it('keeps hours between what the package includes and 24', () => {
    expect(reduce(start(), { type: 'hours', hours: 2 }).hours).toBe(6);
    expect(reduce(start(), { type: 'hours', hours: 7 }).hours).toBe(7);
    expect(reduce(start(), { type: 'hours', hours: 99 }).hours).toBe(24);
  });

  it('adds and removes an add-on, and clamps its quantity to 1..99 once picked', () => {
    let s = reduce(start(), { type: 'addon', id: 'album', on: true });
    expect(s.picked).toEqual({ album: 1 });
    s = reduce(s, { type: 'quantity', id: 'album', qty: 0 });
    expect(s.picked.album).toBe(1);
    s = reduce(s, { type: 'quantity', id: 'album', qty: 500 });
    expect(s.picked.album).toBe(99);
    expect(reduce(s, { type: 'addon', id: 'album', on: false }).picked).toEqual({});
    expect(reduce(start(), { type: 'quantity', id: 'album', qty: 3 }).picked).toEqual({}); // not picked: ignored
  });

  it('restore replaces everything', () => {
    const other: State = {
      packageId: 'signature',
      labels: { '2027-05-05': 'Wedding' },
      hours: 9,
      picked: {},
      zone: null,
    };
    expect(reduce(start(), { type: 'restore', state: other })).toBe(other);
  });
});

describe('estimator address bar', () => {
  const full: State = {
    packageId: 'essential',
    labels: { '2027-03-05': '', '2027-03-04': 'Haldi' },
    hours: 8,
    picked: { drone: 1, album: 3 },
    zone: 'Up to 50 km',
  };

  it('writes the choices and reads the same choices back', () => {
    const search = toSearch(full);
    expect(search).toBe(
      '?package=essential&days=2027-03-04%3AHaldi%2C2027-03-05&hours=8&addons=drone%2Calbum%3A3&zone=Up+to+50+km',
    );
    const back = parseSelection(search, data, window_);
    expect(back).toEqual({ ...full, labels: { '2027-03-04': 'Haldi', '2027-03-05': '' } });
  });

  it('writes nothing for an empty catalog', () => {
    expect(toSearch({ packageId: '', labels: {}, hours: 0, picked: {}, zone: null })).toBe('');
  });

  it('an empty address gives the starting state', () => {
    expect(parseSelection('', data, window_)).toEqual(start());
  });

  it('the old ?package= link still works', () => {
    expect(parseSelection('?package=signature', data, window_)).toEqual(initialState(data, 'signature'));
  });

  it('drops what is not allowed: bad dates, dates outside the window, unknown add-ons and zones, odd hours', () => {
    const s = parseSelection(
      '?package=essential&days=2027-03-04:Nonsense,not-a-date,2027-01-02,2030-01-01&hours=abc&addons=ghost,album:7000&zone=Mars',
      data,
      window_,
    );
    expect(s.labels).toEqual({ '2027-03-04': '' }); // unknown label dropped, past and far dates dropped
    expect(s.hours).toBe(6); // not a number: package default
    expect(s.picked).toEqual({ album: 99 });
    expect(s.zone).toBe('Within the city');
  });

  it('hours below what the package includes are raised, above 24 lowered', () => {
    expect(parseSelection('?package=signature&hours=3', data, window_).hours).toBe(8);
    expect(parseSelection('?package=signature&hours=40', data, window_).hours).toBe(24);
  });

  it('keeps only add-ons this package offers', () => {
    expect(parseSelection('?package=signature&addons=album,drone', data, window_).picked).toEqual({
      drone: 1,
    });
  });

  it('keeps at most the maximum number of days', () => {
    const days = Array.from(
      { length: MAX_EVENT_DAYS + 4 },
      (_, i) => `2027-04-${String(i + 1).padStart(2, '0')}`,
    );
    expect(Object.keys(parseSelection(`?days=${days.join(',')}`, data, window_).labels)).toHaveLength(
      MAX_EVENT_DAYS,
    );
  });

  it('an unknown package falls back to the first and ignores the rest safely', () => {
    expect(parseSelection('?package=ghost&hours=9', data, window_).packageId).toBe('essential');
  });
});
