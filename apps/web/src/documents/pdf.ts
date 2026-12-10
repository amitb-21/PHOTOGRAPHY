/**
 * Makes a receipt or refund note in the browser (owner, 2026-12-10, DECISIONS #17): real text when the face has every
 * character, otherwise a picture of the page.
 */
import { fontFiles } from './fonts';
import type { Sheet } from './model';
import { picturePdf } from './picturePdf';
import { textPdf, type FontFiles } from './textPdf';

export interface PdfParts {
  fonts: () => Promise<FontFiles>;
  picture: (sheet: Sheet) => Promise<Uint8Array>;
}

export async function makePdf(
  sheet: Sheet,
  parts: PdfParts = { fonts: fontFiles, picture: picturePdf },
): Promise<Uint8Array> {
  // a font that will not download or embed must not cost the customer their receipt
  const text = await parts
    .fonts()
    .then((f) => textPdf(sheet, f))
    .catch(() => null);
  return text ?? parts.picture(sheet);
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
