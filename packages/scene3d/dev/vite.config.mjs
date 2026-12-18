// Dev-страница scene3d: `node_modules/.bin/vite packages/scene3d/dev` (из корня репозитория).
// Ассеты — из apps/web/public (только чтение); без импорта `vite` — пакет от него не зависит.
export default {
  cacheDir: '../../../node_modules/.vite/scene3d-dev',
  publicDir: '../../../apps/web/public',
  server: { port: 5201, strictPort: true },
  clearScreen: false,
};
