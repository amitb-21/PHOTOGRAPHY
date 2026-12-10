/** A CSV that opens correctly in Excel. */

/**
 * One cell. Text that Excel would run as a formula (a name starting with =, +, -, @) or would turn into a rounded
 * number (a 12-digit UTR) gets a leading tab, which keeps it as the text it is.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const text = /^[=+\-@\t\r]|^\d{11,}$/.test(value) ? `\t${value}` : value;
  return /[",\r\n\t]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows to a file body: the byte-order mark makes Excel read it as UTF-8, so Indian-language names survive. */
export const toCsv = (rows: (string | number | null | undefined)[][]): string =>
  '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export function downloadText(name: string, body: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
