import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.LUPRODO_E2E_PORT ?? 5190);
const baseURL = `http://127.0.0.1:${PORT}`;

/** E2E веб-приложения: главный хаб, редактор, симулятор битв и боевой интерфейс. */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    viewport: { width: 1600, height: 940 },
  },
  webServer: {
    command: `pnpm exec vite --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    cwd: import.meta.dirname,
    url: `${baseURL}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
