#!/usr/bin/env node
// One-off: makes the 960 px copy for photos uploaded before that size existed.
//   node scripts/backfill-960.mjs            the local database and storage
//   node scripts/backfill-960.mjs --remote   production (run BEFORE deploying code that lists the 960 size)
// Each copy is scaled down from the 2048 one, so a watermark carries over. Safe to run again: photos that
// already have a 960 copy are left alone. Needs `wrangler login` for --remote.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const api = resolve(dirname(fileURLToPath(import.meta.url)), '../../api');
const wrangler = resolve(api, 'node_modules/wrangler/bin/wrangler.js');
const remote = process.argv.includes('--remote');
const where = remote
  ? ['--remote', '--env', 'production']
  : [
      '--local',
      ...(process.env.WRANGLER_PERSIST_TO ? ['--persist-to', process.env.WRANGLER_PERSIST_TO] : []),
    ];

const run = (args) =>
  spawnSync(process.execPath, [wrangler, ...args, ...where], { cwd: api, encoding: 'utf8' });
const fail = (what, res) => {
  console.error(`${what} failed:\n${res.stderr || res.stdout}`);
  process.exit(1);
};

const query = run([
  'd1',
  'execute',
  'studio',
  '--json',
  '--command',
  "SELECT r2_key_base AS base FROM photos WHERE status = 'ready'",
]);
if (query.status !== 0) fail('Reading the photo list', query);
const rows = JSON.parse(query.stdout.slice(query.stdout.indexOf('[')))[0].results;

const dir = mkdtempSync(join(tmpdir(), 'backfill-'));
// the stored base already starts with `photos/`
const object = (base, size) => `studio-media/${base}-${size}.webp`;
let made = 0;
let had = 0;
for (const { base } of rows) {
  const small = join(dir, 'small.webp');
  if (run(['r2', 'object', 'get', object(base, 960), '--file', small]).status === 0) {
    had++;
    continue;
  }
  const big = join(dir, 'big.webp');
  const got = run(['r2', 'object', 'get', object(base, 2048), '--file', big]);
  if (got.status !== 0) fail(`Reading ${base}`, got);
  await sharp(readFileSync(big))
    .resize({ width: 960, height: 960, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 }) // the same quality as the browser's uploads
    .toFile(small);
  const put = run([
    'r2',
    'object',
    'put',
    object(base, 960),
    '--file',
    small,
    '--content-type',
    'image/webp',
    '--cache-control',
    'public, max-age=31536000, immutable',
  ]);
  if (put.status !== 0) fail(`Writing ${base}`, put);
  made++;
}
rmSync(dir, { recursive: true, force: true });
console.log(`960 px copies: ${made} made, ${had} already there, ${rows.length} photos.`);
