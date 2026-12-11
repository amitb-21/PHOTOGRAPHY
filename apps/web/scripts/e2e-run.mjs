#!/usr/bin/env node
// Builds the site against the local stack and runs the Playwright suites. Started through with-api.mjs:
//   pnpm --filter web test:e2e                      everything
//   pnpm --filter web test:e2e admin -g "upload"    one suite, with Playwright arguments
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
if (!process.env.PUBLIC_API_URL) {
  console.error('Run this through with-api.mjs (pnpm --filter web test:e2e)');
  process.exit(2);
}
const SUITES = ['site', 'admin', 'done-when'];
// `load` is a slow measurement, run only when asked for by name
const [first, ...rest] = process.argv.slice(2);
const only = [...SUITES, 'load'].includes(first) ? first : null;
const extra = only ? rest : process.argv.slice(2);
const runDir = `test-results/runs/${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`;

const quote = (a) => (win && /\s/.test(a) ? `"${a}"` : a);
const run = (args, env = {}) =>
  spawnSync('pnpm', ['exec', ...args.map(quote)], {
    cwd: web,
    stdio: 'inherit',
    shell: win,
    env: { ...process.env, ...env },
  }).status ?? 1;

// Build beside the live folder and copy it over when finished (as the rebuild watcher does). `wrangler dev` watches
// dist and reloads on every change: building straight into it, it can read one of Astro's temporary files just as
// Astro deletes it, and the local server dies. with-api.mjs starts with an empty dist, so nothing needs removing.
const next = resolve(web, 'dist-next');
if (run(['astro', 'build'], { BUILD_OUT_DIR: next }) !== 0) process.exit(1);
cpSync(next, resolve(web, 'dist'), { recursive: true, force: true });
rmSync(next, { recursive: true, force: true });

/** The local stand-in for the Pages deploy hook; only the done-when suite wants real rebuilds. */
async function startWatcher() {
  const watcher = spawn('node', [resolve(web, '../api/scripts/rebuild-watcher.mjs')], {
    stdio: 'inherit',
    env: process.env,
  });
  for (let i = 0; i < 30; i++) {
    if (
      await fetch('http://127.0.0.1:8788/status').then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return () => {
    if (win) spawnSync('taskkill', ['/pid', String(watcher.pid), '/T', '/F'], { stdio: 'ignore' });
    else watcher.kill('SIGTERM');
  };
}

const failed = [];
for (const suite of only ? [only] : SUITES) {
  const stop = suite === 'done-when' ? await startWatcher() : null;
  const status = run(['playwright', 'test', ...extra], { E2E_SUITE: suite, E2E_RUN_DIR: runDir });
  stop?.();
  if (status !== 0) failed.push(suite);
}
console.log(`\n[e2e] traces, screenshots and reports: apps/web/${runDir}/<suite>/`);
console.log(failed.length ? `[e2e] FAILED: ${failed.join(', ')}` : '[e2e] all suites passed');
process.exit(failed.length ? 1 : 0);
