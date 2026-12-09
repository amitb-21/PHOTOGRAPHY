import { describe, expect, it, vi } from 'vitest';
import { createMotion, defineEffect, readOptions, type Effect } from './registry';

type Fake = { dataset: Record<string, string | undefined> };
const el = (effect: string, options?: object): Fake => ({
  dataset: { effect, effectOptions: options ? JSON.stringify(options) : undefined },
});
const root = (...els: Fake[]) => ({ querySelectorAll: () => els }) as unknown as ParentNode;
const env = (reduced = false, warn = vi.fn()) => ({ reducedMotion: () => reduced, warn });
const effects = (...e: unknown[]) => e as Effect<never>[];

describe('readOptions', () => {
  it('reads the options of one effect and ignores the rest', () => {
    const e = el('a b', { a: { x: 1 }, b: { y: 2 } });
    expect(readOptions(e as never, 'a')).toEqual({ x: 1 });
    expect(readOptions(e as never, 'c')).toEqual({});
  });
  it('survives broken JSON', () => {
    expect(readOptions({ dataset: { effectOptions: '{nope' } } as never, 'a')).toEqual({});
  });
});

describe('bind', () => {
  it('starts each named effect on its element with its options and position', () => {
    const init = vi.fn();
    const m = createMotion(effects(defineEffect({ name: 'tilt', init })), env());
    const first = el('tilt', { tilt: { deg: 3 } });
    const second = el('tilt');
    m.bind({ root: root(first, second) });
    expect(init).toHaveBeenNthCalledWith(
      1,
      first,
      { deg: 3 },
      expect.objectContaining({ index: 0, count: 2 }),
    );
    expect(init).toHaveBeenNthCalledWith(2, second, {}, expect.objectContaining({ index: 1, count: 2 }));
  });

  it('runs several effects named on one element', () => {
    const log: string[] = [];
    const m = createMotion(
      effects(
        defineEffect({ name: 'a', init: () => void log.push('a') }),
        defineEffect({ name: 'b', init: () => void log.push('b') }),
      ),
      env(),
    );
    m.bind({ root: root(el('a  b')) });
    expect(log).toEqual(['a', 'b']);
  });

  it('starts in order (lower first), then page order', () => {
    const log: string[] = [];
    const make = (name: string, order?: number) =>
      defineEffect({ name, order, init: () => void log.push(name) });
    const m = createMotion(effects(make('late', 50), make('early', 1), make('plain')), env());
    m.bind({ root: root(el('plain'), el('late'), el('early')) });
    expect(log).toEqual(['early', 'late', 'plain']);
  });

  it('skips effects under reduced motion unless they say they cope', () => {
    const skipped = vi.fn();
    const runs = vi.fn();
    const m = createMotion(
      effects(
        defineEffect({ name: 'move', init: skipped }),
        defineEffect({ name: 'toggle', reducedMotion: 'run', init: runs }),
      ),
      env(true),
    );
    m.bind({ root: root(el('move'), el('toggle')) });
    expect(skipped).not.toHaveBeenCalled();
    expect(runs).toHaveBeenCalledOnce();
  });

  it('binding twice does not start an effect twice', () => {
    const init = vi.fn();
    const m = createMotion(effects(defineEffect({ name: 'a', init })), env());
    const page = root(el('a'));
    m.bind({ root: page });
    m.bind({ root: page });
    expect(init).toHaveBeenCalledOnce();
  });

  it('can start only some effects', () => {
    const a = vi.fn();
    const b = vi.fn();
    const m = createMotion(
      effects(defineEffect({ name: 'a', init: a }), defineEffect({ name: 'b', init: b })),
      env(),
    );
    m.bind({ root: root(el('a b')), only: ['b'] });
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledOnce();
  });

  it('warns about an unknown name and carries on; a failing effect does not stop the others', () => {
    const warn = vi.fn();
    const ok = vi.fn();
    const m = createMotion(
      effects(
        defineEffect({
          name: 'bad',
          init: () => {
            throw new Error('boom');
          },
        }),
        defineEffect({ name: 'ok', init: ok }),
      ),
      env(false, warn),
    );
    m.bind({ root: root(el('nope bad ok')) });
    expect(ok).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('plays effects straight away, or after `ready`', async () => {
    const play = vi.fn();
    const m = createMotion(effects(defineEffect({ name: 'a', init: () => ({ play }) })), env());
    m.bind({ root: root(el('a')) });
    expect(play).toHaveBeenCalledOnce();

    play.mockClear();
    let open!: () => void;
    const ready = new Promise<void>((r) => (open = r));
    m.bind({ root: root(el('a')), ready });
    expect(play).not.toHaveBeenCalled();
    open();
    await ready;
    await Promise.resolve();
    expect(play).toHaveBeenCalledOnce();
  });

  it('plays even when `ready` fails (a broken intro must not leave the page hidden)', async () => {
    const play = vi.fn();
    const m = createMotion(effects(defineEffect({ name: 'a', init: () => ({ play }) })), env());
    const ready = Promise.reject(new Error('intro broke'));
    m.bind({ root: root(el('a')), ready });
    await ready.catch(() => {});
    await Promise.resolve();
    expect(play).toHaveBeenCalledOnce();
  });
});

describe('destroy', () => {
  it('calls destroy and reverts the scope, and lets the element bind again', () => {
    const destroy = vi.fn();
    const revert = vi.fn();
    const init = vi.fn(() => ({ destroy }));
    const m = createMotion(effects(defineEffect({ name: 'a', init })), {
      ...env(),
      scope: () => ({ run: (fn) => fn(), revert }),
    });
    const page = root(el('a'));
    m.bind({ root: page });
    m.destroy(page);
    expect(destroy).toHaveBeenCalledOnce();
    expect(revert).toHaveBeenCalledOnce();
    m.bind({ root: page });
    expect(init).toHaveBeenCalledTimes(2);
  });
});

it('refuses two effects with the same name', () => {
  const a = defineEffect({ name: 'a', init() {} });
  expect(() => createMotion(effects(a, a), env())).toThrow(/twice/);
});
