// pnpm map:check: every source file must be listed in docs/PROJECT_MAP.md (in backticks, or matched by a
// glob entry such as `apps/api/test/*.test.ts`), the map must not list files that are gone, and the
// dependency graphs in docs/deps must be current. CLAUDE.md: a new file is added to the map in the same commit.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const MAP = 'docs/PROJECT_MAP.md';
const SOURCE = /\.(ts|tsx|astro|mjs|cjs|css|sql|toml)$/;
const SKIP = /(^apps\/web\/public\/|\.d\.ts$|^reviews\/|^docs\/deps\/|^e\.tmp\.cjs$|\/meta\/)/;

const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);
const files = listed.filter((f) => (SOURCE.test(f) || /^docs\/[^/]+\.md$/.test(f)) && !SKIP.test(f));

const text = readFileSync(MAP, 'utf8');
const entries = [...text.matchAll(/`([^`\s]+\.[a-z]+|[^`\s]*\*[^`\s]*)`/g)].map((m) => m[1]);
const toRegex = (g) =>
  new RegExp(
    '^' +
      g
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*/g, '@@DS@@')
        .replace(/\*/g, '[^/]*')
        .replace(/@@DS@@/g, '.*') +
      '$',
  );
const exact = new Set(entries.filter((e) => !e.includes('*')));
const globs = entries.filter((e) => e.includes('*')).map(toRegex);

const missing = files.filter((f) => !exact.has(f) && !globs.some((g) => g.test(f)));
const all = new Set(listed);
const stale = [...exact].filter(
  (e) => /^(apps|packages|scripts|docs)\//.test(e) && !all.has(e) && !/\bnode_modules\b/.test(e),
);

let bad = false;
if (missing.length) {
  bad = true;
  console.error(`Not in ${MAP} (add one line each):\n  ${missing.join('\n  ')}`);
}
if (stale.length) {
  bad = true;
  console.error(`Listed in ${MAP} but not in the repo (moved or deleted?):\n  ${stale.join('\n  ')}`);
}
try {
  execFileSync(process.execPath, ['scripts/deps-graph.mjs', '--check'], { stdio: 'inherit' });
} catch {
  bad = true;
}
if (bad) process.exit(1);
console.log(`map:check ok: ${files.length} source files are in the map.`);
