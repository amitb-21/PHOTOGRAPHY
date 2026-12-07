#!/usr/bin/env node
// Usage:
//   pnpm --filter api admin:create -- owner@studio.example            (local D1)
//   pnpm --filter api admin:reset-password -- owner@studio.example --remote   (break-glass, production D1)
// The password comes from the ADMIN_PASSWORD env var, or is typed at the prompt. It never goes on the command line or into git.
// The hash is computed here (Node PBKDF2-SHA256, same algorithm as the Worker) and written with `wrangler d1 execute`.
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ITERATIONS = 100_000; // keep in sync with DEFAULT_ITERATIONS in src/lib/crypto.ts (workerd max is 100,000)
const [mode, ...rest] = process.argv.slice(2);
const remote = rest.includes('--remote');
const email = rest
  .find((a) => !a.startsWith('--'))
  ?.trim()
  .toLowerCase();

if (
  !['create', 'reset-password'].includes(mode ?? '') ||
  !email ||
  !/^[^\s'"\\;]+@[^\s'"\\;]+\.[^\s'"\\;]+$/.test(email)
) {
  console.error('Usage: admin.mjs <create|reset-password> <email> [--remote]');
  process.exit(2);
}

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('New password (min 16 chars, passphrases are fine; input is visible): ');
  rl.close();
}
if (!password || password.length < 16) {
  console.error('Password must be at least 16 characters.');
  process.exit(2);
}

const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256').toString('base64');
const saltB64 = salt.toString('base64');
const now = new Date().toISOString();
const id = randomBytes(16).toString('base64url').slice(0, 21);

const sql =
  mode === 'create'
    ? `INSERT INTO admin_users (id, email, password_hash, password_salt, iterations, created_at, updated_at) VALUES ('${id}', '${email}', '${hash}', '${saltB64}', ${ITERATIONS}, '${now}', '${now}') ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, password_salt = excluded.password_salt, iterations = excluded.iterations, updated_at = excluded.updated_at;`
    : `UPDATE admin_users SET password_hash = '${hash}', password_salt = '${saltB64}', iterations = ${ITERATIONS}, updated_at = '${now}' WHERE email = '${email}'; DELETE FROM sessions WHERE admin_id IN (SELECT id FROM admin_users WHERE email = '${email}'); DELETE FROM login_failures;`;

// SQL goes through a temp file: shells mangle quotes in --command, especially on Windows.
const dir = mkdtempSync(join(tmpdir(), 'admin-'));
const file = join(dir, 'stmt.sql');
writeFileSync(file, sql);
const args = ['wrangler', 'd1', 'execute', 'studio', remote ? '--remote' : '--local', '--file', file];
// Local stacks (tests, seed) keep their own database folder.
if (!remote && process.env.WRANGLER_PERSIST_TO) args.push('--persist-to', process.env.WRANGLER_PERSIST_TO);
const res = spawnSync('pnpm', ['exec', ...args], { stdio: 'inherit', shell: process.platform === 'win32' });
rmSync(dir, { recursive: true, force: true });
process.exit(res.status ?? 1);
