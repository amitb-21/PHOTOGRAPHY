// media (browser package): turn a photo into three WebP sizes in the browser, upload them with a queue, and focal points. See README.md.
export { createBrowserUploader, type BrowserUploaderConfig } from './browser';
export {
  createUploadQueue,
  isActive,
  overallProgress,
  PermanentError,
  type Prepared,
  type SavedPhoto,
  type UploadDeps,
  type UploadItem,
  type UploadQueue,
  type UploadStatus,
} from './queue';
export { createWakeKeeper, REMINDER, type Sentinel } from './wake';
export { ACCEPT, fitLongEdge, MESSAGES, photoKind, type PhotoKind } from './image';
export { DEFAULT_FOCAL, objectPosition, orientation, type Orientation } from './focal';
