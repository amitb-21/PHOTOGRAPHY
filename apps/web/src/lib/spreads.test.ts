import { describe, expect, it } from 'vitest';
import { spreads } from './spreads';

const P = (id: string) => ({ id, width: 1000, height: 1500 });
const L = (id: string) => ({ id, width: 1500, height: 1000 });
const S = (id: string) => ({ id, width: 1000, height: 1000 });

/** Short form of a result: "full:a pair:b+c aside-left:d" */
const read = (list: { id: string; width: number; height: number }[]) =>
  spreads(list)
    .map((s) =>
      s.kind === 'pair'
        ? `pair:${s.photos[0].id}+${s.photos[1].id}`
        : s.kind === 'full'
          ? `full:${s.photo.id}`
          : `aside-${s.side}:${s.photo.id}`,
    )
    .join(' ');

describe('spreads', () => {
  it('gives a landscape photo the full width', () => expect(read([L('a')])).toBe('full:a'));
  it('puts two portraits side by side', () => expect(read([P('a'), P('b')])).toBe('pair:a+b'));
  it('treats a square like a portrait', () => {
    expect(read([S('a'), P('b')])).toBe('pair:a+b');
    expect(read([S('a')])).toBe('aside-left:a');
  });
  it('gives a lone portrait a block of words, alternating sides', () =>
    expect(read([P('a'), L('b'), P('c'), L('d'), P('e')])).toBe(
      'aside-left:a full:b aside-right:c full:d aside-left:e',
    ));
  it('never reorders to make a pair', () =>
    expect(read([P('a'), L('b'), P('c')])).toBe('aside-left:a full:b aside-right:c'));
  it('splits an odd run into pairs and one aside', () =>
    expect(read([P('a'), P('b'), P('c')])).toBe('pair:a+b aside-left:c'));
  it('uses every photo exactly once, in order', () => {
    const list = [P('a'), S('b'), L('c'), L('d'), P('e'), P('f'), P('g'), L('h')];
    const used = spreads(list).flatMap((s) => (s.kind === 'pair' ? s.photos : [s.photo]));
    expect(used).toEqual(list);
  });
  it('is empty for no photos', () => expect(spreads([])).toEqual([]));
});
