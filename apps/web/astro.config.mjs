import { defineConfig } from 'astro/config';

// In dev, the browser talks to one origin: /api and /media go to the local Worker (pnpm --filter api dev).
const worker = process.env.DEV_API_URL ?? 'http://127.0.0.1:8787';

export default defineConfig({
  output: 'static',
  // The local rebuild watcher builds into dist-next and swaps it in only if the build succeeds.
  outDir: process.env.BUILD_OUT_DIR ?? './dist',
  devToolbar: { enabled: false },
  vite: { server: { proxy: { '/api': worker, '/media': worker } } },
});
