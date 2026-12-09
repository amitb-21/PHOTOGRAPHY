import { describe, expect, it } from 'vitest';
import {
  CODE_ALPHABET,
  generateBookingCode,
  looksLikeBookingCode,
  maskPhone,
  normalizeBookingCode,
} from './bookingCode';

const fixed = (bytes: number[]) => () => Uint8Array.from(bytes);

describe('booking code', () => {
  it('has no look-alike characters', () => {
    expect(CODE_ALPHABET).toHaveLength(31);
    for (const c of '01OIL') expect(CODE_ALPHABET).not.toContain(c);
  });
  it('is the prefix plus 8 characters from the alphabet', () => {
    const code = generateBookingCode('AS', fixed([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]));
    expect(code).toBe('AS-ABCDEFGH');
    expect(looksLikeBookingCode(code)).toBe(true);
  });
  it('skips biased bytes so every character is equally likely, and asks for more when needed', () => {
    let calls = 0;
    const code = generateBookingCode('AS', () => {
      calls++;
      return calls === 1
        ? Uint8Array.from(new Array(16).fill(255))
        : Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0, 0, 0]);
    });
    expect(calls).toBe(2);
    expect(code).toBe('AS-ABCDEFGH');
  });
  it('real random codes are well-formed and different', () => {
    const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));
    const codes = new Set(Array.from({ length: 200 }, () => generateBookingCode('AS', rnd)));
    expect(codes.size).toBe(200);
    for (const c of codes) expect(looksLikeBookingCode(c)).toBe(true);
  });
  it('rejects a bad prefix', () => {
    expect(() => generateBookingCode('a', fixed([0]))).toThrow();
    expect(() => generateBookingCode('TOOLONG', fixed([0]))).toThrow();
  });
  it('tidies what a customer pasted', () => {
    expect(normalizeBookingCode('  as-7k3m 9qx2 ')).toBe('AS-7K3M9QX2');
    expect(looksLikeBookingCode('AS-7K3M9QX2')).toBe(true);
    expect(looksLikeBookingCode('AS-7K3M9QX0')).toBe(false); // 0 is not in the alphabet
    expect(looksLikeBookingCode('AS-7K3M9Q')).toBe(false);
  });
});

describe('phone mask', () => {
  it('shows only the last 4 digits', () => {
    expect(maskPhone('+91 98765 43210')).toBe('••••••••3210');
    expect(maskPhone('9876543210')).toBe('••••••3210');
    expect(maskPhone('3210')).toBe('3210');
    expect(maskPhone('12')).toBe('••');
    expect(maskPhone('')).toBe('');
  });
});
