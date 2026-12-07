/** The browser side of the upload queue: the image worker, and the three upload endpoints. */
import { api, ApiError, signedOut } from '../api';
import { MESSAGES, photoKind } from './image';
import { render } from './render';
import { createUploadQueue, isActive, PermanentError, type Prepared } from './queue';
import type { WorkerReply, WorkerRequest } from './worker';

let worker: Worker | null = null;
let seq = 0;

const spawn = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
function stop() {
  worker?.terminate(); // also frees whatever the worker was holding
  worker = null;
}

type Job = DistributiveOmit<WorkerRequest, 'id' | 'forceWasm'>;
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

function ask(job: Job, signal: AbortSignal, transfer: Transferable[] = []) {
  return new Promise<WorkerReply>((resolve, reject) => {
    if (signal.aborted) return reject(new Error('cancelled'));
    const w = (worker ??= spawn());
    const id = ++seq;
    const done = () => {
      signal.removeEventListener('abort', onAbort);
      w.onmessage = w.onerror = null;
    };
    const onAbort = () => {
      done();
      stop();
      reject(new Error('cancelled'));
    };
    signal.addEventListener('abort', onAbort);
    w.onmessage = (e: MessageEvent<WorkerReply>) => {
      if (e.data.id !== id) return;
      done();
      resolve(e.data);
    };
    w.onerror = () => {
      done();
      stop();
      reject(new Error('The photo could not be prepared. Try again'));
    };
    // Test hook: exercise the fallback encoder on browsers that can write WebP themselves.
    const forceWasm = (window as { __forceWasmWebp?: boolean }).__forceWasmWebp === true;
    w.postMessage({ ...job, id, forceWasm } as WorkerRequest, transfer);
  });
}

/** Some browsers decode a format in <img> but not in a worker. <img> also applies the camera's rotation. */
async function decodeOnPage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** For browsers whose workers have no canvas (iOS before 16.4): draw on the page, still encode in the worker. */
async function prepareOnPage(
  img: HTMLImageElement,
  watermark: string,
  signal: AbortSignal,
): Promise<Prepared> {
  const surface = (width: number, height: number) => {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new PermanentError(MESSAGES.noCanvas);
    return { canvas, ctx };
  };
  const original = { width: img.naturalWidth, height: img.naturalHeight };
  const { width, height, parts } = render(img, original, watermark, surface);
  const files: Prepared['files'] = [];
  for (const { size, surface: s } of parts) {
    const pixels = s.ctx.getImageData(0, 0, s.canvas.width, s.canvas.height) as ImageData;
    const reply = await ask({ pixels }, signal, [pixels.data.buffer]);
    if (!reply.ok) throw new Error('The photo could not be prepared. Try again');
    files.push({ size, blob: reply.files[0]!.blob });
  }
  for (const { surface: s } of parts) s.canvas.width = s.canvas.height = 0; // give the memory back now
  return { width, height, files };
}

async function prepare(file: File, watermark: string, signal: AbortSignal): Promise<Prepared> {
  const reply = await ask({ source: file, watermark }, signal);
  if (reply.ok) return reply;
  if (reply.reason === 'encode') throw new Error('The photo could not be prepared. Try again');

  const img = await decodeOnPage(file).catch(() => null);
  if (!img) throw new PermanentError(photoKind(file) === 'heic' ? MESSAGES.heic : MESSAGES.unreadable);
  if (reply.reason === 'canvas') return prepareOnPage(img, watermark, signal);

  const bitmap = await createImageBitmap(img);
  const second = await ask({ source: bitmap, watermark }, signal, [bitmap]);
  if (second.ok) return second;
  throw new Error('The photo could not be prepared. Try again');
}

/** XMLHttpRequest because fetch cannot report upload progress. */
function put(base: string, size: number, blob: Blob, signal: AbortSignal, onProgress: (f: number) => void) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new Error('cancelled'));
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal.addEventListener('abort', onAbort);
    xhr.open('PUT', `/api/admin/uploads/${base}/${size}`);
    xhr.setRequestHeader('Content-Type', 'image/webp');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onloadend = () => {
      signal.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        return resolve();
      }
      if (xhr.status === 401) signedOut();
      let message = xhr.status
        ? 'Upload failed. Try again'
        : 'No connection. Check your internet and try again';
      try {
        message = JSON.parse(xhr.responseText).error.message || message;
      } catch {
        /* not JSON */
      }
      reject([401, 413, 415].includes(xhr.status) ? new PermanentError(message) : new Error(message));
    };
    xhr.send(blob);
  });
}

export const uploads = createUploadQueue({
  prepare,
  put,
  createSlot: async (storyId) =>
    (await api<{ base: string }>('POST', '/photos/pending', storyId ? { storyId } : {})).base,
  complete: async (base, width, height) => {
    try {
      await api('POST', `/photos/${base}/complete`, { width, height, alt: '' });
    } catch (err) {
      // The first answer was lost but the photo is registered: that is success.
      if (!(err instanceof ApiError && err.code === 'already_registered')) throw err;
    }
  },
});

// Keep a phone's screen on while photos are going up (a locked phone pauses the upload).
let lock: Promise<WakeLockSentinel | null> | null = null;
function keepAwake() {
  const busy = uploads.getSnapshot().some(isActive);
  if (busy && !lock && document.visibilityState === 'visible') {
    lock = navigator.wakeLock?.request('screen').catch(() => null) ?? null;
  } else if (!busy && lock) {
    void lock.then((l) => l?.release());
    lock = null;
  }
}
uploads.subscribe(keepAwake);
document.addEventListener('visibilitychange', () => {
  // the browser drops the lock when the page is hidden
  if (document.visibilityState === 'visible') {
    lock = null;
    keepAwake();
  }
});
