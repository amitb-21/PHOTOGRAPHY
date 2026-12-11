/** Preparing one photo with the image worker, with the page's own canvas as the fallback. */
import { MESSAGES, photoKind } from './image';
import { PermanentError, type Prepared } from './queue';
import { render } from './render';
import type { WorkerReply, WorkerRequest } from './worker';

const FAILED = 'The photo could not be prepared. Try again';

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type Job = DistributiveOmit<WorkerRequest, 'id' | 'forceWasm'>;

/** One image worker, one photo at a time: the caller waits for an answer before asking again. */
export function createPhotoPreparer(createWorker: () => Worker) {
  let worker: Worker | null = null;
  let seq = 0;

  function stop() {
    worker?.terminate(); // also frees whatever the worker was holding
    worker = null;
  }

  function ask(job: Job, signal: AbortSignal, transfer: Transferable[] = []) {
    return new Promise<WorkerReply>((resolve, reject) => {
      if (signal.aborted) return reject(new Error('cancelled'));
      const w = (worker ??= createWorker());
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
    options: Options,
    signal: AbortSignal,
  ): Promise<Prepared> {
    const surface = (width: number, height: number) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new PermanentError(MESSAGES.noCanvas);
      return { canvas, ctx };
    };
    const original = { width: img.naturalWidth, height: img.naturalHeight };
    const { watermark, sizes, maxBytes = Infinity } = options;
    const { width, height, parts } = render(img, original, watermark, surface, () => {}, sizes);
    const files: Prepared['files'] = [];
    for (const { size, surface: s } of parts) {
      let blob: Blob | undefined;
      for (const quality of [undefined, 0.72, 0.62]) {
        if (blob && blob.size <= maxBytes) break;
        const pixels = s.ctx.getImageData(0, 0, s.canvas.width, s.canvas.height) as ImageData;
        const reply = await ask({ pixels, quality }, signal, [pixels.data.buffer]);
        if (!reply.ok) throw new Error(FAILED);
        blob = reply.files[0]!.blob;
      }
      files.push({ size, blob: blob! });
    }
    for (const { surface: s } of parts) s.canvas.width = s.canvas.height = 0; // give the memory back now
    return { width, height, files };
  }

  async function prepare(file: File, options: Options, signal: AbortSignal): Promise<Prepared> {
    const reply = await ask({ source: file, ...options }, signal);
    if (reply.ok) return reply;
    if (reply.reason === 'encode') throw new Error(FAILED);

    const img = await decodeOnPage(file).catch(() => null);
    if (!img) throw new PermanentError(photoKind(file) === 'heic' ? MESSAGES.heic : MESSAGES.unreadable);
    try {
      if (reply.reason === 'canvas') return await prepareOnPage(img, options, signal);
      const bitmap = await createImageBitmap(img);
      const second = await ask({ source: bitmap, ...options }, signal, [bitmap]);
      if (second.ok) return second;
      throw new Error(FAILED);
    } finally {
      img.src = ''; // let the decoded original go now, not at the next garbage collection
    }
  }

  return prepare;
}

interface Options {
  watermark: string;
  /** Other long edges than the portfolio ones. */
  sizes?: number[];
  /** Encode again, softer, above this. */
  maxBytes?: number;
}
