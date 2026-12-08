import { describe, expect, it } from 'vitest';
import type { Chapter } from '@studio/shared';
import { bySlot, dateStamp, groupChapters, isNight, rituals } from './story';

const p = (id: string, chapter: Chapter | null = null, width = 3, height = 2) => ({
  id,
  chapter,
  width,
  height,
});

describe('bySlot', () => {
  it('picks the first wide and the first tall photo', () => {
    const shots = [p('a', null, 2, 3), p('b'), p('c', null, 2, 3)];
    expect(bySlot(shots)).toEqual({ wide: shots[1], tall: shots[0] });
  });
  it('makes do with the first photo, and says when there is none', () => {
    const only = p('a');
    expect(bySlot([only])).toEqual({ wide: only, tall: only });
    expect(bySlot([])).toBeNull();
  });
});

describe('groupChapters', () => {
  it('keeps an unmarked story as one nameless group', () => {
    expect(groupChapters([p('a'), p('b')])).toMatchObject([{ chapter: null, name: '' }]);
  });
  it('orders ceremonies as the day goes, with unmarked photos last', () => {
    const groups = groupChapters([p('a', 'pheras'), p('b'), p('c', 'haldi'), p('d', 'pheras')]);
    expect(groups.map((g) => [g.name, g.photos.map((x) => x.id)])).toEqual([
      ['Haldi', ['c']],
      ['Pheras', ['a', 'd']],
      ['And the rest', ['b']],
    ]);
  });
  it('treats sangeet and reception as night', () => {
    expect([isNight('sangeet'), isNight('reception'), isNight('haldi'), isNight(null)]).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('rituals', () => {
  const story = (photos: ReturnType<typeof p>[]) => ({ slug: 's', photos }) as never;
  it('needs all three ceremonies', () => {
    expect(rituals([story([p('a', 'haldi'), p('b', 'mehendi')])])).toEqual([]);
  });
  it('prefers an upright photo for the arch', () => {
    const found = rituals([
      story([p('a', 'haldi'), p('b', 'haldi', 2, 3), p('c', 'mehendi'), p('d', 'pheras')]),
    ]);
    expect(found.map((f) => f.photo.id)).toEqual(['b', 'c', 'd']);
  });
});

describe('dateStamp', () => {
  it('reads like a camera stamp', () => {
    expect(dateStamp('2027-02-14')).toBe("14 02 '27");
    expect(dateStamp(null)).toBe('');
  });
});
