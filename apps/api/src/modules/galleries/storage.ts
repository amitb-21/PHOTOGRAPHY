import { GALLERY_PREVIEW, GALLERY_THUMB } from '@studio/shared';
import { putWebp } from '../media';

const MAX_PREVIEW_BYTES = 4 * 1024 * 1024;
const MAX_THUMB_BYTES = 512 * 1024;
/** A day (DECISIONS #39): a deleted photo can stay in a cache at most this long if the purge fails. */
export const GALLERY_CACHE = 'public, max-age=86400';

export const galleryFiles = (objectKey: string) => [
  `${objectKey}-${GALLERY_PREVIEW}.webp`,
  `${objectKey}-${GALLERY_THUMB}.webp`,
];

/** Previews and thumbnails in their own bucket, under unguessable names. */
const DELETE_AT_ONCE = 1000;

export function createGalleryStorage(bucket: R2Bucket) {
  const put = (
    key: string,
    body: ReadableStream<Uint8Array> | null,
    length: string | undefined,
    max: number,
  ) => putWebp(bucket, key, body, length, { maxBytes: max, cacheControl: GALLERY_CACHE });
  return {
    /** Both files of each photo. Missing ones are not an error. */
    async remove(objectKeys: string[]) {
      const files = objectKeys.flatMap(galleryFiles);
      for (let n = 0; n < files.length; n += DELETE_AT_ONCE)
        await bucket.delete(files.slice(n, n + DELETE_AT_ONCE));
    },

    putPreview: (objectKey: string, body: ReadableStream<Uint8Array> | null, length: string | undefined) =>
      put(galleryFiles(objectKey)[0]!, body, length, MAX_PREVIEW_BYTES),
    putThumb: (objectKey: string, body: ReadableStream<Uint8Array> | null, length: string | undefined) =>
      put(galleryFiles(objectKey)[1]!, body, length, MAX_THUMB_BYTES),
    previewBytes: async (objectKey: string) => (await bucket.head(galleryFiles(objectKey)[0]!))?.size ?? null,
  };
}
export type GalleryStorage = ReturnType<typeof createGalleryStorage>;
