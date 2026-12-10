/** The gallery folder upload, wired to the API. It lives outside React, so it carries on across screens. */
import { createFolderQueue, createGalleryPreparer, createWakeKeeper, PermanentError } from '@studio/media';
import type { Slot } from '@studio/media';
import MediaWorker from '@studio/media/worker?worker';
import { api, ApiError } from '../api';
import { signedOut } from '../session';

/** Refusals that sending again cannot change. */
const FINAL = [400, 401, 404, 409, 413, 415];

async function put(url: string, blob: Blob, signal: AbortSignal) {
  const res = await fetch(url, {
    method: 'PUT',
    body: blob,
    headers: { 'Content-Type': 'image/webp' },
    signal,
  }).catch(() => {
    throw new Error('No connection. Check your internet and try again');
  });
  if (res.ok) return;
  if (res.status === 401) signedOut();
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  const text = body?.error?.message ?? 'Upload failed. Try again';
  throw FINAL.includes(res.status) ? new PermanentError(text) : new Error(text);
}

export const folderUpload = createFolderQueue({
  async slots(galleryId, paths) {
    try {
      return (await api<{ items: Slot[] }>('POST', `/galleries/${galleryId}/slots`, { paths })).items;
    } catch (err) {
      if (err instanceof ApiError && err.status < 500) throw new PermanentError(err.message);
      throw err;
    }
  },
  prepare: createGalleryPreparer(() => new MediaWorker()),
  async send(galleryId, photoId, photo, signal) {
    const base = `/api/admin/galleries/${galleryId}/photos/${photoId}`;
    await put(`${base}/preview`, photo.preview, signal);
    await put(`${base}/thumb?width=${photo.width}&height=${photo.height}`, photo.thumb, signal);
  },
});

// Keep the screen on: a sleeping computer or phone pauses the upload.
const awake = createWakeKeeper({
  request: navigator.wakeLock ? () => navigator.wakeLock.request('screen') : undefined,
  visible: () => document.visibilityState === 'visible',
});
folderUpload.subscribe(() => awake.set(folderUpload.getSnapshot().running));
document.addEventListener('visibilitychange', awake.visibilityChanged);
