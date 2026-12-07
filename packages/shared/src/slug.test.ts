import { describe, expect, it } from 'vitest';
import { slugify, uniqueSlug } from './slug';

describe('slugify', () => {
  it('makes tidy ascii slugs', () => {
    expect(slugify('Anaya & Rohan — Udaipur!')).toBe('anaya-and-rohan-udaipur');
    expect(slugify('  Café Déjà Vu ')).toBe('cafe-deja-vu');
  });
  it('falls back for non-latin or empty titles', () => {
    expect(slugify('हल्दी')).toBe('untitled');
    expect(slugify('')).toBe('untitled');
  });
  it('caps length without a trailing hyphen', () => {
    const s = slugify('a'.repeat(79) + ' bbbb');
    expect(s.length).toBeLessThanOrEqual(80);
    expect(s.endsWith('-')).toBe(false);
  });
  it('uniqueSlug appends the first free number', () => {
    expect(uniqueSlug('haldi', [])).toBe('haldi');
    expect(uniqueSlug('haldi', ['haldi'])).toBe('haldi-2');
    expect(uniqueSlug('haldi', ['haldi', 'haldi-2', 'haldi-3'])).toBe('haldi-4');
  });
});
