/** Wires the media package's uploader to this app's API, sign-in handling and image worker. */
import { createBrowserUploader } from '@studio/media';
import MediaWorker from '@studio/media/worker?worker';
import { api, ApiError } from '../api';
import { signedOut } from '../session';

export const { uploads, screenAwake } = createBrowserUploader({
  createWorker: () => new MediaWorker(),
  uploadUrl: (base, size) => `/api/admin/uploads/${base}/${size}`,
  createSlot: async (storyId) =>
    (await api<{ base: string }>('POST', '/photos/pending', storyId ? { storyId } : {})).base,
  complete: async (base, width, height) => {
    try {
      await api('POST', `/photos/${base}/complete`, { width, height, alt: '' });
    } catch (err) {
      // The first answer was lost but the photo is registered: that is success.
      if (!(err instanceof ApiError && err.code === 'PORTFOLIO_ALREADY_REGISTERED')) throw err;
    }
  },
  onSignedOut: signedOut,
});
