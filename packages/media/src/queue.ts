import { UPLOAD_SIZES } from '@studio/shared';
import { atom } from 'nanostores';
import { MESSAGES, photoKind } from './image';

export type UploadStatus = 'queued' | 'preparing' | 'uploading' | 'saving' | 'done' | 'failed' | 'cancelled';

export interface UploadItem {
  key: number;
  name: string;
  storyId: string | null;
  status: UploadStatus;
  /** 0..1 for this file */
  progress: number;
  error?: string;
  /** false when trying again cannot help (wrong format) */
  retryable: boolean;
  /** server photo id once a slot exists */
  photoId?: string;
}

/** What a finished upload adds to the story. */
export type SavedPhoto = { id: string; width: number; height: number };

export interface Prepared {
  width: number;
  height: number;
  files: { size: number; blob: Blob }[];
}

export interface UploadDeps {
  /** Resize and convert one photo. Rejects with an Error whose message is shown to the owner. */
  prepare(file: File, watermark: string, signal: AbortSignal): Promise<Prepared>;
  createSlot(storyId: string | null, signal: AbortSignal): Promise<string>;
  put(
    base: string,
    size: number,
    blob: Blob,
    signal: AbortSignal,
    onProgress: (f: number) => void,
  ): Promise<void>;
  complete(base: string, width: number, height: number): Promise<void>;
}

/** An error where retrying the same file is pointless. */
export class PermanentError extends Error {}

const FINISHED: UploadStatus[] = ['done', 'failed', 'cancelled'];
export const isActive = (i: UploadItem) => !FINISHED.includes(i.status);

export function overallProgress(items: UploadItem[]) {
  const counted = items.filter((i) => i.status !== 'cancelled' && i.status !== 'failed');
  const done = counted.filter((i) => i.status === 'done').length;
  return {
    done,
    total: counted.length,
    fraction: counted.length ? counted.reduce((sum, i) => sum + i.progress, 0) / counted.length : 0,
  };
}

/**
 * One photo at a time from start to finish, so a phone never holds two decoded originals.
 * The three sizes of that photo upload together. The queue lives outside React, so it survives navigation.
 */
export function createUploadQueue(deps: UploadDeps) {
  let items: UploadItem[] = [];
  let nextKey = 1;
  let running = false;
  const jobs = new Map<number, { file: File; watermark: string; abort: AbortController }>();
  /** The items, as a store: React reads it with useStore (or useSyncExternalStore), anything else with `.listen`. */
  const store = atom<UploadItem[]>([]);
  const savedListeners = new Set<(storyId: string | null, photo: SavedPhoto) => void>();

  const emit = () => store.set(items);
  const update = (key: number, patch: Partial<UploadItem>) => {
    items = items.map((i) => (i.key === key ? { ...i, ...patch } : i));
    emit();
  };
  const find = (key: number) => items.find((i) => i.key === key);

  async function run(item: UploadItem) {
    const job = jobs.get(item.key)!;
    const { signal } = job.abort;
    const live = () => !signal.aborted;
    try {
      update(item.key, { status: 'preparing', progress: 0.05, error: undefined });
      const photo = await deps.prepare(job.file, job.watermark, signal);
      if (!live()) return;

      // A retry reuses its slot: uploading the same size again just overwrites it.
      const base = find(item.key)?.photoId ?? (await deps.createSlot(item.storyId, signal));
      if (!live()) return;
      update(item.key, { status: 'uploading', progress: 0.3, photoId: base });

      const total = photo.files.reduce((n, f) => n + f.blob.size, 0) || 1;
      const sent = new Map<number, number>();
      const send = async ({ size, blob }: Prepared['files'][number]) => {
        const onProgress = (f: number) => {
          sent.set(size, f * blob.size);
          const fraction = [...sent.values()].reduce((a, b) => a + b, 0) / total;
          if (live()) update(item.key, { progress: 0.3 + 0.65 * fraction });
        };
        try {
          await deps.put(base, size, blob, signal, onProgress);
        } catch (err) {
          if (!live() || err instanceof PermanentError) throw err;
          await deps.put(base, size, blob, signal, onProgress); // one quiet retry for a dropped connection
        }
      };
      await Promise.all(photo.files.map(send));
      if (!live()) return;

      update(item.key, { status: 'saving', progress: 0.96 });
      await deps.complete(base, photo.width, photo.height);
      update(item.key, { status: 'done', progress: 1 });
      jobs.delete(item.key);
      const saved = { id: base, width: photo.width, height: photo.height };
      savedListeners.forEach((l) => l(item.storyId, saved));
    } catch (err) {
      if (!live()) return;
      update(item.key, {
        status: 'failed',
        error: err instanceof Error ? err.message : 'Something went wrong',
        retryable: !(err instanceof PermanentError),
      });
    }
  }

  async function pump() {
    if (running) return;
    running = true;
    try {
      for (
        let next = items.find((i) => i.status === 'queued');
        next;
        next = items.find((i) => i.status === 'queued')
      ) {
        await run(next);
      }
    } finally {
      running = false;
      emit();
    }
  }

  const cancel = (key: number) => {
    const item = find(key);
    // Once the server is registering the photo there is nothing left to stop.
    if (!item || !isActive(item) || item.status === 'saving') return;
    jobs.get(key)?.abort.abort();
    jobs.delete(key);
    update(key, { status: 'cancelled' });
  };

  return {
    sizes: UPLOAD_SIZES,
    add(files: File[], storyId: string | null, watermark = '') {
      for (const file of files) {
        const key = nextKey++;
        const known = photoKind(file) !== null;
        if (known) jobs.set(key, { file, watermark, abort: new AbortController() });
        items = [
          ...items,
          {
            key,
            name: file.name,
            storyId,
            status: known ? 'queued' : 'failed',
            progress: 0,
            retryable: known,
            ...(known ? {} : { error: MESSAGES.wrongType }),
          },
        ];
      }
      emit();
      void pump();
    },
    cancel,
    cancelAll: () => items.filter(isActive).forEach((i) => cancel(i.key)),
    retry(key: number) {
      const item = find(key);
      const job = jobs.get(key);
      if (!item || item.status !== 'failed' || !item.retryable || !job) return;
      job.abort = new AbortController();
      update(key, { status: 'queued', progress: 0, error: undefined });
      void pump();
    },
    clearFinished() {
      items.filter((i) => !isActive(i)).forEach((i) => jobs.delete(i.key));
      items = items.filter(isActive);
      emit();
    },
    items: store,
    getSnapshot: () => store.get(),
    subscribe: (listener: () => void) => store.listen(listener),
    onSaved(listener: (storyId: string | null, photo: SavedPhoto) => void) {
      savedListeners.add(listener);
      return () => void savedListeners.delete(listener);
    },
  };
}

export type UploadQueue = ReturnType<typeof createUploadQueue>;
