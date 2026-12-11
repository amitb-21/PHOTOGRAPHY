import { describe, expect, it } from 'vitest';
import { droppedFiles, photoFiles } from './folder';

const file = (name: string, type = '') => ({ name, type });
const entry = (path: string) => ({ path, file: file(path.split('/').at(-1)!) });

describe('a picked folder', () => {
  it('keeps the paths inside it, photos only, in a natural order', () => {
    const { photos, others } = photoFiles(
      [
        'Wedding/Haldi/IMG_10.JPG',
        'Wedding/Haldi/IMG_2.jpg',
        'Wedding/Haldi/IMG_2.CR3',
        'Wedding/notes.txt',
        'Wedding/.DS_Store',
        'Wedding/Haldi/._IMG_2.jpg',
        'Wedding/Selected - Meera - AB12CD/IMG_2.jpg',
        'Wedding/pano.png',
      ].map(entry),
    );
    expect(photos.map((p) => p.path)).toEqual(['Haldi/IMG_2.jpg', 'Haldi/IMG_10.JPG', 'pano.png']);
    expect(others).toBe(2); // the RAW file and the note
  });

  it('keeps folder names when several folders are given', () => {
    const { photos } = photoFiles(['Haldi/a.jpg', 'Sangeet/a.jpg'].map(entry));
    expect(photos.map((p) => p.path)).toEqual(['Haldi/a.jpg', 'Sangeet/a.jpg']);
  });

  it('reads a dropped folder through all its lots', async () => {
    const leaf = (name: string) => ({
      name,
      isDirectory: false,
      file: (done: (f: unknown) => void) => done(file(name)),
    });
    const folder = (name: string, lots: unknown[][]) => ({
      name,
      isDirectory: true,
      createReader: () => ({ readEntries: (done: (e: unknown[]) => void) => done(lots.shift() ?? []) }),
    });
    const root = folder('Shoot', [[leaf('1.jpg'), folder('Inner', [[leaf('2.jpg')]])], [leaf('3.jpg')]]);
    const found = await droppedFiles([{ webkitGetAsEntry: () => root }, { webkitGetAsEntry: () => null }]);
    expect(found.map((f) => f.path)).toEqual(['Shoot/1.jpg', 'Shoot/Inner/2.jpg', 'Shoot/3.jpg']);
  });
});
