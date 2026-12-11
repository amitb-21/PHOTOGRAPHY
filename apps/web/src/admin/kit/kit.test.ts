import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { KIT_BAT, KIT_LIST, KIT_SCRIPT, kitCsv, kitFolder, lightroomList, sizeFolder } from './kit';

const pick = (path: string, printSize = '', quantity = 1) => ({ path, printSize, quantity });

describe('the kit list', () => {
  it('makes folder names Windows accepts', () => {
    expect(kitFolder('Asha / "Ravi": 2026?', 'AB12CD')).toBe('Selected - Asha Ravi 2026 - AB12CD');
    expect(kitFolder('..', 'AB12CD')).toBe('Selected - Customer - AB12CD');
    expect([sizeFolder('', 1), sizeFolder('4x6', 1), sizeFolder('4x6', 2), sizeFolder('', 3)]).toEqual([
      '',
      '4x6',
      '4x6 x2',
      '3 copies',
    ]);
    expect(sizeFolder('..\\..\\x', 1)).not.toContain('..\\');
  });
  it('quotes every field', () => {
    const csv = kitCsv([pick('Say "cheese", 1.jpg', '4x6', 2)], 'Selected - A - B');
    expect(csv).toContain('"Say ""cheese"", 1.jpg","4x6","2","Selected - A - B\\4x6 x2"');
  });
  it('lists names for Lightroom once, without folders or endings', () => {
    expect(lightroomList(['Haldi/IMG_1.jpg', 'IMG_2.JPG', 'Sangeet/IMG_1.jpg'])).toBe('IMG_1, IMG_2');
  });
});

/** Runs the real script, as a double-click would. Windows only. */
describe.runIf(process.platform === 'win32')('the copy script on Windows', () => {
  const made: string[] = [];
  afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

  function shoot(files: string[]) {
    const root = mkdtempSync(join(tmpdir(), 'kit test (a & b) '));
    made.push(root);
    for (const f of files) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), `original of ${f}`);
    }
    return root;
  }
  function run(
    root: string,
    picks: ReturnType<typeof pick>[],
    folder = kitFolder("Meera & D'Souza", 'AB12CD'),
  ) {
    writeFileSync(join(root, KIT_SCRIPT), KIT_BAT);
    writeFileSync(join(root, KIT_LIST), kitCsv(picks, folder));
    const res = spawnSync('cmd.exe', ['/d', '/c', `""${join(root, KIT_SCRIPT)}""`], {
      cwd: tmpdir(),
      input: '\r\n',
      encoding: 'utf8',
      windowsVerbatimArguments: true,
      timeout: 60_000,
    });
    return { out: res.stdout + res.stderr, folder: join(root, folder) };
  }
  const tree = (dir: string) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/'))
      .sort();

  const files = [
    'IMG_0001.JPG',
    'IMG_0001.CR3',
    'IMG_0001.xmp',
    'IMG_0002.jpg',
    'IMG_00020.jpg',
    'Haldi/IMG_0001.jpg',
    'Haldi/Close ups/Bride & groom (1) 100% [final]!.jpg',
    'Haldi/Close ups/Bride & groom (1) 100% [final]!.NEF',
    'संगीत/फोटो 1.jpg',
  ];

  it('copies the chosen originals with their RAW files, by size, and notes what is missing', () => {
    const root = shoot(files);
    const { out, folder } = run(root, [
      pick('img_0001.jpg'), // capitals differ
      pick('IMG_0002.jpg', '4x6', 2),
      pick('Haldi/Close ups/Bride & groom (1) 100% [final]!.jpg', '8x12'),
      pick('संगीत/फोटो 1.jpg'),
      pick('Haldi/IMG_0999.jpg'),
    ]);
    expect(out).toContain('7 files copied.');
    expect(out).toContain('1 chosen photos were NOT found');
    expect(tree(folder)).toEqual(
      [
        '4x6 x2/IMG_0002.jpg',
        '8x12/Haldi/Close ups/Bride & groom (1) 100% [final]!.NEF',
        '8x12/Haldi/Close ups/Bride & groom (1) 100% [final]!.jpg',
        'IMG_0001.CR3',
        'IMG_0001.JPG',
        'IMG_0001.xmp',
        'missing.txt',
        'संगीत/फोटो 1.jpg',
      ].sort(),
    );
    expect(readFileSync(join(folder, 'missing.txt'), 'utf8')).toContain('Haldi/IMG_0999.jpg');
    // the originals are all still there, unchanged
    for (const f of files) expect(readFileSync(join(root, f), 'utf8')).toBe(`original of ${f}`);
  }, 90_000);

  it('run again, overwrites nothing and does not copy its own copies', () => {
    const root = shoot(['A.jpg', 'B.jpg']);
    const first = run(root, [pick('A.jpg')]);
    writeFileSync(join(first.folder, 'A.jpg'), 'edited by the studio');
    const again = run(root, [pick('A.jpg'), pick('B.jpg')]);
    expect(again.out).toContain('1 files copied.');
    expect(again.out).toContain('1 were already there');
    expect(readFileSync(join(again.folder, 'A.jpg'), 'utf8')).toBe('edited by the studio');
    expect(tree(again.folder)).toEqual(['A.jpg', 'B.jpg']);
  }, 90_000);

  it('will not write outside a "Selected - …" folder', () => {
    const root = shoot(['A.jpg']);
    const { out } = run(root, [pick('A.jpg')], '..\\elsewhere');
    expect(out).toContain('odd folder');
    expect(tree(root)).toEqual([KIT_SCRIPT, 'A.jpg', KIT_LIST].sort());
  }, 90_000);

  it('uses no network', () => {
    expect(KIT_BAT).not.toMatch(/http|Invoke-WebRequest|Invoke-RestMethod|Net\.|curl|wget|bitsadmin/i);
    expect(KIT_BAT).not.toMatch(/Remove-Item|Move-Item|Rename-Item|\bdel\b|\brd\b|\brmdir\b/i);
  });
});
