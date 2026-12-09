import { describe, expect, it } from 'vitest';
import { normalizePhone } from './phone';

describe('phone numbers', () => {
  it('Indian mobile numbers become 10 digits however they were typed', () => {
    for (const typed of [
      '9876543210',
      '98765 43210',
      '+91 98765 43210',
      '+919876543210',
      '09876543210',
      '91-9876543210',
      ' (98765) 43210 ',
    ])
      expect(normalizePhone(typed)).toBe('9876543210');
  });
  it('a number from abroad keeps its +', () => {
    expect(normalizePhone('+44 7911 123456')).toBe('+447911123456');
    expect(normalizePhone('+1 (415) 555-0132')).toBe('+14155550132');
  });
  it('refuses what is not a phone number', () => {
    for (const bad of [
      '',
      'abc',
      '12345',
      '5876543210',
      '98765432',
      '98765432101',
      '+12',
      '+0123456789',
      '0000000000',
    ])
      expect(normalizePhone(bad)).toBeNull();
  });
});
