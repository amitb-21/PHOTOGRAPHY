/**
 * The effect registry. An effect is a module with `init(element, options, context)`; the page names it in
 * markup with `data-effect="name"` (several names separated by spaces) and the registry starts it.
 * Pure: no GSAP and no `window` here, so it is unit-tested with stand-in elements.
 */
export interface EffectContext {
  /** Position of this element among the elements bound to the same effect, in page order. */
  index: number;
  count: number;
  /** Run code inside the effect's scope, so `destroy()` also undoes tweens created later (after an await). */
  run<T>(fn: () => T): T;
}
export interface EffectInstance {
  /** Called once `ready` has resolved (or straight away when there is none). Effects that wait for the intro use this. */
  play?(): void | Promise<void>;
  /** Undo everything the effect did. */
  destroy?(): void;
}
export interface Effect<O extends object = Record<string, never>> {
  name: string;
  /** Lower starts first among everything bound together. Pinned sections must start top to bottom. Default 100. */
  order?: number;
  /** `skip` (default): not started under prefers-reduced-motion. `run`: the effect copes with it itself. */
  reducedMotion?: 'skip' | 'run';
  init(el: HTMLElement, options: O, context: EffectContext): EffectInstance | void;
}
/** Helps TypeScript keep the option type of an effect. */
export const defineEffect = <O extends object = Record<string, never>>(effect: Effect<O>) => effect;

export interface BindOptions {
  root?: ParentNode;
  /** Start only these effects. */
  only?: string[];
  /** Effects with a `play()` wait for this before playing (e.g. the shutter intro). */
  ready?: Promise<unknown>;
}
export interface MotionEnv {
  reducedMotion: () => boolean;
  /** Creates a scope for one element's effect: what runs inside can be reverted together. */
  scope?: (el: HTMLElement) => { run<T>(fn: () => T): T; revert(): void };
  warn?: (message: string, error: unknown) => void;
}

/** The options of one effect on one element: `data-effect-options='{"fly-in":{"tilt":-3}}'`. */
export function readOptions(el: { dataset: DOMStringMap }, name: string): Record<string, unknown> {
  const raw = el.dataset.effectOptions;
  if (!raw) return {};
  try {
    const all = JSON.parse(raw) as Record<string, unknown>;
    const mine = all[name];
    return mine && typeof mine === 'object' ? (mine as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function createMotion(effects: Effect<never>[], env: MotionEnv) {
  const byName = new Map<string, Effect<never>>();
  for (const e of effects) {
    if (byName.has(e.name)) throw new Error(`Effect "${e.name}" is registered twice`);
    byName.set(e.name, e);
  }
  const bound = new WeakMap<object, Map<string, () => void>>();

  function bind({ root = document, only, ready }: BindOptions = {}) {
    const found: { effect: Effect<never>; el: HTMLElement; at: number }[] = [];
    const reduced = env.reducedMotion();
    let at = 0;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-effect]'))) {
      at++;
      for (const name of (el.dataset.effect ?? '').split(/\s+/).filter(Boolean)) {
        const effect = byName.get(name);
        if (!effect) {
          env.warn?.(`Unknown effect "${name}"`, el);
          continue;
        }
        if (only && !only.includes(name)) continue;
        if (reduced && effect.reducedMotion !== 'run') continue;
        if (bound.get(el)?.has(name)) continue; // binding twice does nothing
        found.push({ effect, el, at });
      }
    }
    found.sort((a, b) => (a.effect.order ?? 100) - (b.effect.order ?? 100) || a.at - b.at);

    const count = new Map<string, number>();
    for (const f of found) count.set(f.effect.name, (count.get(f.effect.name) ?? 0) + 1);
    const seen = new Map<string, number>();
    const players: (() => void | Promise<void>)[] = [];

    for (const { effect, el } of found) {
      const index = seen.get(effect.name) ?? 0;
      seen.set(effect.name, index + 1);
      const scope = env.scope?.(el);
      const context: EffectContext = {
        index: index,
        count: count.get(effect.name) ?? 1,
        run: (fn) => (scope ? scope.run(fn) : fn()),
      };
      try {
        const make = () => effect.init(el, readOptions(el, effect.name) as never, context);
        const instance = (scope ? scope.run(make) : make()) ?? {};
        const undo = () => {
          instance.destroy?.();
          scope?.revert();
          bound.get(el)?.delete(effect.name);
        };
        if (!bound.has(el)) bound.set(el, new Map());
        bound.get(el)!.set(effect.name, undo);
        if (instance.play) players.push(() => context.run(() => instance.play!()));
      } catch (error) {
        // one broken effect must never stop the others (or the page)
        env.warn?.(`Effect "${effect.name}" failed to start`, error);
      }
    }
    const play = () => {
      for (const p of players) {
        try {
          void Promise.resolve(p()).catch((e) => env.warn?.('Effect failed to play', e));
        } catch (e) {
          env.warn?.('Effect failed to play', e);
        }
      }
    };
    if (ready) void ready.then(play, play);
    else play();
    return { started: found.length };
  }

  /** Undo every effect bound under `root` (a page that swaps its content calls this before it does). */
  function destroy(root: ParentNode = document) {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-effect]'))) {
      const effects = bound.get(el);
      if (!effects) continue;
      for (const undo of [...effects.values()]) undo();
    }
  }

  return { bind, destroy, has: (name: string) => byName.has(name), names: () => [...byName.keys()] };
}
export type Motion = ReturnType<typeof createMotion>;
