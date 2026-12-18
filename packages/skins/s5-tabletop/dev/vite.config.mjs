// Dev-страница S5: `node_modules/.bin/vite packages/skins/s5-tabletop/dev` (из корня репозитория).
// Без импорта `vite` (пакет от него не зависит); ассеты — из apps/web/public (только чтение);
// React для `&ui=1` — тот же экземпляр, что у @luprodo/ui.
const root = new URL('../../../../', import.meta.url).pathname;
export default {
  cacheDir: `${root}node_modules/.vite/s5-dev`,
  publicDir: `${root}apps/web/public`,
  resolve: {
    alias: [
      { find: /^react$/, replacement: `${root}packages/ui/node_modules/react/index.js` },
      { find: /^react\/(.*)$/, replacement: `${root}packages/ui/node_modules/react/$1` },
      { find: /^react-dom$/, replacement: `${root}packages/ui/node_modules/react-dom/index.js` },
      { find: /^react-dom\/(.*)$/, replacement: `${root}packages/ui/node_modules/react-dom/$1` },
    ],
  },
  server: { port: 5205, strictPort: true, fs: { allow: [root] } },
  clearScreen: false,
};
