/**
 * Phone numbers are stored in one form so the "2 unpaid bookings per phone" limit cannot be dodged by typing the
 * same number differently. Indian mobile numbers become 10 digits (a leading +91, 91 or 0 is dropped); a number from
 * abroad must start with + and keeps it. Anything else is not accepted.
 */
export function normalizePhone(input: string): string | null {
  const text = input.trim();
  const international = text.startsWith('+');
  let digits = text.replace(/\D/g, '');
  if (international && digits.startsWith('91') && digits.length === 12) return indian(digits.slice(2));
  if (international)
    return digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0') ? `+${digits}` : null;
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return indian(digits);
}

const indian = (digits: string) => (/^[6-9]\d{9}$/.test(digits) ? digits : null);
