import { defineConfig, devices } from '@playwright/test';

const PORT = 5232;

/** E2E веб-приложения: галерея UI (`?gallery=1`) — скриншоты раскладок и проверки ввода. */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1600, height: 940 },
  },
  webServer: {
    command: `pnpm exec vite --port ${PORT} --strictPort --bypass-lock`,
    cwd: import.meta.dirname,
    url: `http://localhost:${PORT}/?gallery=1`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
