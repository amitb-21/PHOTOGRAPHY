import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSaver, type SaveState } from './saver';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(fail: () => unknown = () => undefined, fatal = () => false) {
  const sent: { add: string[]; remove: string[] }[] = [];
  const states: SaveState[] = [];
  const saver = createSaver({
    async send(c) {
      const err = fail();
      if (err) throw err;
      sent.push(c);
    },
    onState: (s) => states.push(s),
    fatal,
  });
  return { saver, sent, states };
}

describe('saving the hearts', () => {
  it('sends taps made close together in one go, with the last word on each photo', async () => {
    const { saver, sent, states } = setup();
    saver.set('a', true);
    saver.set('b', true);
    saver.set('a', false);
    expect(saver.pending()).toBe(true);
    await vi.advanceTimersByTimeAsync(800);
    expect(sent).toEqual([{ add: ['b'], remove: ['a'] }]);
    expect(states.at(-1)).toBe('saved');
    expect(saver.pending()).toBe(false);
  });

  it('leaves two seconds between sends', async () => {
    const { saver, sent } = setup();
    saver.set('a', true);
    await vi.advanceTimersByTimeAsync(800);
    saver.set('b', true);
    await vi.advanceTimersByTimeAsync(1900);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(sent).toHaveLength(2);
  });

  it('saves every few seconds even while the tapping goes on', async () => {
    const { saver, sent } = setup();
    for (let i = 0; i < 20; i++) {
      saver.set(`p${i}`, true);
      await vi.advanceTimersByTimeAsync(500); // never a quiet moment
    }
    expect(sent.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps a failed save and tries again until it goes', async () => {
    let offline = true;
    const { saver, sent, states } = setup(() => (offline ? new Error('offline') : undefined));
    saver.set('a', true);
    await vi.advanceTimersByTimeAsync(800);
    expect(states.at(-1)).toBe('retrying');
    saver.set('b', true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(0);
    offline = false;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(sent.flatMap((s) => s.add).sort()).toEqual(['a', 'b']);
    expect(states.at(-1)).toBe('saved');
  });

  it('drops the taps when the gallery no longer takes them', async () => {
    const { saver, sent } = setup(
      () => new Error('locked'),
      () => true,
    );
    saver.set('a', true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(0);
    expect(saver.pending()).toBe(false);
  });

  it('on leaving the page, sends the rest without waiting for the save in progress', async () => {
    const sent: string[][] = [];
    const saver = createSaver({
      send: (c) => {
        sent.push(c.add);
        return new Promise<void>(() => {}); // the first save is still on its way
      },
      onState: () => {},
      fatal: () => false,
    });
    saver.set('a', true);
    await vi.advanceTimersByTimeAsync(800);
    saver.set('b', true);
    saver.leave();
    expect(sent).toEqual([['a'], ['b']]);
  });

  it('can be told to send at once', async () => {
    const { saver, sent } = setup();
    saver.set('a', true);
    await saver.flush();
    expect(sent).toHaveLength(1);
  });
});
