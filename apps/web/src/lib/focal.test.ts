import { describe, expect, it } from 'vitest';
import { objectPosition, orientation } from './focal';

describe('objectPosition', () => {
  it('defaults to centre across and a third down', () => {
    expect(objectPosition()).toBe('50% 35%');
    expect(objectPosition(null, null)).toBe('50% 35%');
  });
  it('turns 0 to 1 into percentages', () => {
    expect(objectPosition(0, 1)).toBe('0% 100%');
    expect(objectPosition(0.333, 0.6667)).toBe('33.3% 66.7%');
  });
  it('keeps values inside the picture', () => expect(objectPosition(-2, 5)).toBe('0% 100%'));
  it('ignores a value that is not a number', () => expect(objectPosition(NaN, 0.2)).toBe('50% 20%'));
});

describe('orientation', () => {
  it('names the three shapes', () => {
    expect(orientation(3000, 2000)).toBe('landscape');
    expect(orientation(2000, 3000)).toBe('portrait');
    expect(orientation(2000, 2000)).toBe('square');
    expect(orientation(1080, 1000)).toBe('square');
  });
});
