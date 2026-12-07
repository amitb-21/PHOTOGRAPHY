import { describe, expect, it } from 'vitest';
import { instagramUrl, telUrl, whatsappUrl } from './contact';

describe('contact links', () => {
  it('whatsappUrl keeps digits and encodes the message', () => {
    expect(whatsappUrl('+91 98765-43210')).toBe('https://wa.me/919876543210');
    expect(whatsappUrl('919876543210', 'Hi & hello')).toBe(
      'https://wa.me/919876543210?text=Hi%20%26%20hello',
    );
  });
  it('whatsappUrl is empty when there is no usable number', () => {
    expect(whatsappUrl('')).toBe('');
    expect(whatsappUrl('12')).toBe('');
  });
  it('telUrl keeps a leading + and digits only', () => {
    expect(telUrl('+91 (98765) 43210')).toBe('tel:+919876543210');
    expect(telUrl('098765 43210')).toBe('tel:09876543210');
    expect(telUrl('')).toBe('');
    expect(telUrl('abc')).toBe('');
  });
  it('instagramUrl accepts handles and https URLs only', () => {
    expect(instagramUrl('@aarambh.studio')).toBe('https://instagram.com/aarambh.studio');
    expect(instagramUrl('https://instagram.com/x')).toBe('https://instagram.com/x');
    expect(instagramUrl('javascript:alert(1)')).toBe('https://instagram.com/javascriptalert1');
    expect(instagramUrl('')).toBe('');
  });
});
