/**
 * The fallback for scripts the embedded face does not have (Odia, Hindi and so on): the browser draws the sheet on a
 * canvas, with whatever fonts the device has for the script, and that picture goes on one PDF page. The text of
 * such a PDF cannot be selected.
 */
import { COLOURS, layout, W, type Role } from './layout';
import type { Sheet } from './model';

const SCALE = 2;

const cssFont = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export async function picturePdf(sheet: Sheet): Promise<Uint8Array> {
  const display = cssFont('--font-display', 'Georgia, serif');
  const body = cssFont('--font-text', 'system-ui, sans-serif');
  const mono = cssFont('--font-label', 'ui-monospace, monospace');
  const font = (role: Role, size: number) =>
    ({
      display: `600 ${size}px ${display}`,
      title: `italic 500 ${size}px ${display}`,
      text: `${size}px ${body}`,
      strong: `700 ${size}px ${body}`,
      value: `${size}px ${mono}`,
    })[role];
  // canvas does not start a font download by itself
  const sample = `${sheet.studio.name} ${sheet.head.map((r) => r[1]).join(' ')} ₹`;
  await Promise.allSettled(
    (['display', 'title', 'text', 'strong', 'value'] as const).map((r) =>
      document.fonts.load(font(r, 12), sample),
    ),
  );

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const { height, marks } = layout(sheet, (text, role, size) => {
    ctx.font = font(role, size);
    return ctx.measureText(text).width;
  });
  canvas.width = W * SCALE;
  canvas.height = height * SCALE; // resizing clears the canvas and its settings
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, height);
  ctx.textBaseline = 'top';
  for (const m of marks) {
    if ('rule' in m) {
      ctx.fillStyle = COLOURS.gold;
      ctx.fillRect(m.rule.x, m.rule.y, m.rule.width, 0.75);
      continue;
    }
    ctx.font = font(m.role, m.size);
    ctx.fillStyle = COLOURS[m.colour];
    ctx.textAlign = m.align;
    ctx.fillText(m.text, m.x, m.y);
  }
  const png = await new Promise<Blob>((ok, no) =>
    canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not draw the document'))), 'image/png'),
  );

  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${sheet.title} ${sheet.head[0]?.[1] ?? ''}`.trim());
  const image = await pdf.embedPng(new Uint8Array(await png.arrayBuffer()));
  pdf.addPage([W, height]).drawImage(image, { x: 0, y: 0, width: W, height });
  return pdf.save();
}
