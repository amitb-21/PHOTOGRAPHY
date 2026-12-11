/**
 * Keeps the customer's hearts saved. Taps are collected for a moment and sent together; a failed save is kept and
 * tried again, so nothing is lost on a weak connection.
 */
export type SaveState = 'saved' | 'saving' | 'retrying';

export interface SaverDeps {
  send(changes: { add: string[]; remove: string[] }): Promise<void>;
  onState(state: SaveState): void;
  /** True for a refusal that sending again cannot change (locked, PIN needed). The taps are then dropped. */
  fatal(err: unknown): boolean;
  /** Quiet time before sending, the least time between two sends, and the longest a tap waits. */
  delay?: number;
  gap?: number;
  longest?: number;
  now?: () => number;
}

const MOST = 500; // per request, each list

export function createSaver(deps: SaverDeps) {
  const { send, onState, fatal, delay = 800, gap = 2000, longest = 3000, now = Date.now } = deps;
  /** When the oldest unsent tap was made. */
  let since: number | null = null;
  const waiting = new Map<string, boolean>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | null = null;
  let last = -Infinity;
  let failures = 0;

  function later(ms: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), ms);
  }

  function schedule(ms: number) {
    later(Math.max(ms, last + gap - now()));
  }

  async function run() {
    const batch = [...waiting].slice(0, MOST);
    batch.forEach(([id]) => waiting.delete(id));
    since = waiting.size ? now() : null;
    last = now();
    onState('saving');
    try {
      await send({
        add: batch.filter(([, on]) => on).map(([id]) => id),
        remove: batch.filter(([, on]) => !on).map(([id]) => id),
      });
      failures = 0;
      if (waiting.size) schedule(delay);
      else onState('saved');
    } catch (err) {
      if (fatal(err)) {
        waiting.clear();
        return;
      }
      // a tap made since wins over the one that failed
      for (const [id, on] of batch) if (!waiting.has(id)) waiting.set(id, on);
      failures++;
      onState('retrying');
      schedule(Math.min(30_000, gap * 2 ** (failures - 1)));
    }
  }

  /** Sends what is waiting now (leaving the page, or before submitting). */
  async function flush(): Promise<void> {
    clearTimeout(timer);
    if (sending) await sending;
    if (!waiting.size) return;
    sending = run().finally(() => (sending = null));
    await sending;
  }

  return {
    set(id: string, on: boolean) {
      waiting.set(id, on);
      since ??= now();
      onState('saving');
      // someone tapping without a pause is still saved every few seconds
      schedule(Math.min(delay, Math.max(0, since + longest - now())));
    },
    flush,
    /** The page is being hidden or closed: send what is waiting now, without queueing behind a save under way. */
    leave() {
      clearTimeout(timer);
      if (waiting.size) void run();
    },
    pending: () => waiting.size > 0 || sending !== null,
    stop: () => clearTimeout(timer),
  };
}
