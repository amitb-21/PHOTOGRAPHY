#!/usr/bin/env node
// Try the site and the dashboard from a phone on the same network (for example the phone's own hotspot).
//   pnpm --filter web phone          Ctrl+C or closing the window stops it
//   pnpm --filter web laptop         the same, but only this computer can open it
// Pictures in ../../../studio-test-photos (or SEED_PHOTOS=<folder>) replace the placeholder art; they stay
// outside git (see seed.mjs and design-photos.mjs).
// Starts a throwaway local stack with placeholder content on all network interfaces, plus the rebuild watcher.
// LOCAL TESTING ONLY: anyone on that network can reach it, including the dev routes, so use a network you trust.
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = '8787';
const laptop = process.argv.includes('--laptop');
const nets = networkInterfaces();
const ip = laptop
  ? '127.0.0.1'
  : (process.env.PHONE_IP ?? nets['Wi-Fi']?.find((a) => a.family === 'IPv4' && !a.internal)?.address);
if (!ip) {
  console.error(
    'No Wi-Fi address found. Connect to the network, or set PHONE_IP to this computer’s address.',
  );
  process.exit(1);
}

// Easy to type on a phone, new on every start, and never in git (test-results is ignored).
const words =
  'amber banyan cedar delta ember fern grove harbor indigo jasmine kite lotus maple nimbus olive pearl'.split(
    ' ',
  );
const password = `${Array.from({ length: 3 }, () => words[randomInt(words.length)]).join('-')}-${randomInt(1000, 10000)}`;
const origin = `http://${ip}:${port}`;
const loginFile = resolve(web, 'test-results/phone-login.txt');
mkdirSync(dirname(loginFile), { recursive: true });
writeFileSync(
  loginFile,
  `Site:      ${origin}/\nDashboard: ${origin}/admin/\nEmail:     seed@aarambh.test\nPassword:  ${password}\n`,
);
console.log(`\n  Site:      ${origin}/\n  Dashboard: ${origin}/admin/\n  Login:     ${loginFile}\n`);
console.log('  Starting (about a minute). Ready when you see "[rebuild-watcher] listening".\n');

const folder = process.env.SEED_PHOTOS ?? resolve(web, '../../../studio-test-photos');
const photos = existsSync(folder) && readdirSync(folder).some((f) => /.(jpe?g|png|webp)$/i.test(f));
if (photos) spawnSync('node', [resolve(web, 'scripts/design-photos.mjs'), folder], { stdio: 'inherit' });

const res = spawnSync(
  'node',
  [
    resolve(web, 'scripts/with-api.mjs'),
    '--seed',
    'pnpm exec astro build && node ../api/scripts/rebuild-watcher.mjs',
  ],
  {
    cwd: web,
    stdio: 'inherit',
    env: {
      ...process.env,
      STACK_IP: laptop ? '127.0.0.1' : '0.0.0.0',
      STACK_ORIGIN: origin,
      STACK_ADMIN_PASSWORD: password,
      ...(photos ? { SEED_PHOTOS: folder } : {}),
    },
  },
);
process.exit(res.status ?? 1);
