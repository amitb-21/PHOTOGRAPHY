import { describe, expect, it } from 'vitest';
import { parseRefundTiers, suggestRefund, validateRefundTiers } from './refund';

const tiers = [
  { minDays: 60, pct: 100 },
  { minDays: 30, pct: 50 },
  { minDays: 0, pct: 0 },
];

describe('refund suggestion', () => {
  const at = (today: string, first: string, paid = 2_500_000) =>
    suggestRefund({ firstEventDay: first, today, verifiedPaid: paid, tiers });

  it('picks the tier with the largest minDays that is not above the days left', () => {
    expect(at('2027-01-01', '2027-04-01')).toMatchObject({ days: 90, pct: 100, amount: 2_500_000 });
    expect(at('2027-01-01', '2027-03-02')).toMatchObject({ days: 60, pct: 100 }); // the boundary belongs to the higher tier
    expect(at('2027-01-01', '2027-03-01')).toMatchObject({ days: 59, pct: 50, amount: 1_250_000 });
    expect(at('2027-01-01', '2027-01-31')).toMatchObject({ days: 30, pct: 50 });
    expect(at('2027-01-01', '2027-01-30')).toMatchObject({ days: 29, pct: 0, amount: 0 });
  });

  it('rounds down to whole paise and gives nothing for an event that has passed', () => {
    expect(
      suggestRefund({ firstEventDay: '2027-03-01', today: '2027-01-01', verifiedPaid: 1_001, tiers }).amount,
    ).toBe(500);
    expect(at('2027-02-01', '2027-01-01')).toMatchObject({ days: -31, pct: 0, amount: 0 });
  });

  it("uses only the booking's own tiers, so a later policy edit changes nothing", () => {
    const frozen = [{ minDays: 0, pct: 10 }];
    expect(
      suggestRefund({ firstEventDay: '2027-06-01', today: '2027-01-01', verifiedPaid: 10_000, tiers: frozen })
        .amount,
    ).toBe(1_000);
  });
});

describe('refund tiers', () => {
  it('accepts a good policy and explains a bad one', () => {
    expect(validateRefundTiers(tiers)).toBeNull();
    expect(validateRefundTiers([])).toMatch(/at least one/);
    expect(validateRefundTiers([{ minDays: 30, pct: 50 }])).toMatch(/0 days/);
    expect(validateRefundTiers([{ minDays: 0, pct: 101 }])).toMatch(/0 to 100/);
    expect(
      validateRefundTiers([
        { minDays: -1, pct: 5 },
        { minDays: 0, pct: 0 },
      ]),
    ).toMatch(/whole numbers/);
    expect(
      validateRefundTiers([
        { minDays: 0, pct: 0 },
        { minDays: 0, pct: 5 },
      ]),
    ).toMatch(/same/);
    expect(
      validateRefundTiers([
        { minDays: 30, pct: 20 },
        { minDays: 0, pct: 80 },
      ]),
    ).toMatch(/bigger refund/);
  });

  it('reads stored JSON and treats anything broken as "no refund"', () => {
    expect(parseRefundTiers(JSON.stringify(tiers))).toEqual(tiers);
    expect(parseRefundTiers('nope')).toEqual([]);
    expect(parseRefundTiers(null)).toEqual([]);
    expect(parseRefundTiers('[{"minDays":5,"pct":5}]')).toEqual([]);
  });
});
