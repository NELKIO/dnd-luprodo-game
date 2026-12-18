import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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
      if (existsSync(watch)) this.addWatchFile(watch);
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

/** Какие снимки стилей есть в `public/hub/<skin>.jpg` (пишет `tools/e2e/screenshots.spec.ts`) — без запросов 404. */
const hubShots = () =>
  virtualModule('luprodo-hub-shots', HUB_SHOTS, () =>
    existsSync(HUB_SHOTS)
      ? readdirSync(HUB_SHOTS)
          .filter((f) => f.endsWith('.jpg'))
          .map((f) => f.slice(0, -4))
      : [],
  );

/**
 * `three` для запасного рендера хаба разрешается так же, как из `@luprodo/render-core` (тот же экземпляр модуля):
 * у `apps/web` нет своей зависимости `three` (агенты не запускают `pnpm add`; см. отчёт B5).
 */
function threeFromRenderCore(): Plugin {
  const src = join(here, 'src');
  const from = resolve(here, '../../packages/render-core/src/index.ts');
  return {
    name: 'luprodo:three-from-render-core',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (source !== 'three' || !importer?.startsWith(src)) return null;
      return this.resolve(source, from, { ...options, skipSelf: true });
    },
  };
}

/**
 * `VITE_HMR=0` (e2e `tools/e2e`): без HMR — правки других пакетов во время прогона не перезапускают страницу на полпути.
 */
export default defineConfig({
  plugins: [react(), credits(), hubShots(), threeFromRenderCore()],
  ...(process.env.VITE_HMR === '0' ? { server: { hmr: false } } : {}),
});
