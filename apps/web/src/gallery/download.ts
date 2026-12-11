/**
 * The customer's downloads: only the watermarked previews, saved as JPG (which every phone, WhatsApp and photo lab
 * accepts). Everything happens in the browser, one photo at a time.
 */
export const PART = 200;

/** A large selection comes as several ZIPs, so a phone never holds all of it at once. */
export const partsOf = <T>(items: T[], size = PART): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** The names inside the ZIP: the same folders, ".jpg" endings, and no two alike. */
export function jpgNames(paths: string[]) {
  const used = new Set<string>();
  return paths.map((path) => {
    const base = path.replace(/\.[^./]*$/, '');
    let name = `${base}.jpg`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n}).jpg`;
    used.add(name.toLowerCase());
    return name;
  });
}

async function asJpg(url: string): Promise<Blob> {
  // not from the cache: the copy the page showed was fetched without cross-site permission
  const res = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (!res.ok) throw new Error('A photo could not be fetched. Check your connection and try again.');
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = Object.assign(document.createElement('canvas'), {
    width: bitmap.width,
    height: bitmap.height,
  });
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  const jpg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
  canvas.width = canvas.height = 0; // give the memory back now
  if (!jpg) throw new Error('This browser could not save the photo.');
  return jpg;
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadOne(url: string, path: string) {
  save(await asJpg(url), jpgNames([path])[0]!.split('/').pop()!);
}

export async function downloadZip(
  files: { url: string; path: string }[],
  zipName: string,
  onProgress: (done: number) => void,
) {
  const { zipSync } = await import('fflate');
  const names = jpgNames(files.map((f) => f.path));
  const entries: Record<string, Uint8Array> = {};
  for (const [i, file] of files.entries()) {
    entries[names[i]!] = new Uint8Array(await (await asJpg(file.url)).arrayBuffer());
    onProgress(i + 1);
  }
  // photos are already compressed: storing them is quick and no larger
  save(new Blob([zipSync(entries, { level: 0 }) as BlobPart], { type: 'application/zip' }), zipName);
}
