# media (API module)

Photos in R2 and the public shape of a photo. Photos are WebP only, in three sizes (640, 1280, 2048 px long edge).
Resizing and conversion happen in the browser; the server only checks and stores.

## Public API (`index.ts`)

| Export                                                | What it is                                                                                                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createMediaStorage(bucket)`                          | `storeWebp(base, size, body, contentLength)` streams one size into R2 after checking the first 12 bytes are WebP, the length is known and at most 15 MB; `requireAllSizes(base)`; `remove(bases)` |
| `publicPhoto`, `coverFrom`                            | A photo row to the public JSON shape (`src`, `srcset`, focus point)                                                                                                                               |
| `mediaBase(env)`, `widthAt`                           | Where media is served from; pixel width at a size                                                                                                                                                 |
| `photoKeys(base)`, `MAX_UPLOAD_BYTES`, `isWebpHeader` | Key names, the size limit, the header check                                                                                                                                                       |

## Error codes

`MEDIA_UNSUPPORTED_TYPE` (415), `MEDIA_TOO_LARGE` (413), `MEDIA_LENGTH_REQUIRED` (411), `MEDIA_UPLOADS_INCOMPLETE` (409).

## Dependencies

`@studio/shared` (sizes), the Workers `R2Bucket` type. No database: which photo belongs to which story is the portfolio module's job.

## Config

`PUBLIC_MEDIA_URL` (default `/media`): where photos are served from.

## Copy it into another project

Copy the folder to `src/modules/media` and import only from `index.ts`. Rename the key layout in `storage.ts` if your bucket differs.
