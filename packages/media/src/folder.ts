/** A picked or dropped folder as a list of photos with their paths inside it. */
import { photoKind } from './image';

export interface FolderFile<F = File> {
  path: string;
  file: F;
}

/** Not part of the shoot: hidden and system files, and the folders the selection kit makes. */
const skipped = (path: string) =>
  path.split('/').some((part) => part.startsWith('.') || /^selected - /i.test(part));

/**
 * `entries` carry paths starting with the picked folder's own name. That name is taken off when there is only one
 * folder, so choosing the same folder again (even after renaming it) gives the same paths. Anything that is not a
 * photo (RAW files, videos, notes) is counted, not uploaded.
 */
export function photoFiles<F extends { name: string; type: string }>(entries: FolderFile<F>[]) {
  const first = entries.map((e) => (e.path.includes('/') ? e.path.slice(0, e.path.indexOf('/')) : null));
  const strip = first.length > 0 && first[0] !== null && first.every((f) => f === first[0]);
  const inside = entries.map((e) => ({
    file: e.file,
    path: strip ? e.path.slice(e.path.indexOf('/') + 1) : e.path,
  }));
  const wanted = inside.filter((e) => !skipped(e.path));
  const photos = wanted.filter((e) => photoKind(e.file) !== null);
  photos.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  return { photos, others: wanted.length - photos.length };
}

/** From `<input webkitdirectory>`. */
export const pickedFiles = (files: Iterable<File>): FolderFile[] =>
  [...files].map((file) => ({ file, path: file.webkitRelativePath || file.name }));

interface Entry {
  name: string;
  isDirectory: boolean;
  file?: (done: (f: File) => void, fail: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (done: (e: Entry[]) => void, fail: (e: unknown) => void) => void };
}

async function walk(entry: Entry, path: string, into: FolderFile[]) {
  if (!entry.isDirectory) {
    const file = await new Promise<File>((done, fail) => entry.file!(done, fail));
    into.push({ file, path });
    return;
  }
  const reader = entry.createReader!();
  // a folder is handed over in lots (of 100 in Chrome) until an empty one
  for (;;) {
    const lot = await new Promise<Entry[]>((done, fail) => reader.readEntries(done, fail));
    if (!lot.length) return;
    for (const child of lot) await walk(child, `${path}/${child.name}`, into);
  }
}

/** From a drop. Call it inside the drop handler: the browser empties the list straight after. */
export function droppedFiles(items: ArrayLike<{ webkitGetAsEntry(): unknown }>): Promise<FolderFile[]> {
  const roots = Array.from(items, (i) => i.webkitGetAsEntry() as Entry | null).filter((e) => e !== null);
  return (async () => {
    const found: FolderFile[] = [];
    for (const root of roots) await walk(root, root.name, found);
    return found;
  })();
}
