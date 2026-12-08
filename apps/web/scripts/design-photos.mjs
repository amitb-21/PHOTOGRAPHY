#!/usr/bin/env node
// Copies web-sized versions of your own test pictures into public/test-photos (git-ignored) for the
// /design-options/ mockups. Without it the mockups use the placeholder art.  node scripts/design-photos.mjs [folder]
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = process.argv[2] ?? resolve(web, '../../../studio-test-photos');
const out = resolve(web, 'public/test-photos');
const files = readdirSync(folder)
  .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
  .sort();
if (!files.length) {
  console.error(`No .jpg, .png or .webp files in ${folder}`);
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const manifest = [];
for (const [i, file] of files.entries()) {
  const name = `t${String(i + 1).padStart(2, '0')}`;
  let size;
  const widths = [];
  for (const width of [900, 2000]) {
    const info = await sharp(resolve(folder, file))
      .rotate()
      .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 76 })
      .toFile(resolve(out, `${name}-${width}.webp`));
    size = { w: info.width, h: info.height };
    widths.push(info.width);
  }
  manifest.push({ name, file, widths, ...size });
}
writeFileSync(resolve(out, 'manifest.json'), JSON.stringify(manifest));
console.log(`${files.length} photos ready in public/test-photos`);
