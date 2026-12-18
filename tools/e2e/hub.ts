/**
 * Общее для e2e хаба: стили, контрольные точки, сбор ошибок консоли, ожидание готовности рендера через
 * `window.__luprodo` (debug API хаба, `apps/web/src/GameHost.tsx`).
 */
import { expect, type Page, type TestInfo } from '@playwright/test';

export const SKINS = ['s1-painted-iso', 's2-stylized-3d', 's3-manhwa', 's4-pixel-3d', 's5-tabletop'] as const;
export type Skin = (typeof SKINS)[number];
export const LAYOUT: Record<Skin, string> = {
  's1-painted-iso': 'diablo',
  's2-stylized-3d': 'bg3',
  's3-manhwa': 'webtoon',
  's4-pixel-3d': 'pixel',
  's5-tabletop': 'tabletop',
};
export const CHECKPOINTS = ['start', 'dialogue', 'roll', 'combat', 'aoe', 'inventory', 'end'] as const;
export type Checkpoint = (typeof CHECKPOINTS)[number];

/** Срез `window.__luprodo`, который читают тесты. */
export interface LpStatus {
  requested: Skin;
  active?: Skin;
  fallback: 'missing' | 'loadError' | 'initError' | null;
  ready: boolean;
  error?: string;
}

/**
 * Ошибки консоли, исключения страницы и ответы HTTP ≥ 400 — провал; предупреждения — в аннотации теста.
 * `E2E_LOG=1` — печатать всю консоль браузера (отладка).
 */
export function watchConsole(page: Page) {
  const errors: string[] = [];
  const warnings: string[] = [];
  page.on('console', (m) => {
    if (process.env.E2E_LOG === '1') console.log(`[browser ${m.type()}] ${m.text()}`);
    if (m.type() === 'error') errors.push(`[console] ${m.text()}`);
    else if (m.type() === 'warning') warnings.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`[http ${r.status()}] ${r.url()}`);
  });
  return {
    errors,
    warnings,
    report(info: TestInfo) {
      for (const w of new Set(warnings)) info.annotations.push({ type: 'console warning', description: w });
    },
  };
}

/** Смена стиля закончилась, рендер прошёл `init` + `sync`, очередь подачи пуста. */
export async function lpReady(page: Page): Promise<LpStatus> {
  await page.waitForFunction(() => {
    const d = (window as unknown as { __luprodo?: { status(): { ready: boolean; error?: string } } }).__luprodo;
    const s = d?.status();
    return !!s && (s.ready || !!s.error);
  });
  await page.evaluate(() => (window as unknown as { __luprodo: { ready(): Promise<void> } }).__luprodo.ready());
  const st = await lpStatus(page);
  expect(st.error, `рендер ${st.requested} не запустился`).toBeUndefined();
  return st;
}

export const lpStatus = (page: Page): Promise<LpStatus> =>
  page.evaluate(() => (window as unknown as { __luprodo: { status(): LpStatus } }).__luprodo.status());

/** JSON состояния игры — сравнение «до/после» смены стиля. */
export const lpStateJson = (page: Page): Promise<string> =>
  page.evaluate(() => JSON.stringify((window as unknown as { __luprodo: { state(): unknown } }).__luprodo.state()));

/** Пара кадров и пауза на сглаживание камеры. */
export async function settle(page: Page, ms = 600) {
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  await page.waitForTimeout(ms);
}
