import { describe, expect, it } from 'vitest';
import { move, siteMessage, videoProvider } from './status';

describe('admin helpers', () => {
  it('says when the site will change', () => {
    expect(siteMessage({ pending: false })).toBe('Saved. The site updates in about 2 minutes.');
    expect(siteMessage({ pending: true })).toBe('Saved. The site updates in about 7 minutes.');
    expect(siteMessage(null)).toBe('Saved. The site will update shortly.');
  });
  it('detects the video provider from the link', () => {
    expect(videoProvider(' https://youtu.be/abc ')).toBe('youtube');
    expect(videoProvider('https://m.youtube.com/watch?v=abc')).toBe('youtube');
    expect(videoProvider('https://vimeo.com/123')).toBe('vimeo');
    expect(videoProvider('https://example.com/x')).toBeNull();
    expect(videoProvider('hello')).toBeNull();
  });
  it('moves list items within bounds', () => {
    expect(move([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
  });
});
