/** Scale one decoded photo to the upload sizes. Used by the worker, and by the page when the worker has no canvas. */
import { UPLOAD_SIZES } from '@studio/shared';
import { fitLongEdge } from './image';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Surface<C> = { canvas: C; ctx: Context };
export type MakeSurface<C> = (width: number, height: number) => Surface<C>;

function stamp(ctx: Context, width: number, height: number, text: string) {
  const size = Math.max(14, Math.round(Math.max(width, height) * 0.022));
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = size / 3;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.fillText(text, width - size, height - size, width - size * 2);
}

/** `release` is called as soon as the original is no longer needed. */
export function render<C extends CanvasImageSource>(
  source: CanvasImageSource,
  original: { width: number; height: number },
  watermark: string,
  make: MakeSurface<C>,
  release: () => void = () => {},
  sizes: readonly number[] = UPLOAD_SIZES,
) {
  const draw = (from: CanvasImageSource, width: number, height: number) => {
    const surface = make(width, height);
    surface.ctx.imageSmoothingQuality = 'high';
    surface.ctx.drawImage(from, 0, 0, width, height);
    return surface;
  };
  const largest = fitLongEdge(original.width, original.height, Math.max(...sizes));
  const big = draw(source, largest.width, largest.height);
  release();
  if (watermark) stamp(big.ctx, largest.width, largest.height, watermark);
  const parts = sizes.map((size) => {
    const to = fitLongEdge(largest.width, largest.height, size);
    return { size, surface: to.width === largest.width ? big : draw(big.canvas, to.width, to.height) };
  });
  return { ...largest, parts };
}
