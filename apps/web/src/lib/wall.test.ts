import { describe, expect, it, vi } from 'vitest';

vi.mock('./site', () => ({
  api: { story: (slug: string) => Promise.resolve({ photos: [`${slug}1`, `${slug}2`] }) },
}));
const { photosOf, rowsOf } = await import('./wall');

describe('photo wall', () => {
  it('takes one photo from each story in turn, up to the limit', async () => {
    const stories = [{ slug: 'a' }, { slug: 'b' }] as never;
    expect(await photosOf(stories)).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(await photosOf(stories, 3)).toEqual(['a1', 'b1', 'a2']);
  });

  it('fills every row, repeating photos when there are few', () => {
    expect(rowsOf(['a', 'b', 'c'], 2, 3)).toEqual([
      ['a', 'c', 'b'],
      ['b', 'a', 'c'],
    ]);
    expect(rowsOf([], 3, 4)).toEqual([]);
  });
});
