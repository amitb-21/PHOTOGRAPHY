import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

// In dev, the browser talks to one origin: /api and /media go to the local Worker (pnpm --filter api dev).
const worker = process.env.DEV_API_URL ?? 'http://127.0.0.1:8787';

/** Dev server stand-in for public/_redirects: any /admin/... page request gets the admin shell. */
const adminFallback = {
  name: 'admin-fallback',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/admin\/[^.]*(\?|$)/.test(req.url))
        req.url = '/admin/' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
      next();
    });
  },
};

export default defineConfig({
  output: 'static',
  integrations: [react()],
  // The local rebuild watcher builds into dist-next and copies it over only if the build succeeds.
  outDir: process.env.BUILD_OUT_DIR ?? './dist',
  devToolbar: { enabled: false },
  vite: {
    plugins: [adminFallback],
    server: { proxy: { '/api': worker, '/media': worker } },
    worker: { format: 'es' },
    // Browser stack traces point at real files and lines (served next to the bundles).
    build: { sourcemap: true },
    optimizeDeps: { exclude: ['@jsquash/webp', '@studio/media'] },
  },
});
