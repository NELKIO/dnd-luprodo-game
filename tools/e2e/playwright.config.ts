import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 5240);
const WEB = join(import.meta.dirname, '../../apps/web');

/**
 * E2E (`apps/web`): меню → игра → переключение атмосферы и снимки двух пресетов. Запуск из корня репозитория:
 * `pnpm exec playwright test -c tools/e2e` (только срез: `--project slice`; снимки: `--project screens`).
 * E2E галереи UI-кита — отдельный конфиг `apps/web/playwright.config.ts` (порт 5232).
 *
 * Системный Chrome с GPU (`channel: 'chrome'`): WebGL скинов в headless-shell идёт через SwiftShader и не похож на
 * настоящий кадр. Vite запускается со своим портом, `--bypass-lock` (рядом могут работать dev-серверы других задач) и без HMR
 * (`VITE_HMR=0`): правки других пакетов во время прогона не перезагружают страницу.
 */
export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: join(import.meta.dirname, 'test-results/artifacts'),
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chrome',
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] },
  },
  projects: [
    { name: 'slice', testMatch: /slice\.spec\.ts$/ },
    { name: 'screens', testMatch: /screenshots\.spec\.ts$/ },
  ],
  webServer: {
    command: `pnpm exec vite --port ${PORT} --strictPort --bypass-lock`,
    cwd: WEB,
    url: `http://localhost:${PORT}/`,
    env: { VITE_HMR: '0' },
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
