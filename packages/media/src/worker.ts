/// <reference lib="webworker" />
// Decode one photo, scale to the upload sizes, encode WebP. Redrawing on a canvas drops EXIF, including location.
import { render } from './render';

const QUALITY = 0.82;

export type WorkerRequest = { id: number; forceWasm?: boolean } &
  /** `sizes`: other long edges than the portfolio ones. `maxBytes`: encode again, softer, above this. */
  (
    | { source: Blob | ImageBitmap; watermark: string; sizes?: number[]; maxBytes?: number }
    /** Already scaled on the page: only encode. */
    | { pixels: ImageData; quality?: number }
  );
export type WorkerReply =
  | { id: number; ok: true; width: number; height: number; files: { size: number; blob: Blob }[] }
  | { id: number; ok: false; reason: 'decode' | 'canvas' | 'encode' };

async function wasm(pixels: ImageData, quality = QUALITY): Promise<Blob> {
  const { default: encode } = await import('@jsquash/webp/encode');
  const bytes = await encode(pixels, { quality: Math.round(quality * 100) });
  return new Blob([bytes], { type: 'image/webp' });
}

async function webp(canvas: OffscreenCanvas, forceWasm: boolean, quality = QUALITY): Promise<Blob> {
  if (!forceWasm) {
    const native = await canvas.convertToBlob({ type: 'image/webp', quality });
    if (native.type === 'image/webp') return native; // Safari silently returns PNG instead
  }
  return wasm(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height), quality);
}

function surface(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  return { canvas, ctx };
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const request = e.data;
  const { id, forceWasm = false } = request;
  const reply = (r: WorkerReply) => self.postMessage(r);
  try {
    if ('pixels' in request) {
      const { width, height } = request.pixels;
      return reply({
        id,
        ok: true,
        width,
        height,
        files: [{ size: 0, blob: await wasm(request.pixels, request.quality) }],
      });
    }
    if (typeof OffscreenCanvas === 'undefined') return reply({ id, ok: false, reason: 'canvas' });

    const { source, watermark, sizes, maxBytes = Infinity } = request;
    let bitmap: ImageBitmap;
    try {
      bitmap =
        source instanceof ImageBitmap
          ? source
          : await createImageBitmap(source, { imageOrientation: 'from-image' });
    } catch {
      return reply({ id, ok: false, reason: 'decode' });
    }
    // release(): free the full-resolution original before encoding
    const { width, height, parts } = render(bitmap, bitmap, watermark, surface, () => bitmap.close(), sizes);
    const files: { size: number; blob: Blob }[] = [];
    for (const { size, surface: s } of parts) {
      let blob = await webp(s.canvas, forceWasm);
      for (const softer of [0.72, 0.62]) {
        if (blob.size <= maxBytes) break;
        blob = await webp(s.canvas, forceWasm, softer);
      }
      files.push({ size, blob });
    }
    reply({ id, ok: true, width, height, files });
  } catch (err) {
    console.error(err);
    reply({ id, ok: false, reason: 'encode' });
  }
};
