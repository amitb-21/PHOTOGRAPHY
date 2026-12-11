/**
 * Uploads a folder of photos into a gallery, a few at a time. It asks the server which files it already has, so
 * choosing the same folder again after a closed tab or a lost connection carries on where it stopped.
 */
import { atom } from 'nanostores';
import type { FolderFile } from './folder';
import { PermanentError } from './queue';

export interface GalleryPhoto {
  width: number;
  height: number;
  preview: Blob;
  thumb: Blob;
}

export interface Slot {
  path: string;
  id: string;
  uploaded: boolean;
}

export interface FolderDeps {
  /** At most 100 paths a call. */
  slots(galleryId: string, paths: string[], signal: AbortSignal): Promise<Slot[]>;
  /** `lane` is 0 to concurrency-1: one image worker each. */
  prepare(file: File, watermark: string, lane: number, signal: AbortSignal): Promise<GalleryPhoto>;
  send(galleryId: string, photoId: string, photo: GalleryPhoto, signal: AbortSignal): Promise<void>;
  concurrency?: number;
  now?: () => number;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

export interface FolderState {
  galleryId: string | null;
  running: boolean;
  total: number;
  /** In the gallery now: uploaded in this run, or found there already. */
  done: number;
  already: number;
  failed: { path: string; error: string }[];
  /** null until a few have gone up. */
  secondsLeft: number | null;
  /** Why the whole run stopped, when it did. */
  stopped: string | null;
}

const IDLE: FolderState = {
  galleryId: null,
  running: false,
  total: 0,
  done: 0,
  already: 0,
  failed: [],
  secondsLeft: null,
  stopped: null,
};

const BATCH = 100;
const DELAYS = [1000, 4000];

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()));
  });

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');

export function createFolderQueue(deps: FolderDeps) {
  const { concurrency = 3, now = Date.now, wait = sleep } = deps;
  const store = atom<FolderState>(IDLE);
  const set = (patch: Partial<FolderState>) => store.set({ ...store.get(), ...patch });
  let abort: AbortController | null = null;
  /** The run whose answers count. Anything that arrives from an older one is ignored. */
  let current = 0;
  let last: { galleryId: string; files: FolderFile[]; watermark: string } | null = null;

  /** Three goes, with a pause between, unless trying again cannot help. */
  async function patiently<T>(signal: AbortSignal, job: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await job();
      } catch (err) {
        if (signal.aborted || err instanceof PermanentError || attempt >= DELAYS.length) throw err;
        await wait(DELAYS[attempt]!, signal);
        if (signal.aborted) throw err;
      }
    }
  }

  async function run(
    id: number,
    galleryId: string,
    files: FolderFile[],
    watermark: string,
    signal: AbortSignal,
  ) {
    const report = (patch: Partial<FolderState>) => {
      if (id === current) set(patch);
    };
    const byPath = new Map(files.map((f) => [f.path.toLowerCase(), f]));
    const unique = [...byPath.values()];
    report({ ...IDLE, galleryId, running: true, total: unique.length });

    const todo: { slot: Slot; file: File }[] = [];
    for (let i = 0; i < unique.length; i += BATCH) {
      const paths = unique.slice(i, i + BATCH).map((f) => f.path);
      const slots = await patiently(signal, () => deps.slots(galleryId, paths, signal));
      if (id !== current || signal.aborted) return;
      for (const [n, slot] of slots.entries()) {
        if (!slot.uploaded) todo.push({ slot, file: unique[i + n]!.file });
      }
      const already = store.get().already + slots.filter((s) => s.uploaded).length;
      report({ already, done: already });
    }

    const started = now();
    let sent = 0;
    let handled = 0;
    let next = 0;
    const lane = async (n: number) => {
      while (!signal.aborted && next < todo.length) {
        const { slot, file } = todo[next++]!;
        try {
          const photo = await patiently(signal, () => deps.prepare(file, watermark, n, signal));
          await patiently(signal, () => deps.send(galleryId, slot.id, photo, signal));
          sent++;
          report({ done: store.get().done + 1 });
        } catch (err) {
          if (signal.aborted) return;
          report({ failed: [...store.get().failed, { path: slot.path, error: message(err) }] });
        }
        handled++;
        if (sent >= concurrency)
          report({ secondsLeft: Math.round(((now() - started) / 1000 / handled) * (todo.length - handled)) });
      }
    };
    await Promise.all(Array.from({ length: concurrency }, (_, n) => lane(n)));
  }

  async function start(galleryId: string, files: FolderFile[], watermark: string) {
    if (store.get().running) throw new Error('An upload is already running. Wait for it or stop it first.');
    last = { galleryId, files, watermark };
    const mine = (abort = new AbortController());
    const id = ++current;
    try {
      await run(id, galleryId, files, watermark, mine.signal);
    } catch (err) {
      if (id === current && !mine.signal.aborted) set({ stopped: message(err) });
    } finally {
      if (id === current) set({ running: false, secondsLeft: null });
    }
  }

  return {
    state: store,
    getSnapshot: () => store.get(),
    subscribe: (listener: () => void) => store.listen(listener),
    start,
    /** The files that did not make it, again (the others are found in the gallery and skipped). */
    retry: () => (last ? start(last.galleryId, last.files, last.watermark) : Promise.resolve()),
    stop() {
      abort?.abort();
      if (store.get().running) set({ running: false, secondsLeft: null, stopped: 'You stopped the upload.' });
    },
    reset() {
      abort?.abort();
      current++;
      last = null;
      store.set(IDLE);
    },
  };
}
export type FolderQueue = ReturnType<typeof createFolderQueue>;

/** "about 6 minutes left", for the progress line. */
export function timeLeft(seconds: number | null): string {
  if (seconds === null) return '';
  if (seconds < 60) return 'less than a minute left';
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`;
  return `about ${Math.round(minutes / 60)} hours left`;
}
