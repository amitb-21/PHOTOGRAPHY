import { describe, expect, it } from 'vitest';
import { picFrame, picImageStyle, picLoading } from './pic';

describe('picFrame', () => {
  it('is empty when there is nothing to say', () => expect(picFrame()).toBeUndefined());
  it('joins the shape and the extra style', () =>
    expect(picFrame('3/4', '--x:1')).toBe('aspect-ratio:3/4;--x:1'));
  it('works with only one of them', () => {
    expect(picFrame('1/1')).toBe('aspect-ratio:1/1');
    expect(picFrame(undefined, '--x:1')).toBe('--x:1');
  });
});

describe('picImageStyle', () => {
  it('only crops cover photos, at the focal point', () => {
    expect(picImageStyle(false, 0.2, 0.3)).toBeUndefined();
    expect(picImageStyle(true, 0.2, 0.3)).toBe('object-position:20% 30%');
  });
  it('uses the default focal point when none is set', () => {
    expect(picImageStyle(true)).toBe('object-position:50% 35%');
  });
});

describe('picLoading', () => {
  it('is lazy by default, eager when asked, and high priority for the big one', () => {
    expect(picLoading()).toEqual({ loading: 'lazy', fetchpriority: undefined });
    expect(picLoading(true)).toEqual({ loading: 'eager', fetchpriority: undefined });
    expect(picLoading(false, true)).toEqual({ loading: 'eager', fetchpriority: 'high' });
  });
});
