import { describe, expect, it } from 'vitest';
import { paragraphs, photoAlt, storyCount, storyWhereWhen } from './view';

describe('view helpers', () => {
  it('splits paragraphs on blank lines only', () => {
    expect(paragraphs('One\nstill one\n\n  Two  \r\n\r\nThree\n')).toEqual([
      'One\nstill one',
      'Two',
      'Three',
    ]);
    expect(paragraphs('')).toEqual([]);
  });
  it('joins venue and date when present', () => {
    expect(storyWhereWhen({ venue: 'Udaipur', eventDate: '2027-02-14' })).toBe('Udaipur, 14 Feb 2027');
    expect(storyWhereWhen({ venue: null, eventDate: '2027-02-14' })).toBe('14 Feb 2027');
    expect(storyWhereWhen({ venue: null, eventDate: null })).toBe('');
  });
  it('falls back to a descriptive alt', () => {
    expect(photoAlt('', 'Anaya & Rohan', 0)).toBe('Anaya & Rohan, photo 1');
    expect(photoAlt('Bride laughing', 'x', 3)).toBe('Bride laughing');
  });
  it('words story counts', () => {
    expect([0, 1, 4].map(storyCount)).toEqual(['Coming soon', '1 story', '4 stories']);
  });
});
