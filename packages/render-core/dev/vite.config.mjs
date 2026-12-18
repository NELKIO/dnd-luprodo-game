// Dev-страница render-core: `node_modules/.bin/vite packages/render-core/dev` (из корня репозитория).
// Без импорта `vite` — пакет render-core не зависит от него; кэш — в корневом node_modules.
export default {
  cacheDir: '../../../node_modules/.vite/render-core-dev',
  server: { port: 5199, strictPort: true },
  clearScreen: false,
};
