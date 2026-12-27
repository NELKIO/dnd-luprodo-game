import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import { parseAttribution } from './src/credits/parseAttribution.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ATTRIBUTION = resolve(here, '../../assets/ATTRIBUTION.md');
const HUB_SHOTS = resolve(here, 'public/hub');

/** Виртуальный модуль из файла или папки: перезагрузка модуля в dev при изменении источника. */
function virtualModule(name: string, watch: string, build: () => unknown): Plugin {
  const id = `virtual:${name}`;
  const rid = `\0${id}`;
  const reload = (server: ViteDevServer, file: string) => {
    if (!file.startsWith(watch)) return;
    const mod = server.moduleGraph.getModuleById(rid);
    if (mod) void server.reloadModule(mod);
  };
  return {
    name: `luprodo:${name}`,
    resolveId: (source) => (source === id ? rid : null),
    load(source) {
      if (source !== rid) return null;
      if (lstatSync(watch, { throwIfNoEntry: false })?.isFile()) this.addWatchFile(watch);
      return `export default ${JSON.stringify(build())};`;
    },
    configureServer(server) {
      server.watcher.add(watch);
      for (const ev of ['add', 'change', 'unlink'] as const) server.watcher.on(ev, (f) => reload(server, f));
    },
  };
}

/** Титры: `assets/ATTRIBUTION.md` → JSON при сборке (CC-BY, ИИ-арт, шрифты, паки). */
const credits = () =>
  virtualModule('luprodo-credits', ATTRIBUTION, () => parseAttribution(readFileSync(ATTRIBUTION, 'utf8')));

/** Какие превью есть в `public/hub/<preset>.jpg` (пишет `tools/e2e/screenshots.spec.ts`) — без запросов 404. */
const hubShots = () =>
  virtualModule('luprodo-hub-shots', HUB_SHOTS, () =>
    existsSync(HUB_SHOTS)
      ? readdirSync(HUB_SHOTS)
          .filter((f) => f.endsWith('.jpg'))
          .map((f) => f.slice(0, -4))
      : [],
  );

/** Переписывает абсолютные `url("/assets/...")` в собранных `dist/assets/*.css` на относительные `url("./...")`. */
function relativeCssAssets(): Plugin {
  return {
    name: 'luprodo:relative-css-assets',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (asset.type !== 'asset' || !fileName.startsWith('assets/') || !fileName.endsWith('.css')) continue;
        const src = typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source);
        const rewritten = src.replace(/url\((["']?)\/assets\//g, 'url($1./');
        if (rewritten !== src) asset.source = rewritten;
      }
    },
  };
}

/**
 * `VITE_HMR=0` (e2e `tools/e2e`): без HMR — правки других пакетов во время прогона не перезапускают страницу на полпути.
 */
export default defineConfig({
  base: './',
  plugins: [react(), credits(), hubShots(), relativeCssAssets()],
  build: {
    // The prebuilt Three.js renderer alone is ~710 kB. Keep game data below this budget
    // and cache each pack and its translations separately across content releases.
    chunkSizeWarningLimit: 750,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-three', test: /[\\/]node_modules[\\/]three[\\/]/ },
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'srd-locales', test: /[\\/]core-srd521[\\/].*\.json$/ },
            { name: 'extended-locales', test: /[\\/]extended-2024[\\/].*\.json$/ },
            { name: 'srd', test: /[\\/]core-srd521[\\/]/ },
            { name: 'extended', test: /[\\/]extended-2024[\\/]/ },
            { name: 'game-content', test: /[\\/]packages[\\/]content[\\/]/ },
          ],
        },
      },
    },
  },
  ...(process.env.VITE_HMR === '0' ? { server: { hmr: false } } : {}),
});
