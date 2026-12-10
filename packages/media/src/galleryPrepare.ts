/** Makes the two gallery copies of a photo in image workers, one per upload lane. */
import { GALLERY_PREVIEW, GALLERY_THUMB } from '@studio/shared';
import type { GalleryPhoto } from './folderQueue';
import { MESSAGES, photoKind } from './image';
import { PermanentError } from './queue';
import type { WorkerReply, WorkerRequest } from './worker';

/** Aim for about 300 KB a preview: a busy photo is encoded again, a little softer. */
const TARGET_BYTES = 380 * 1024;

export function createGalleryPreparer(createWorker: () => Worker) {
  const workers = new Map<number, Worker>();
  let seq = 0;
  const stop = (lane: number) => {
    workers.get(lane)?.terminate();
    workers.delete(lane);
  };

  return function prepare(file: File, watermark: string, lane: number, signal: AbortSignal) {
    return new Promise<GalleryPhoto>((resolve, reject) => {
      if (signal.aborted) return reject(new Error('cancelled'));
      const worker = workers.get(lane) ?? createWorker();
      workers.set(lane, worker);
      const id = ++seq;
      const done = () => {
        signal.removeEventListener('abort', onAbort);
        worker.onmessage = worker.onerror = null;
      };
      const fail = (err: Error) => {
        done();
        reject(err);
      };
      const onAbort = () => {
        stop(lane);
        fail(new Error('cancelled'));
      };
      signal.addEventListener('abort', onAbort);
      worker.onerror = () => {
        stop(lane);
        fail(new Error('The photo could not be prepared'));
      };
      worker.onmessage = (e: MessageEvent<WorkerReply>) => {
        const reply = e.data;
        if (reply.id !== id) return;
        if (!reply.ok) {
          if (reply.reason === 'encode') return fail(new Error('The photo could not be prepared'));
          const why =
            reply.reason === 'canvas'
              ? MESSAGES.noCanvas
              : photoKind(file) === 'heic'
                ? MESSAGES.heic
                : MESSAGES.unreadable;
          return fail(new PermanentError(why));
        }
        done();
        const of = (size: number) => reply.files.find((f) => f.size === size)!.blob;
        resolve({
          width: reply.width,
          height: reply.height,
          preview: of(GALLERY_PREVIEW),
          thumb: of(GALLERY_THUMB),
        });
      };
      const request: WorkerRequest = {
        id,
        source: file,
        watermark,
        sizes: [GALLERY_PREVIEW, GALLERY_THUMB],
        maxBytes: TARGET_BYTES,
      };
      worker.postMessage(request);
    });
  };
}
