/**
 * Where everything on a receipt goes, as a list of marks. Both PDF writers use it: the text one (textPdf.ts) and the
 * picture one (picturePdf.ts), so they cannot drift apart. Units are PDF points, y runs down from the top.
 */
import type { Row, Sheet } from './model';

export const W = 595; // A4
export const MIN_H = 842;
const M = 48;

export const COLOURS = { ink: '#14162b', muted: '#5f6275', gold: '#b89b62' } as const;

/** What the words are for; each writer picks its own typeface for it. */
export type Role = 'display' | 'title' | 'text' | 'strong' | 'value';
export interface Words {
  text: string;
  x: number;
  /** Top of the line. */
  y: number;
  size: number;
  role: Role;
  colour: keyof typeof COLOURS;
  align: 'left' | 'right';
}
export interface Rule {
  rule: { x: number; y: number; width: number };
}
export type Mark = Words | Rule;

export type Measure = (text: string, role: Role, size: number) => number;

export function layout(s: Sheet, measure: Measure): { height: number; marks: Mark[] } {
  const marks: Mark[] = [];
  let y = M;
  const wrap = (text: string, role: Role, size: number, width: number) => {
    const out: string[] = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (!line || measure(next, role, size) <= width) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
    return out;
  };
  const put = (
    text: string,
    role: Role,
    size: number,
    colour: Words['colour'] = 'ink',
    align: Words['align'] = 'left',
  ) => marks.push({ text, x: align === 'left' ? M : W - M, y, size, role, colour, align });
  const rule = () => {
    marks.push({ rule: { x: M, y, width: W - 2 * M } });
    y += 14;
  };
  const row = ([label, value]: Row, labelWidth: number) => {
    const labels = wrap(label, 'text', 10, labelWidth);
    const values = wrap(value, 'value', 10, W - 2 * M - labelWidth - 12);
    for (let i = 0; i < Math.max(labels.length, values.length); i++) {
      if (labels[i]) put(labels[i]!, 'text', 10, 'muted');
      if (values[i]) put(values[i]!, 'value', 10, 'ink', 'right');
      y += 17;
    }
  };
  const paragraph = (text: string, size: number, leading: number) => {
    for (const line of wrap(text, 'text', size, W - 2 * M)) {
      put(line, 'text', size, 'muted');
      y += leading;
    }
  };

  put(s.studio.name, 'display', 26);
  y += 36;
  for (const l of s.studio.lines) paragraph(l, 9, 14);
  y += 12;
  rule();
  put(s.title, 'title', 18);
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
  put(s.strong[0], 'strong', 13);
  put(s.strong[1], 'strong', 18, 'ink', 'right');
  y += 34;
  rule();
  paragraph(s.foot, 8, 12);
  return { height: Math.max(MIN_H, Math.ceil(y + M)), marks };
}

/** Every string the sheet prints. */
export const wordsOf = (s: Sheet): string[] => [
  s.studio.name,
  ...s.studio.lines,
  s.title,
  ...[...s.head, ...s.items, ...s.totals, s.strong].flat(),
  s.foot,
];
