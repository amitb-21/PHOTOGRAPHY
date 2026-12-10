import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';

describe('csv for Excel', () => {
  it('quotes what needs quoting and leaves plain values alone', () => {
    expect(csvCell('Asha Rao')).toBe('Asha Rao');
    expect(csvCell('Rao, Asha')).toBe('"Rao, Asha"');
    expect(csvCell('the "big" day')).toBe('"the ""big"" day"');
    expect(csvCell(25000)).toBe('25000');
    expect(csvCell(null)).toBe('');
  });
  it('keeps a long UTR as text and never lets a name act as a formula', () => {
    expect(csvCell('412345678901')).toBe('"\t412345678901"');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\t=HYPERLINK(""x"")"');
    expect(csvCell('+91 98765')).toBe('"\t+91 98765"');
  });
  it('starts with a byte-order mark and ends each row with CRLF', () => {
    expect(
      toCsv([
        ['a', 'b'],
        ['ଆଶା', 1],
      ]),
    ).toBe('\ufeffa,b\r\nଆଶା,1\r\n');
  });
});
