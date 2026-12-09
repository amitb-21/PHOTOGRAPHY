import { describe, expect, it } from 'vitest';
import { EstimateError, estimate, type PriceAddon, type PricePackage, type TravelZone } from './pricing';

const pkg: PricePackage = {
  basePrice: 100_000_00,
  extraDayPrice: 60_000_00,
  extraHourPrice: 5_000_00,
  includedHours: 6,
};
const addons: PriceAddon[] = [
  { id: 'drone', name: 'Drone', pricingType: 'flat', unitPrice: 8_000_00 },
  { id: 'album', name: 'Album pages', pricingType: 'per_unit', unitPrice: 1_000_00 },
  { id: 'second', name: 'Second photographer', pricingType: 'per_hour', unitPrice: 1_000_00 },
  { id: 'film', name: 'Film crew', pricingType: 'per_day', unitPrice: 25_000_00 },
];
const zones: TravelZone[] = [
  { name: 'Within city', price: 0 },
  { name: 'Up to 50 km', price: 2_000_00 },
  { name: 'Outstation', price: null },
];
const adv = { mode: 'percent' as const, value: 25 };
const run = (o: Partial<Parameters<typeof estimate>[4]> = {}, p = pkg) =>
  estimate(p, addons, zones, adv, { dates: ['2027-02-10'], hours: 6, addons: [], ...o });

describe('estimate', () => {
  it('one day at the included hours is the base price', () => {
    const e = run();
    expect(e.total).toBe(100_000_00);
    expect(e.advanceDue).toBe(25_000_00);
    expect(e.lines.map((l) => l.key)).toEqual(['package']);
  });

  it('counts distinct dates: the same date twice is one team day', () => {
    expect(run({ dates: ['2027-02-10', '2027-02-10'] }).total).toBe(100_000_00);
    expect(run({ dates: ['2027-02-10', '2027-02-11', '2027-02-12'] }).total).toBe(100_000_00 + 2 * 60_000_00);
  });

  it('prices extra hours per day, on every day', () => {
    const e = run({ dates: ['2027-02-10', '2027-02-11'], hours: 8 });
    expect(e.extraHours).toBe(2);
    expect(e.total).toBe(100_000_00 + 60_000_00 + 2 * 2 * 5_000_00);
  });

  it('treats hours below the included hours as the included hours', () => {
    expect(run({ hours: 3 }).total).toBe(100_000_00);
    expect(run({ hours: 3 }).hours).toBe(6);
  });

  it('prices each add-on type', () => {
    const dates = ['2027-02-10', '2027-02-11'];
    const total = (id: string, qty = 1) =>
      run({ dates, hours: 8, addons: [{ id, qty }] }).lines.at(-1)!.amount;
    expect(total('drone')).toBe(8_000_00);
    expect(total('album', 3)).toBe(3_000_00);
    expect(total('second')).toBe(1_000_00 * 8 * 2);
    expect(total('film')).toBe(25_000_00 * 2);
  });

  it('rejects unknown add-ons, bad quantities and a quantity on a non-unit add-on', () => {
    expect(() => run({ addons: [{ id: 'nope', qty: 1 }] })).toThrow(EstimateError);
    expect(() => run({ addons: [{ id: 'album', qty: 0 }] })).toThrow(/Quantity/);
    expect(() => run({ addons: [{ id: 'drone', qty: 2 }] })).toThrow(/not priced per unit/);
    expect(() =>
      run({
        addons: [
          { id: 'drone', qty: 1 },
          { id: 'drone', qty: 1 },
        ],
      }),
    ).toThrow(/twice/);
  });

  it('adds a priced travel zone, adds nothing for a free zone', () => {
    expect(run({ travelZone: 'Up to 50 km' }).total).toBe(102_000_00);
    const free = run({ travelZone: 'Within city' });
    expect(free.total).toBe(100_000_00);
    expect(free.travelQuoted).toBe(false);
  });

  it('a quoted zone adds no amount, never shows as zero travel, and says so', () => {
    const e = run({ travelZone: 'Outstation' });
    expect(e.travelQuoted).toBe(true);
    expect(e.total).toBe(100_000_00);
    expect(e.lines.at(-1)).toMatchObject({ key: 'travel', detail: 'Quoted by the studio', amount: 0 });
  });

  it('rejects a zone that is not in the list and a bad number of hours', () => {
    expect(() => run({ travelZone: 'Moon' })).toThrow(/travel zones/);
    expect(() => run({ hours: 0 })).toThrow(EstimateError);
    expect(() => run({ hours: 25 })).toThrow(EstimateError);
    expect(() => run({ dates: [] })).toThrow(/at least one/);
  });

  it('works out the advance: percent rounds down, fixed is capped at the total, a package override wins', () => {
    expect(run({ addons: [{ id: 'drone', qty: 1 }] }).advanceDue).toBe(27_000_00);
    expect(
      estimate({ ...pkg, basePrice: 1_001 }, addons, zones, adv, {
        dates: ['2027-02-10'],
        hours: 6,
        addons: [],
      }).advanceDue,
    ).toBe(250);
    expect(
      estimate(
        pkg,
        addons,
        zones,
        { mode: 'fixed', value: 500_000_00 },
        { dates: ['2027-02-10'], hours: 6, addons: [] },
      ).advanceDue,
    ).toBe(100_000_00);
    expect(run({}, { ...pkg, advanceMode: 'fixed', advanceValue: 10_000_00 }).advanceDue).toBe(10_000_00);
  });

  it('keeps every amount a whole number of paise', () => {
    const e = run({ dates: ['2027-02-10', '2027-02-11'], hours: 9, travelZone: 'Up to 50 km' });
    for (const l of e.lines) expect(Number.isInteger(l.amount)).toBe(true);
    expect(e.total).toBe(e.lines.reduce((s, l) => s + l.amount, 0));
  });
});
