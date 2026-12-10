import { describe, expect, it } from 'vitest';
import { widthAt } from './photos';

describe('srcset widths', () => {
  it('are real pixel widths for landscape, portrait and small originals', () => {
    expect([640, 960, 1280, 2048].map((s) => widthAt({ width: 2048, height: 1365 }, s))).toEqual([
      640, 960, 1280, 2048,
    ]);
    expect([640, 960, 1280, 2048].map((s) => widthAt({ width: 1365, height: 2048 }, s))).toEqual([
      427, 640, 853, 1365,
    ]);
    expect([640, 960, 1280, 2048].map((s) => widthAt({ width: 900, height: 600 }, s))).toEqual([
      640, 900, 900, 900,
    ]);
  });
});
