// Dev-страница scene3d: `node_modules/.bin/vite packages/scene3d/dev` (из корня репозитория).
// Ассеты — из apps/web/public (только чтение); без импорта `vite` — пакет от него не зависит.
import { fileURLToPath } from 'node:url';

export default {
  resolve: { alias: { '/s4-dev': fileURLToPath(new URL('../../skins/s4-pixel-3d/src/renderer.ts', import.meta.url)) } },
  cacheDir: '../../../node_modules/.vite/scene3d-dev',
  publicDir: '../../../apps/web/public',
  server: { port: 5201, strictPort: true, ...(process.env.PERF_BASE ? { hmr: false, watch: null } : {}) },
  clearScreen: false,
};
