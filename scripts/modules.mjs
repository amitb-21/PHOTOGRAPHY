// The modules and areas of the repo, in one place (docs/PROJECT_MAP.md describes each).
// A module is a folder under packages/ or apps/api/src/modules/ with an index.ts entry point.
// An area is code that is not yet a module but gets its own graph (the admin screens, the site's scripts…).
import { readdirSync, statSync } from 'node:fs';

const dirs = (base) => {
  try {
    return readdirSync(base).filter((n) => statSync(`${base}/${n}`).isDirectory());
  } catch {
    return [];
  }
};

export function modules() {
  const found = [];
  for (const n of dirs('packages')) found.push({ name: `pkg-${n}`, path: `packages/${n}/` });
  for (const n of dirs('apps/api/src/modules'))
    found.push({ name: `api-${n}`, path: `apps/api/src/modules/${n}/` });
  return found;
}

export const areas = [
  { name: 'api-core', path: 'apps/api/src/lib/' },
  { name: 'api-routes', path: 'apps/api/src/routes/' },
  { name: 'web-admin', path: 'apps/web/src/admin/' },
  { name: 'web-estimator', path: 'apps/web/src/estimator/' },
  { name: 'web-booking', path: 'apps/web/src/booking/' },
  { name: 'web-documents', path: 'apps/web/src/documents/' },
  { name: 'web-motion', path: 'apps/web/src/motion/' },
  { name: 'web-lib', path: 'apps/web/src/lib/' },
  { name: 'web-scripts', path: 'apps/web/src/scripts/' },
].filter((a) =>
  dirs(a.path.replace(/\/$/, '').split('/').slice(0, -1).join('/')).includes(
    a.path.split('/').slice(-2, -1)[0],
  ),
);
