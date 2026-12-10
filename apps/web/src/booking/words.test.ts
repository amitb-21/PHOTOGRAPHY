import { describe, expect, it } from 'vitest';
import { fieldErrors, policyLines, progress } from './words';

describe('words for the customer pages', () => {
  it('keeps the first message per field and rewrites "required"', () => {
    expect(
      fieldErrors([
        { path: ['name'], message: 'required' },
        { path: ['email'], message: 'Enter a valid email address' },
        { path: ['email'], message: 'second' },
      ]),
    ).toEqual({ name: 'Please fill this in', email: 'Enter a valid email address' });
  });

  it('writes the refund tiers as sentences, longest notice first', () => {
    expect(
      policyLines([
        { minDays: 0, pct: 0 },
        { minDays: 60, pct: 100 },
        { minDays: 30, pct: 50 },
      ]),
    ).toEqual([
      '60 days or more before the first day: 100% of what you paid is returned',
      '30 days or more before the first day: 50% of what you paid is returned',
      'Less than 30 days before: 0% of what you paid is returned',
    ]);
    expect(policyLines([{ minDays: 0, pct: 20 }])).toEqual(['Any time: 20% of what you paid is returned']);
  });

  it('places each status on the timeline', () => {
    expect(['pending_payment', 'payment_submitted', 'confirmed', 'cancelled'].map(progress)).toEqual([
      0, 1, 2, -1,
    ]);
  });
});
