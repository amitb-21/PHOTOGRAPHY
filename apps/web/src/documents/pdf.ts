/**
 * Draws a sheet on a canvas and puts that picture on one PDF page (owner's choice, 2026-12-10: the rupee sign and
 * names in any Indian script print correctly in the site's fonts; the text cannot be selected). All in the browser.
 * pdf-lib is fetched only when someone asks for a document.
 */
import type { Row, Sheet } from './model';

const W = 595; // A4 in points; the canvas is drawn at twice this
const MIN_H = 842;
const SCALE = 2;
const M = 48;
const INK = '#14162b';
const MUTED = '#5f6275';
const GOLD = '#b89b62';

const cssFont = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  return out;
}

/** Lays the sheet out and returns the height used. With a throwaway canvas it only measures. */
function draw(
  ctx: CanvasRenderingContext2D,
  s: Sheet,
  fonts: { display: string; text: string; mono: string },
) {
  let y = M;
  const text = (t: string, x: number, font: string, colour = INK, align: CanvasTextAlign = 'left') => {
    ctx.font = font;
    ctx.fillStyle = colour;
    ctx.textAlign = align;
    ctx.fillText(t, x, y);
  };
  const rule = () => {
    ctx.fillStyle = GOLD;
    ctx.fillRect(M, y, W - 2 * M, 0.75);
    y += 14;
  };
  const row = ([label, value]: Row, labelWidth: number, size = 10) => {
    ctx.font = `${size}px ${fonts.mono}`;
    const values = wrap(ctx, value, W - 2 * M - labelWidth - 12);
    ctx.font = `${size}px ${fonts.text}`;
    const labels = wrap(ctx, label, labelWidth);
    const n = Math.max(values.length, labels.length);
    for (let i = 0; i < n; i++) {
      if (labels[i]) text(labels[i]!, M, `${size}px ${fonts.text}`, MUTED);
      if (values[i]) text(values[i]!, W - M, `${size}px ${fonts.mono}`, INK, 'right');
      y += size * 1.7;
    }
  };

  ctx.textBaseline = 'top';
  text(s.studio.name, M, `600 26px ${fonts.display}`);
  y += 36;
  for (const l of s.studio.lines) {
    ctx.font = `9px ${fonts.text}`;
    for (const part of wrap(ctx, l, W - 2 * M)) {
      text(part, M, `9px ${fonts.text}`, MUTED);
      y += 14;
    }
  }
  y += 12;
  rule();
  text(s.title, M, `italic 500 18px ${fonts.display}`);
  y += 32;
  for (const r of s.head) row(r, 110);
  y += 8;
  if (s.items.length) {
    rule();
    for (const r of s.items) row(r, 330);
    y += 6;
  }
  if (s.totals.length) {
    rule();
    for (const r of s.totals) row(r, 230);
    y += 6;
  }
  rule();
  text(s.strong[0], M, `700 13px ${fonts.text}`);
  text(s.strong[1], W - M, `700 18px ${fonts.mono}`, INK, 'right');
  y += 34;
  rule();
  ctx.font = `8px ${fonts.text}`;
  for (const part of wrap(ctx, s.foot, W - 2 * M)) {
    text(part, M, `8px ${fonts.text}`, MUTED);
    y += 12;
  }
  return y + M;
}

export async function makePdf(sheet: Sheet): Promise<Uint8Array> {
  const fonts = {
    display: cssFont('--font-display', 'Georgia, serif'),
    text: cssFont('--font-text', 'system-ui, sans-serif'),
    mono: cssFont('--font-label', 'ui-monospace, monospace'),
  };
  // canvas does not start a font download by itself
  const sample = `${sheet.studio.name} ${sheet.head.map((r) => r[1]).join(' ')} ₹`;
  await Promise.allSettled(
    [
      `600 20px ${fonts.display}`,
      `italic 500 20px ${fonts.display}`,
      `12px ${fonts.text}`,
      `12px ${fonts.mono}`,
    ].map((f) => document.fonts.load(f, sample)),
  );
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const height = Math.max(MIN_H, Math.ceil(draw(ctx, sheet, fonts)));
  canvas.width = W * SCALE;
  canvas.height = height * SCALE; // resizing clears the canvas and its settings
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, height);
  draw(ctx, sheet, fonts);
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

export async function downloadPdf(sheet: Sheet) {
  const bytes = await makePdf(sheet);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: sheet.file });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
