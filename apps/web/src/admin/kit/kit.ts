/**
 * The selection kit: a list of the chosen photos and a Windows script that copies the matching originals. The script
 * never changes: every name, size and folder travels in the CSV, so nothing typed by anyone is ever run.
 */

export interface Pick {
  /** Folder and file name, as uploaded. */
  path: string;
  printSize: string;
  quantity: number;
}

export { KIT_BAT } from './script';

export const KIT_SCRIPT = 'Copy selected photos.bat';
export const KIT_LIST = 'selection.csv';

/** A name Windows accepts for a folder. */
const safe = (text: string) =>
  text
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '');

export const kitFolder = (customer: string, code: string) =>
  `Selected - ${safe(customer).slice(0, 60) || 'Customer'} - ${safe(code)}`;

/** "4x6 x2": the print size, with the number of copies when more than one. No size, no subfolder. */
export function sizeFolder(printSize: string, quantity: number) {
  const size = safe(printSize);
  if (!size) return quantity > 1 ? `${quantity} copies` : '';
  return quantity > 1 ? `${size} x${quantity}` : size;
}

const field = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

/** With a byte-order mark, so Excel and Windows read names in any language. */
export function kitCsv(picks: Pick[], folder: string) {
  const rows = picks.map((p) => {
    const sub = sizeFolder(p.printSize, p.quantity);
    return [p.path, p.printSize, p.quantity, sub ? `${folder}\\${sub}` : folder].map(field).join(',');
  });
  return `\uFEFF${['file,size,copies,into', ...rows].join('\r\n')}\r\n`;
}

/** For Lightroom's filter (Text, Filename, Contains): names without endings, separated by commas. */
export const lightroomList = (paths: string[]) =>
  [...new Set(paths.map((p) => p.slice(p.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '')))].join(', ');
