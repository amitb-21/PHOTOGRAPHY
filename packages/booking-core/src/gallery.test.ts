import { describe, expect, it } from 'vitest';
import { extraCost, extraPhotos, galleryCharge, galleryTransition } from './gallery';

const RS = 100; // paise in a rupee

describe('extra photos', () => {
  it('counts only what is over the limit', () => {
    expect(extraPhotos(73, 100)).toBe(0);
    expect(extraPhotos(100, 100)).toBe(0);
    expect(extraPhotos(112, 100)).toBe(12);
    expect(extraPhotos(900, null)).toBe(0);
    expect(() => extraPhotos(-1, 100)).toThrow();
    expect(() => extraPhotos(1.5, 100)).toThrow();
  });
  it('costs the number over times the price; a price of 0 costs nothing', () => {
    expect(extraCost(112, 100, 50 * RS)).toBe(600 * RS);
    expect(extraCost(112, 100, 0)).toBe(0);
    expect(extraCost(112, null, 50 * RS)).toBe(0);
    expect(() => extraCost(1, 0, 0.5)).toThrow();
  });
});

describe('what a submit does to the booking', () => {
  const base = { limit: 100, pricePerExtra: 50 * RS, charged: 0, total: 100_000 * RS, paid: 25_000 * RS };

  it('adds the extra cost to the total', () => {
    expect(galleryCharge({ ...base, picked: 110 })).toEqual({
      extra: 10,
      cost: 500 * RS,
      total: 100_500 * RS,
      charged: 500 * RS,
    });
  });

  it('submitted again, it moves by the difference only: never charged twice', () => {
    const first = galleryCharge({ ...base, picked: 110 });
    const same = galleryCharge({ ...base, picked: 110, total: first.total, charged: first.charged });
    expect(same).toMatchObject({ total: first.total, charged: first.charged });
    const more = galleryCharge({ ...base, picked: 120, total: first.total, charged: first.charged });
    expect(more).toMatchObject({ total: 101_000 * RS, charged: 1_000 * RS });
    const fewer = galleryCharge({ ...base, picked: 90, total: more.total, charged: more.charged });
    expect(fewer).toMatchObject({ total: 100_000 * RS, charged: 0 });
  });

  it('never takes the total below what is already paid, and remembers what stayed on it', () => {
    const paidAll = { ...base, charged: 500 * RS, total: 100_500 * RS, paid: 100_300 * RS };
    const fewer = galleryCharge({ ...paidAll, picked: 100 });
    expect(fewer).toMatchObject({ cost: 0, total: 100_300 * RS, charged: 300 * RS });
    // picking more again later works from what is really on the booking
    const again = galleryCharge({ ...paidAll, picked: 110, total: fewer.total, charged: fewer.charged });
    expect(again).toMatchObject({ total: 100_500 * RS, charged: 500 * RS });
  });

  it('never raises a total just because more than the total was paid', () => {
    const odd = { ...base, charged: 500 * RS, total: 1_000 * RS, paid: 2_000 * RS };
    expect(galleryCharge({ ...odd, picked: 0 }).total).toBe(1_000 * RS);
  });

  it('keeps the owner’s own price changes made in between', () => {
    // the owner gave a discount after the first submit: only the gallery's difference moves
    const next = galleryCharge({ ...base, picked: 120, total: 90_000 * RS, charged: 500 * RS });
    expect(next.total).toBe(90_500 * RS);
  });
});

describe('gallery states', () => {
  it('open can be submitted, submitted can be reopened, deleted is the end', () => {
    expect(galleryTransition('open', 'submit')).toBe('submitted');
    expect(galleryTransition('submitted', 'reopen')).toBe('open');
    expect(galleryTransition('submitted', 'submit')).toBeNull();
    expect(galleryTransition('open', 'reopen')).toBeNull();
    expect(galleryTransition('open', 'delete')).toBe('deleted');
    expect(galleryTransition('submitted', 'delete')).toBe('deleted');
    expect(galleryTransition('deleted', 'reopen')).toBeNull();
  });
});
