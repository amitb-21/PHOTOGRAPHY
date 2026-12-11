/** The browser side of the upload queue: the image worker, and the three upload requests. */
import { createPhotoPreparer } from './prepare';
import { createUploadQueue, isActive, PermanentError } from './queue';
import { createWakeKeeper } from './wake';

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

export function createBrowserUploader(config: BrowserUploaderConfig) {
  const photo = createPhotoPreparer(config.createWorker);
  const prepare = (file: File, watermark: string, signal: AbortSignal) => photo(file, { watermark }, signal);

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
