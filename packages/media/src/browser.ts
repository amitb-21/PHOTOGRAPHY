/** The browser side of the upload queue: the image worker, and the three upload requests. */
import { MESSAGES, photoKind } from './image';
import { createUploadQueue, isActive, PermanentError, type Prepared } from './queue';
import { render } from './render';
import { createWakeKeeper } from './wake';
import type { WorkerReply, WorkerRequest } from './worker';

export interface BrowserUploaderConfig {
  /** Starts the image worker. The app passes `() => new MediaWorker()` (`import MediaWorker from '@studio/media/worker?worker'`). */
  createWorker: () => Worker;
  /** Where one size of a photo is PUT. */
  uploadUrl: (base: string, size: number) => string;
  /** Asks the server for an upload slot; resolves to its id. */
  createSlot: (storyId: string | null) => Promise<string>;
  /** Tells the server the photo is complete. Treat "already registered" as success inside this function. */
  complete: (base: string, width: number, height: number) => Promise<void>;
  /** Called when an upload is answered 401. */
  onSignedOut?: () => void;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type Job = DistributiveOmit<WorkerRequest, 'id' | 'forceWasm'>;

const FAILED = 'The photo could not be prepared. Try again';

export function createBrowserUploader(config: BrowserUploaderConfig) {
  let worker: Worker | null = null;
  let seq = 0;

  function stop() {
    worker?.terminate(); // also frees whatever the worker was holding
    worker = null;
  }

  function ask(job: Job, signal: AbortSignal, transfer: Transferable[] = []) {
    return new Promise<WorkerReply>((resolve, reject) => {
      if (signal.aborted) return reject(new Error('cancelled'));
      const w = (worker ??= config.createWorker());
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
        reject(new Error(FAILED));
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
      if (!reply.ok) throw new Error(FAILED);
      files.push({ size, blob: reply.files[0]!.blob });
    }
    for (const { surface: s } of parts) s.canvas.width = s.canvas.height = 0; // give the memory back now
    return { width, height, files };
  }

  async function prepare(file: File, watermark: string, signal: AbortSignal): Promise<Prepared> {
    const reply = await ask({ source: file, watermark }, signal);
    if (reply.ok) return reply;
    if (reply.reason === 'encode') throw new Error(FAILED);

    const img = await decodeOnPage(file).catch(() => null);
    if (!img) throw new PermanentError(photoKind(file) === 'heic' ? MESSAGES.heic : MESSAGES.unreadable);
    if (reply.reason === 'canvas') return prepareOnPage(img, watermark, signal);

    const bitmap = await createImageBitmap(img);
    const second = await ask({ source: bitmap, watermark }, signal, [bitmap]);
    if (second.ok) return second;
    throw new Error(FAILED);
  }

  /** XMLHttpRequest because fetch cannot report upload progress. */
  function put(base: string, size: number, blob: Blob, signal: AbortSignal, onProgress: (f: number) => void) {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(new Error('cancelled'));
      const xhr = new XMLHttpRequest();
      const onAbort = () => xhr.abort();
      signal.addEventListener('abort', onAbort);
      xhr.open('PUT', config.uploadUrl(base, size));
      xhr.setRequestHeader('Content-Type', 'image/webp');
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onloadend = () => {
        signal.removeEventListener('abort', onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(1);
          return resolve();
        }
        if (xhr.status === 401) config.onSignedOut?.();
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

  const uploads = createUploadQueue({
    prepare,
    put,
    createSlot: (storyId) => config.createSlot(storyId),
    complete: config.complete,
  });

  // Keep the screen on while anything is uploading (a phone that sleeps pauses the upload).
  const screenAwake = createWakeKeeper({
    request: navigator.wakeLock ? () => navigator.wakeLock.request('screen') : undefined,
    visible: () => document.visibilityState === 'visible',
  });
  uploads.subscribe(() => screenAwake.set(uploads.getSnapshot().some(isActive)));
  document.addEventListener('visibilitychange', screenAwake.visibilityChanged);

  return { uploads, screenAwake };
}
