#!/usr/bin/env node
// Runs a command with a throwaway local API available (fresh local D1/R2 in apps/api/.wrangler/stack).
//   node scripts/with-api.mjs astro build
// The build reads its content from the API (PUBLIC_API_URL), so a local build needs one running. This starts
// `wrangler dev`, applies migrations, seeds when STACK_SEED=1, runs your command with PUBLIC_API_URL set, and always stops it.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(here, '../../api');
const distDir = resolve(here, '../dist');
const state = resolve(apiDir, '.wrangler/stack');
const port = process.env.STACK_API_PORT ?? '8787';
const apiUrl = `http://127.0.0.1:${port}`;
const win = process.platform === 'win32';

const cmd = process.argv.slice(2);
const seedFlag = cmd[0] === '--seed' && Boolean(cmd.shift());
if (!cmd.length) {
  console.error('Usage: with-api.mjs <command...>');
  process.exit(2);
}

const run = (args, opts = {}) =>
  spawnSync('pnpm', ['exec', ...args], { cwd: apiDir, stdio: 'inherit', shell: win, ...opts });

rmSync(state, { recursive: true, force: true });
// every command run here builds the site again, so start empty: no old files to remove while wrangler is watching
rmSync(distDir, { recursive: true, force: true });
mkdirSync(distDir, { recursive: true }); // wrangler needs the assets folder to exist
// no keyboard input: in a terminal window wrangler would stop and ask before applying
const mig = run(['wrangler', 'd1', 'migrations', 'apply', 'studio', '--local', '--persist-to', state], {
  stdio: ['ignore', 'inherit', 'inherit'],
});
if (mig.status !== 0) process.exit(mig.status ?? 1);

// With STACK_SEED=1: a local admin with a random one-off password, then placeholder content once the API is up.
const seeding = seedFlag || Boolean(process.env.STACK_SEED);
const seedEnv = {
  SEED_ADMIN_EMAIL: 'seed@aarambh.test',
  SEED_ADMIN_PASSWORD: process.env.STACK_ADMIN_PASSWORD ?? randomBytes(18).toString('base64url'),
};
if (seeding) {
  const admin = spawnSync(
    'node',
    [resolve(apiDir, 'scripts/admin.mjs'), 'create', seedEnv.SEED_ADMIN_EMAIL],
    {
      cwd: apiDir,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, ADMIN_PASSWORD: seedEnv.SEED_ADMIN_PASSWORD, WRANGLER_PERSIST_TO: state },
    },
  );
  if (admin.status !== 0) process.exit(admin.status ?? 1);
}

const api = spawn(
  'pnpm',
  [
    'exec',
    'wrangler',
    'dev',
    '--port',
    port,
    '--ip',
    // scripts/phone.mjs opens the stack to the local network; everything else stays on this computer
    process.env.STACK_IP ?? '127.0.0.1',
    '--persist-to',
    state,
    // the local rebuild watcher (not a secret; production uses a Pages deploy hook stored as one)
    '--var',
    'REBUILD_HOOK_URL:http://127.0.0.1:8788/rebuild',
    // a throwaway key for this local stack only (production uses a Worker secret)
    '--var',
    `IP_HASH_SECRET:${randomBytes(24).toString('base64url')}`,
    '--var',
    `GALLERY_SECRET:${randomBytes(24).toString('base64url')}`,
    // offline stand-in for the Turnstile check (local only; the real one needs the studio's Cloudflare account)
    '--var',
    'TURNSTILE_STUB:1',
    // the address a phone uses must pass the Origin check
    ...(process.env.STACK_ORIGIN
      ? ['--var', `ALLOWED_ORIGINS:http://127.0.0.1:${port},${process.env.STACK_ORIGIN}`]
      : []),
  ],
  {
    cwd: apiDir,
    stdio: ['ignore', 'ignore', 'inherit'],
    shell: win,
  },
);
const stop = () => {
  if (api.pid == null) return;
  if (win) spawnSync('taskkill', ['/pid', String(api.pid), '/T', '/F'], { stdio: 'ignore' });
  else api.kill('SIGTERM');
};
process.on('exit', stop);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));

async function waitForApi() {
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(`${apiUrl}/api/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`The local API did not start on ${apiUrl}`);
}

try {
  await waitForApi();
  if (seeding) {
    const seed = spawnSync('node', [resolve(here, 'seed.mjs'), apiUrl], {
      stdio: 'inherit',
      env: { ...process.env, ...seedEnv },
    });
    if (seed.status !== 0) throw new Error('Seeding failed');
  }
  const res = spawnSync(cmd[0], cmd.slice(1), {
    cwd: resolve(here, '..'),
    stdio: 'inherit',
    shell: win,
    env: { ...process.env, ...(seeding ? seedEnv : {}), PUBLIC_API_URL: apiUrl },
  });
  process.exitCode = res.status ?? 1;
} catch (err) {
  console.error(String(err));
  process.exitCode = 1;
} finally {
  stop();
}
