/**
 * Makes the two gallery copies of a photo. Uploads run three at a time, but photos are resized one at a time:
 * a camera original takes about 100 MB of memory while it is open.
 */
import { GALLERY_PREVIEW, GALLERY_THUMB } from '@studio/shared';
import type { GalleryPhoto } from './folderQueue';
import { createPhotoPreparer } from './prepare';

/** Aim for about 300 KB a preview: a busy photo is encoded again, a little softer. */
const TARGET_BYTES = 380 * 1024;

export function createGalleryPreparer(createWorker: () => Worker) {
  const photo = createPhotoPreparer(createWorker);
  let queue: Promise<unknown> = Promise.resolve();

  return function prepare(file: File, watermark: string, _lane: number, signal: AbortSignal) {
    const turn = queue.then(async (): Promise<GalleryPhoto> => {
      if (signal.aborted) throw new Error('cancelled');
      const options = { watermark, sizes: [GALLERY_PREVIEW, GALLERY_THUMB], maxBytes: TARGET_BYTES };
      const { width, height, files } = await photo(file, options, signal);
      const of = (size: number) => files.find((f) => f.size === size)!.blob;
      return { width, height, preview: of(GALLERY_PREVIEW), thumb: of(GALLERY_THUMB) };
    });
    queue = turn.catch(() => {});
    return turn;
  };
}
