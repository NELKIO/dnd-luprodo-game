import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CheckpointId } from '@luprodo/game';
import type { SkinId } from '@luprodo/render-core';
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

/** Какие снимки стилей есть в `public/hub/<skin>.jpg` (пишет `tools/e2e/screenshots.spec.ts`) — без запросов 404. */
const hubShots = () =>
  virtualModule('luprodo-hub-shots', HUB_SHOTS, () =>
    existsSync(HUB_SHOTS)
      ? readdirSync(HUB_SHOTS)
          .filter((f) => f.endsWith('.jpg'))
          .map((f) => f.slice(0, -4))
      : [],
  );

/** Only these 21 exact URL paths can ever resolve to files, in development or production. */
function stage0Screens(): Plugin[] {
  const dir = resolve(here, '../../docs/stage0/screens');
  const base = '/stage0-screens';
  const skins: SkinId[] = ['s2-stylized-3d', 's3-manhwa', 's4-pixel-3d'];
  const points: CheckpointId[] = ['start', 'dialogue', 'roll', 'combat', 'aoe', 'inventory', 'end'];
  const files = new Map<string, string>();
  for (const skin of skins) {
    for (const cp of points) files.set(`${base}/${skin}/${cp}.jpg`, resolve(dir, skin, `${cp}.jpg`));
  }
  const available = (path: string) => {
    const file = files.get(path);
    if (!file || !lstatSync(dirname(file), { throwIfNoEntry: false })?.isDirectory()) return;
    return lstatSync(file, { throwIfNoEntry: false })?.isFile() ? file : undefined;
  };
  return [
    virtualModule('luprodo-compare-shots', dir, () => ({
      base,
      shots: Object.fromEntries(
        skins.map((skin) => [skin, points.filter((cp) => available(`${base}/${skin}/${cp}.jpg`))]),
      ),
    })),
    {
      name: 'luprodo:stage0-screens',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split('?')[0];
          if (!path?.startsWith(`${base}/`)) return next();
          const file = available(path);
          if (!file) {
            res.statusCode = 404;
            return res.end();
          }
          res.setHeader('Content-Type', 'image/jpeg');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(readFileSync(file));
        });
      },
      generateBundle() {
        for (const path of files.keys()) {
          const file = available(path);
          if (file) this.emitFile({ type: 'asset', fileName: path.slice(1), source: readFileSync(file) });
        }
      },
    },
  ];
}

/**
 * `VITE_HMR=0` (e2e `tools/e2e`): без HMR — правки других пакетов во время прогона не перезапускают страницу на полпути.
 */
export default defineConfig({
  plugins: [react(), credits(), hubShots(), stage0Screens()],
  ...(process.env.VITE_HMR === '0' ? { server: { hmr: false } } : {}),
});
