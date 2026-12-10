/**
 * Booking codes: the prefix from settings plus 8 characters from an unambiguous alphabet (no 0, O, 1, I or L), for
 * example AS-7K3M9QX2. The code is the customer's only key to their booking page, so it is random, never a counter.
 */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export const isValidCodePrefix = (prefix: string) => /^[A-Z0-9]{2,4}$/.test(prefix);

/**
 * `random(n)` returns n random bytes (crypto.getRandomValues in the Worker, a fixed list in tests).
 * Bytes at or above the largest multiple of the alphabet size are skipped, so every character is equally likely.
 */
export function generateBookingCode(prefix: string, random: (n: number) => Uint8Array): string {
  if (!isValidCodePrefix(prefix)) throw new RangeError(`Bad code prefix: "${prefix}"`);
  const size = CODE_ALPHABET.length;
  const limit = 256 - (256 % size);
  let chars = '';
  while (chars.length < CODE_LENGTH) {
    for (const b of random(CODE_LENGTH * 2)) {
      if (b < limit && chars.length < CODE_LENGTH) chars += CODE_ALPHABET[b % size];
    }
  }
  return `${prefix}-${chars}`;
}

/** What a customer typed or pasted, tidied for lookup. */
export const normalizeBookingCode = (input: string) => input.trim().toUpperCase().replace(/\s+/g, '');

export const looksLikeBookingCode = (code: string) =>
  new RegExp(`^[A-Z0-9]{2,4}-[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(code);

/** The public booking page shows only the last 4 digits of the phone number. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '•'.repeat(digits.length);
  return '•'.repeat(digits.length - 4) + digits.slice(-4);
}
