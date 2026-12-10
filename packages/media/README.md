# @studio/media (browser package)

Turns a photo into three WebP sizes in the browser (never on the server), uploads them through a queue with retry, keeps the phone awake while uploading, and holds the focal-point helpers used to crop a photo into a fixed shape.

## Public API (`src/index.ts`)

| Export | What it is |
| --- | --- |
| `createBrowserUploader(config)` | Returns `{ uploads, screenAwake }`: the queue plus the screen wake lock. `config` supplies `createWorker`, `uploadUrl`, `createSlot`, `complete`, `onSignedOut?` |
| `createUploadQueue(deps)`, `isActive`, `overallProgress`, `PermanentError` | The queue itself (testable without a browser): states, retry with back-off, cancel, progress |
| `createFolderQueue(deps)`, `timeLeft` | Uploads a folder into a photo gallery, three at a time: skips what the server has (so it resumes), retries, estimates the time left |
| `photoFiles`, `pickedFiles`, `droppedFiles` | A picked or dropped folder as photos with their paths inside it |
| `createGalleryPreparer(createWorker)` | The gallery preview and thumbnail, one image worker per upload lane |
| `createWakeKeeper`, `REMINDER` | Screen wake lock that re-requests when the tab becomes visible again |
| `photoKind`, `fitLongEdge`, `ACCEPT`, `MESSAGES` | Format detection (HEIC often has no MIME type), sizing, the file-input `accept`, owner-facing messages |
| `orientation`, `objectPosition`, `DEFAULT_FOCAL` | Portrait / landscape / square, and the CSS `object-position` for a focal point |
| `@studio/media/worker` (separate entry) | The image worker: decode, redraw (drops EXIF incl. location), watermark, encode WebP (native, else `@jsquash/webp`). The app loads it with `import MediaWorker from '@studio/media/worker?worker'` and passes `() => new MediaWorker()` |

## Dependencies

`@studio/shared` (the three sizes, `UPLOAD_SIZES`), `@jsquash/webp` (fallback encoder), browser APIs (Worker, OffscreenCanvas, XMLHttpRequest, Wake Lock). Knows nothing about the API or the studio: the app passes the URLs and calls.

## Config

All through `createBrowserUploader`. The watermark text is passed per file by the caller. Vite needs `optimizeDeps.exclude: ['@jsquash/webp', '@studio/media']` (see `apps/web/astro.config.mjs`).

## Copy it into another project

Copy `packages/media`, keep `@studio/shared`'s `UPLOAD_SIZES` (or edit `queue.ts`/`render.ts` to take your own sizes), then write a small glue file like `apps/web/src/admin/upload/browser.ts`.
