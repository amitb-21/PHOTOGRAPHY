import { UPLOAD_SIZES } from '@studio/shared';
import { ApiError } from '../../lib/http';
import {
  MEDIA_LENGTH_REQUIRED,
  MEDIA_TOO_LARGE,
  MEDIA_UNSUPPORTED_TYPE,
  MEDIA_UPLOADS_INCOMPLETE,
} from './errors';
import { peekWebp } from './webp';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/** The stored copies of a photo: `<base>-640.webp`, `-960`, `-1280`, `-2048`. */
export const photoKeys = (base: string) => UPLOAD_SIZES.map((s) => `${base}-${s}.webp`);

/**
 * Streams one WebP into R2 and returns its size. Checks run before anything is written: the first bytes must be
 * WebP, the length known and within the limit; the stored type is always image/webp, whatever the client claims.
 */
export async function putWebp(
  bucket: R2Bucket,
  key: string, // the server picks the key
  body: ReadableStream<Uint8Array> | null,
  contentLength: string | undefined,
  rules: { maxBytes: number; cacheControl: string },
) {
  const len = Number(contentLength);
  if (!Number.isFinite(len) || len <= 0)
    throw new ApiError(411, MEDIA_LENGTH_REQUIRED, 'Content-Length is required');
  if (len > rules.maxBytes) throw new ApiError(413, MEDIA_TOO_LARGE, 'That photo file is too large');
  if (!body) throw new ApiError(400, 'COMMON_INVALID_REQUEST', 'Empty body');
  const peek = await peekWebp(body);
  if (!peek.ok) throw new ApiError(415, MEDIA_UNSUPPORTED_TYPE, 'Only WebP images are accepted');
  const { readable, writable } = new FixedLengthStream(len); // R2 needs a known length; a mismatch with the body fails the put
  const piped = peek.stream.pipeTo(writable);
  piped.catch(() => undefined); // the put below surfaces the failure
  await bucket.put(key, readable, {
    httpMetadata: { contentType: 'image/webp', cacheControl: rules.cacheControl },
  });
  await piped;
  return len;
}

/** Portfolio photos in R2. A plain wrapper over the bucket (no interface: there is one store). */
export function createMediaStorage(bucket: R2Bucket) {
  return {
    /** Streams one size into R2. `contentLength` is the request's Content-Length header. */
    async storeWebp(
      base: string,
      size: number,
      body: ReadableStream<Uint8Array> | null,
      contentLength: string | undefined,
    ) {
      const key = `${base}-${size}.webp`;
      await putWebp(bucket, key, body, contentLength, {
        maxBytes: MAX_UPLOAD_BYTES,
        cacheControl: 'public, max-age=31536000, immutable',
      });
      return key;
    },
    /** Throws unless every size is in R2. */
    async requireAllSizes(base: string): Promise<void> {
      const heads = await Promise.all(photoKeys(base).map((k) => bucket.head(k)));
      if (heads.some((h) => !h))
        throw new ApiError(409, MEDIA_UPLOADS_INCOMPLETE, 'Upload every size before registering');
    },
    /** Deletes every stored copy of these photos. */
    async remove(bases: string[]): Promise<void> {
      const keys = bases.flatMap(photoKeys);
      for (let i = 0; i < keys.length; i += 900) await bucket.delete(keys.slice(i, i + 900));
    },
  };
}
export type MediaStorage = ReturnType<typeof createMediaStorage>;
