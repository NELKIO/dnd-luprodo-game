/**
 * Общее для e2e меню: пресеты, контрольные точки, сбор ошибок консоли, ожидание готовности рендера через
 * `window.__luprodo` (debug API хаба, `apps/web/src/GameHost.tsx`).
 */
import { expect, type Page, type TestInfo } from '@playwright/test';

export const PRESETS = ['sakura', 'twilight'] as const;
export type Preset = (typeof PRESETS)[number];
export const SKIN = 's4-pixel-3d';
type Skin = typeof SKIN;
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
  expect(st.fallback, `Вместо ${st.requested} загружена заглушка`).toBeNull();
  expect(st.active).toBe(SKIN);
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

export type HubDebugApi = {
  jump(cp: string): Promise<void>;
  preset: Preset;
  setPreset(preset: Preset): void;
  renderer(): {
    preset: Preset;
    scene3d: { controller: { rig: { yaw: number } } };
    pick(x: number, y: number): { point?: unknown; entity?: string; prop?: string };
    camera: { rotate(deg: number): void; zoom(d: number): void };
  };
  playScript(n?: number): Promise<number>;
  state(): {
    mode: string;
    seq: number;
    mapId?: string;
    party: { leader: string; members: string[] };
    paths?: Record<string, { x: number; y: number; z: number }[]>;
    combat?: { round: number; index: number; turn: { actorId: string } };
    pendingReaction?: { id: string; who: string };
    entities: Record<string, { faction: string; controller: string; life: { state: string } }>;
  };
  session: {
    debug: { checkpoint?: string; mock: boolean };
    vm: { dialogue(): unknown; pendingRoll(): unknown };
    input: { mode: { kind: string } };
    live: { isMoving(id?: string): boolean };
    subscribe(fn: () => void): () => void;
    send(cmd: { t: string; [k: string]: unknown }): { ok: boolean };
  };
  seed: string;
};
export async function expectPreset(page: Page, preset: Preset) {
  await expect.poll(() => page.evaluate(() => {
    const d = (window as unknown as { __luprodo: HubDebugApi }).__luprodo;
    return [d.preset, d.renderer().preset];
  })).toEqual([preset, preset]);
}

const cpInfo = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as { __luprodo: HubDebugApi }).__luprodo;
    return {
      cp: d.session.debug.checkpoint,
      mode: d.state().mode,
      dialogue: d.session.vm.dialogue() !== null,
      roll: d.session.vm.pendingRoll() !== null,
      input: d.session.input.mode.kind,
    };
  });

/** Признак контрольной точки: режим ядра и что показывает UI. */
export async function expectCheckpoint(page: Page, cp: Checkpoint) {
  const s = await cpInfo(page);
  expect(s.cp).toBe(cp);
  const ui = page.locator('.lp-ui');
  switch (cp) {
    case 'start':
      expect(s.mode).toBe('exploration');
      await expect(ui).toHaveClass(/mode-exploration/);
      break;
    case 'dialogue':
      expect(s.mode).toBe('dialogue');
      expect(s.dialogue).toBe(true);
      await expect(page.locator('[data-dialogue-bubble]')).toBeVisible();
      break;
    case 'roll':
      expect(s.roll).toBe(true);
      await expect(page.locator('.lp-rollview')).toBeVisible();
      break;
    case 'combat':
      expect(s.mode).toBe('combat');
      await expect(page.locator('.lp-hotbar')).toBeVisible();
      break;
    case 'aoe':
      expect(s.input).toBe('targeting');
      await expect(ui).toHaveClass(/is-targeting/);
      break;
    case 'inventory':
      await expect(page.locator('.lp-inv')).toBeVisible();
      break;
    case 'end':
      expect(s.mode).toBe('ended');
      await expect(page.locator('.lp-end')).toBeVisible();
      break;
  }
}
