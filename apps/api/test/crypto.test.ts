import { describe, expect, it } from 'vitest';
import {
  MAX_ITERATIONS,
  hashPassword,
  randomToken,
  sha256Hex,
  timingSafeEqual,
  verifyPassword,
} from '../src/lib/crypto';

describe('PBKDF2 password hashing', () => {
  it('verifies the right password and rejects the wrong one', async () => {
    const h = await hashPassword('s3cret-passphrase', 1000);
    expect(await verifyPassword('s3cret-passphrase', h)).toBe(true);
    expect(await verifyPassword('s3cret-passphrasf', h)).toBe(false);
  });
  it('salts every hash', async () => {
    const a = await hashPassword('same', 1000);
    const b = await hashPassword('same', 1000);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });
  it('uses the iteration count stored with the hash', async () => {
    const h = await hashPassword('pw', 2000);
    expect(await verifyPassword('pw', h)).toBe(true);
    expect(await verifyPassword('pw', { ...h, iterations: 2001 })).toBe(false);
  });
  it('refuses counts workerd cannot run', async () => {
    await expect(hashPassword('pw', MAX_ITERATIONS + 1)).rejects.toThrow(RangeError);
    await expect(hashPassword('pw', 0)).rejects.toThrow(RangeError);
  });
  it('helpers behave', async () => {
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(timingSafeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(randomToken()).not.toBe(randomToken());
  });
});
