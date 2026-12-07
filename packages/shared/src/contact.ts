/** wa.me link: digits only with country code (e.g. 919876543210). Empty when no number is set. */
export function whatsappUrl(number: string, message?: string): string {
  const digits = number.replace(/\D/g, '');
  if (digits.length < 8) return '';
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

/** tel: link that keeps only a leading + and digits. Empty when no usable number. */
export function telUrl(phone: string): string {
  const cleaned = phone.trim().replace(/(?!^\+)[^\d]/g, '');
  return cleaned.replace(/\D/g, '').length >= 7 ? `tel:${cleaned}` : '';
}

/** instagram handle or URL -> profile URL ('' if empty). */
export function instagramUrl(value: string): string {
  const v = value.trim();
  if (!v) return '';
  if (/^https:\/\//i.test(v)) return v;
  return `https://instagram.com/${v.replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, '')}`;
}
