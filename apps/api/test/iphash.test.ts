import { describe, expect, it } from 'vitest';
import { hashIp } from '../src/lib/iphash';

const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

describe('IP hash (HMAC-SHA256 with a secret)', () => {
  const a = 'secret-number-one-0123456789';
  const b = 'secret-number-two-0123456789';

  it('the same IP with different secrets gives different hashes', async () => {
    expect(await hashIp(a, '203.0.113.7')).not.toBe(await hashIp(b, '203.0.113.7'));
  });
  it('the same IP and secret always give the same hash, different IPs give different ones', async () => {
    expect(await hashIp(a, '203.0.113.7')).toBe(await hashIp(a, '203.0.113.7'));
    expect(await hashIp(a, '203.0.113.7')).not.toBe(await hashIp(a, '203.0.113.8'));
  });
  it('is 64 hex characters and is not the plain SHA-256 of the address, which could be brute-forced', async () => {
    const h = await hashIp(a, '203.0.113.7');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toBe(await sha256('203.0.113.7'));
  });
  it('refuses to work without a proper secret (never falls back to an unkeyed hash)', async () => {
    await expect(hashIp(undefined, '1.2.3.4')).rejects.toMatchObject({
      code: 'COMMON_MISCONFIGURED',
      status: 500,
    });
    await expect(hashIp('', '1.2.3.4')).rejects.toMatchObject({ code: 'COMMON_MISCONFIGURED' });
    await expect(hashIp('short', '1.2.3.4')).rejects.toMatchObject({ code: 'COMMON_MISCONFIGURED' });
  });
});
