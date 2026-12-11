import { describe, expect, it } from 'vitest';
import { jpgNames, partsOf } from './download';

describe('customer downloads', () => {
  it('keeps folders, ends in .jpg and never names two files alike', () => {
    expect(jpgNames(['Haldi/a.webp', 'a.png', 'A.jpg', 'a (2).jpg', 'v1.2/photo'])).toEqual([
      'Haldi/a.jpg',
      'a.jpg',
      'A (2).jpg',
      'a (2) (2).jpg',
      'v1.2/photo.jpg',
    ]);
  });
  it('comes in parts of 200', () => {
    const parts = partsOf(Array.from({ length: 401 }, (_, i) => i));
    expect(parts.map((p) => p.length)).toEqual([200, 200, 1]);
    expect(parts.flat()).toHaveLength(401);
    expect(partsOf([])).toEqual([]);
  });
});
