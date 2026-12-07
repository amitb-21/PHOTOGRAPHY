#!/usr/bin/env node
// Local stand-in for the Cloudflare Pages deploy hook.
//   pnpm --filter api rebuild-watcher
// The Worker POSTs to http://127.0.0.1:8788/rebuild (REBUILD_HOOK_URL in apps/api/.dev.vars). A Worker cannot spawn
// processes, so this small Node server does it: it runs the site build and answers 202 straight away.
// A request that arrives while a build is running is remembered and triggers exactly one more build afterwards.
import { createServer } from 'node:http';
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const PORT = Number(process.env.WATCHER_PORT ?? 8788);
const API_URL = process.env.PUBLIC_API_URL ?? 'http://127.0.0.1:8787';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
// Builds go to dist-next; the live apps/web/dist is updated only after a successful build, so a failed build
// (API down, bad data) never empties the local site: the same guarantee Cloudflare Pages gives (a failed build is not deployed).
const liveDir = resolve(root, 'apps/web/dist');
const nextDir = resolve(root, 'apps/web/dist-next');
// Override with REBUILD_CMD for tests (a single shell command string).
const command = process.env.REBUILD_CMD ?? 'pnpm --filter web build';

let running = false;
let queued = false;
let runs = 0;
let lastExit = null;

/**
 * Make the live folder match the new build without removing the folder itself: `wrangler dev` watches it, and
 * replacing it kills that watch on Windows, after which later builds are never served.
 */
function publish(from, to) {
  cpSync(from, to, { recursive: true, force: true });
  for (const entry of readdirSync(to, { recursive: true })) {
    if (!existsSync(join(from, entry))) rmSync(join(to, entry), { recursive: true, force: true });
  }
  rmSync(from, { recursive: true, force: true });
}

function build() {
  running = true;
  queued = false;
  const n = ++runs;
  const started = Date.now();
  console.log(`[rebuild-watcher] build #${n} started: ${command}`);
  const child = spawn(command, {
    cwd: root,
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, PUBLIC_API_URL: API_URL, BUILD_OUT_DIR: nextDir },
  });
  child.on('exit', (code) => {
    lastExit = code;
    if (code === 0 && existsSync(nextDir)) {
      publish(nextDir, liveDir);
      console.log('[rebuild-watcher] new build is live (apps/web/dist updated)');
    } else if (code !== 0) {
      rmSync(nextDir, { recursive: true, force: true });
      console.error('[rebuild-watcher] build FAILED: the previous site is still being served');
    }
    running = false;
    console.log(
      `[rebuild-watcher] build #${n} finished with code ${code} in ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
    if (queued) build();
  });
}

const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/rebuild') {
    if (running) {
      queued = true;
      res.writeHead(202, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: 'queued' }));
    } else {
      build();
      res.writeHead(202, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: 'started' }));
    }
    return;
  }
  if (req.method === 'GET' && req.url === '/status') {
    res
      .writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ running, queued, runs, lastExit }));
    return;
  }
  res.writeHead(404).end();
});

server.listen(PORT, '127.0.0.1', () =>
  console.log(
    `[rebuild-watcher] listening on http://127.0.0.1:${PORT}/rebuild (builds with PUBLIC_API_URL=${API_URL})`,
  ),
);
