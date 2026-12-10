import { ApiError } from './http';

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * What is stored instead of an IP address: HMAC-SHA256 of the address with a secret (IP_HASH_SECRET). A plain hash of
 * an IPv4 address (only about 4 billion of them) can be reversed by trying them all; without the secret an HMAC cannot.
 * The same address with the same secret always gives the same value, which is all the "2 unpaid bookings per IP"
 * limit needs.
 */
export async function hashIp(secret: string | undefined, ip: string): Promise<string> {
  if (!secret || secret.length < 16)
    throw new ApiError(
      500,
      'COMMON_MISCONFIGURED',
      'IP_HASH_SECRET is missing or too short (16 characters at least)',
    );
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip)));
}
