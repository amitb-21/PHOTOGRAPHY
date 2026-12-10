/** The self-hosted text face for receipts, fetched only when a document is asked for. */
import ext400 from '@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-ext-400-normal.woff?url';
import ext700 from '@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-ext-700-normal.woff?url';
import latin400 from '@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-400-normal.woff?url';
import latin700 from '@fontsource/schibsted-grotesk/files/schibsted-grotesk-latin-700-normal.woff?url';
import type { FontFiles } from './textPdf';

async function get(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not fetch the font for the document');
  return new Uint8Array(await res.arrayBuffer());
}

export async function fontFiles(): Promise<FontFiles> {
  const [a, b, c, d] = await Promise.all([latin400, ext400, latin700, ext700].map(get));
  return { regular: [a!, b!], bold: [c!, d!] };
}
