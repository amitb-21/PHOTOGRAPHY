/**
 * A customer's pass to one gallery, in a signed cookie: nothing is stored. It names no one, only says "the right PIN
 * was typed for this gallery", and stops working when the PIN changes (`pinVersion`).
 */
export const PASS_DAYS = 30;
export const PASS_COOKIE = 'gallery';

const enc = new TextEncoder();

async function sign(secret: string, text: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
  return btoa(String.fromCharCode(...mac));
}

/** Compares without stopping at the first difference. */
export function sameText(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}

const subject = (galleryId: string, pinVersion: number, expires: number) =>
  `gallery-pass:${galleryId}:${pinVersion}:${expires}`;

export async function makePass(secret: string, galleryId: string, pinVersion: number, now: number) {
  const expires = now + PASS_DAYS * 86_400_000;
  return `${expires}.${await sign(secret, subject(galleryId, pinVersion, expires))}`;
}

export async function passIsGood(
  secret: string,
  pass: string | undefined,
  galleryId: string,
  pinVersion: number,
  now: number,
) {
  const dot = (pass ?? '').indexOf('.');
  const until = Number(pass?.slice(0, dot));
  if (dot < 1 || !Number.isSafeInteger(until) || until <= now) return false;
  return sameText(pass!.slice(dot + 1), await sign(secret, subject(galleryId, pinVersion, until)));
}
