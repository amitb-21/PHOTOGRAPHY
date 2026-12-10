/** Encrypts short values the owner must be able to read again (a gallery PIN): AES-256-GCM, key from a secret. */
const enc = new TextEncoder();

const toText = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const toBytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const keyFrom = async (secret: string) =>
  crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', enc.encode(secret)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );

export async function seal(secret: string, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(secret), enc.encode(value));
  return `${toText(iv)}.${toText(new Uint8Array(data))}`;
}

/** The value, or null when it was not sealed with this secret. */
export async function unseal(secret: string, sealed: string): Promise<string | null> {
  const [iv, data] = sealed.split('.');
  if (!iv || !data) return null;
  try {
    const out = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toBytes(iv) },
      await keyFrom(secret),
      toBytes(data),
    );
    return new TextDecoder().decode(out);
  } catch {
    return null;
  }
}
