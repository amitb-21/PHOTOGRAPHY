/**
 * The usual receipt: real text, so it can be selected and searched, in a subset of the site's text face. The face
 * comes as two files (letters and digits; ₹ and accented letters), so each word is set in whichever holds it.
 * Returns null when a character is in neither (a name in Odia or Hindi, say): the caller draws a picture instead.
 * pdf-lib and fontkit are fetched only when someone asks for a document.
 */
import type { PDFFont } from 'pdf-lib';
import { COLOURS, layout, W, wordsOf, type Role } from './layout';
import type { Sheet } from './model';

export interface FontFiles {
  regular: Uint8Array[];
  bold: Uint8Array[];
}

const BOLD: Role[] = ['display', 'strong'];
const plain = (s: string) => s.replace(/\s+/g, ' ');

export async function textPdf(sheet: Sheet, files: FontFiles): Promise<Uint8Array | null> {
  const [{ PDFDocument, rgb }, fontkit] = await Promise.all([
    import('pdf-lib'),
    import('@pdf-lib/fontkit').then((m) => m.default),
  ]);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);

  // coverage first, so a sheet that cannot be set costs no embedding
  const covers = (list: Uint8Array[]) => {
    const sets = list.map((bytes) => fontkit.create(bytes));
    return (code: number) => sets.findIndex((f) => f.hasGlyphForCodePoint(code));
  };
  const find = { regular: covers(files.regular), bold: covers(files.bold) };
  const all = [...plain(wordsOf(sheet).join(' '))];
  if (all.some((c) => find.regular(c.codePointAt(0)!) < 0 || find.bold(c.codePointAt(0)!) < 0)) return null;

  const used = new Map<string, PDFFont>();
  const face = async (weight: keyof FontFiles, i: number) => {
    const key = `${weight}${i}`;
    if (!used.has(key)) used.set(key, await pdf.embedFont(files[weight][i]!, { subset: true }));
    return used.get(key)!;
  };
  // embed only the files some character of this sheet needs
  for (const c of all)
    for (const weight of ['regular', 'bold'] as const) await face(weight, find[weight](c.codePointAt(0)!));

  /** A string cut where it has to change file. */
  const runs = (text: string, role: Role) => {
    const weight = BOLD.includes(role) ? 'bold' : 'regular';
    const out: { font: PDFFont; text: string }[] = [];
    for (const c of plain(text)) {
      const font = used.get(`${weight}${find[weight](c.codePointAt(0)!)}`)!;
      const last = out.at(-1);
      if (last?.font === font) last.text += c;
      else out.push({ font, text: c });
    }
    return out;
  };
  const width = (text: string, role: Role, size: number) =>
    runs(text, role).reduce((sum, r) => sum + r.font.widthOfTextAtSize(r.text, size), 0);
  const colour = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };

  const { height, marks } = layout(sheet, width);
  pdf.setTitle(`${sheet.title} ${sheet.head[0]?.[1] ?? ''}`.trim());
  const page = pdf.addPage([W, height]);
  for (const m of marks) {
    if ('rule' in m) {
      page.drawRectangle({
        x: m.rule.x,
        y: height - m.rule.y - 0.75,
        width: m.rule.width,
        height: 0.75,
        color: colour(COLOURS.gold),
      });
      continue;
    }
    let x = m.align === 'left' ? m.x : m.x - width(m.text, m.role, m.size);
    for (const r of runs(m.text, m.role)) {
      // marks are placed by the top of the line; PDF wants the baseline, about 0.8 of the size lower
      page.drawText(r.text, {
        x,
        y: height - m.y - m.size * 0.82,
        size: m.size,
        font: r.font,
        color: colour(COLOURS[m.colour]),
      });
      x += r.font.widthOfTextAtSize(r.text, m.size);
    }
  }
  return pdf.save();
}
