/**
 * Срез хаба: хаб → «Играть» → F9 по всем пяти стилям без потери состояния и без ошибок консоли; в каждом стиле —
 * переход на все 7 контрольных точек через `window.__luprodo.jump` и два записанных шага боя (подача рендера).
 * Плюс dev-оверлей, экран «Авторы», URL-параметры и галерея UI.
 */
import { expect, type Page, test } from '@playwright/test';
import {
  CHECKPOINTS,
  type Checkpoint,
  LAYOUT,
  lpReady,
  lpStateJson,
  lpStatus,
  SKINS,
  type Skin,
  settle,
  watchConsole,
} from './hub';

/** Вызовы `window.__luprodo` (debug API хаба) из теста. */
type Lp = {
  jump(cp: string): Promise<void>;
  setSkin(id: string): void;
  playScript(n?: number): Promise<number>;
  state(): { mode: string; seq: number };
  session: {
    debug: { checkpoint?: string };
    vm: { dialogue(): unknown; pendingRoll(): unknown };
    input: { mode: { kind: string } };
  };
  seed: string;
};
const jump = (page: Page, cp: Checkpoint) =>
  page.evaluate((c) => (window as unknown as { __luprodo: Lp }).__luprodo.jump(c), cp);
const setSkin = (page: Page, id: string) =>
  page.evaluate((s) => (window as unknown as { __luprodo: Lp }).__luprodo.setSkin(s), id);
const playScript = (page: Page, n: number) =>
  page.evaluate((k) => (window as unknown as { __luprodo: Lp }).__luprodo.playScript(k), n);
const seq = (page: Page) => page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.state().seq);
const seedType = (page: Page) =>
  page.evaluate(() => typeof (window as unknown as { __luprodo: Lp }).__luprodo.seed);
const cpInfo = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as { __luprodo: Lp }).__luprodo;
    return {
      cp: d.session.debug.checkpoint,
      mode: d.state().mode,
      dialogue: d.session.vm.dialogue() !== null,
      roll: d.session.vm.pendingRoll() !== null,
      input: d.session.input.mode.kind,
    };
  });

/** Признак контрольной точки: режим ядра и что показывает UI. */
async function expectCheckpoint(page: Page, cp: Checkpoint) {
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
      break;
    case 'roll':
      expect(s.roll).toBe(true);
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

test('хаб → игра → F9 по всем стилям: состояние то же, все контрольные точки, без ошибок', async ({ page }) => {
  test.setTimeout(420_000);
  const con = watchConsole(page);
  await page.goto('/');
  await expect(page.locator('[data-skin-card]')).toHaveCount(5);
  await expect(page.locator('[data-status="loading"]')).toHaveCount(0);
  await page.locator('[data-cp-select]').selectOption('combat');
  await page.locator('[data-play-skin="s1-painted-iso"]').click();
  await expect(page).toHaveURL(/\?skin=s1-painted-iso&cp=combat&lang=ru$/);
  await lpReady(page);
  await settle(page);

  const before = await lpStateJson(page);
  const order: Skin[] = [...SKINS.slice(1), SKINS[0]];
  for (const skin of order) {
    await page.keyboard.press('F9');
    await expect.poll(async () => (await lpStatus(page)).requested).toBe(skin);
    const st = await lpReady(page);
    expect(st.active).toBe(skin);
    await expect(page.locator(`.lp-ui--${LAYOUT[skin]}`)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`skin=${skin}`));
    // Старый рендер освобождён: в мире ровно один контейнер рендера.
    await expect(page.locator('.gh-world > .gh-render')).toHaveCount(1);
    await expect(page.locator('.gh-world canvas').first()).toBeVisible();
    expect(await lpStateJson(page), `F9 → ${skin} не должен менять GameState`).toBe(before);
    await settle(page, 300);
  }

  // В каждом стиле — все контрольные точки и два записанных шага боя (подача: движение, бросок, урон).
  for (const skin of SKINS) {
    await setSkin(page, skin);
    await lpReady(page);
    for (const cp of CHECKPOINTS) {
      await jump(page, cp);
      await lpReady(page);
      await expectCheckpoint(page, cp);
      await settle(page, 150);
    }
    await jump(page, 'combat');
    await lpReady(page);
    const seq0 = await seq(page);
    const played = await playScript(page, 2);
    expect(played).toBe(2);
    expect(await seq(page)).toBeGreaterThan(seq0);
    await settle(page, 300);
  }

  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('dev-оверлей: FPS, draw calls, seq, ход, кнопки точек', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?skin=s2&cp=combat&lang=ru');
  await lpReady(page);
  await expect(page.locator('[data-dev-overlay]')).toHaveCount(0);
  await page.keyboard.press('Backquote');
  const dev = page.locator('[data-dev-overlay]');
  await expect(dev).toBeVisible();
  await expect.poll(async () => Number(await page.locator('[data-dev-fps]').textContent())).toBeGreaterThan(0);
  await expect.poll(async () => Number(await page.locator('[data-dev-calls]').textContent())).toBeGreaterThan(0);
  await expect(page.locator('[data-dev-mode]')).toHaveText('combat');
  await expect(page.locator('[data-dev-turn]')).toContainText('round');
  await expect(page.locator('[data-dev-seq]')).toHaveText(String(await seq(page)));

  await page.locator('[data-cp-btn="aoe"]').click();
  await lpReady(page);
  await expectCheckpoint(page, 'aoe');
  await expect(page).toHaveURL(/cp=aoe/);
  await page.locator('[data-skin-btn="s4-pixel-3d"]').click();
  await expect.poll(async () => (await lpReady(page)).active).toBe('s4-pixel-3d');
  await expect(page.locator('.lp-ui--pixel')).toBeVisible();

  await page.keyboard.press('Backquote');
  await expect(dev).toHaveCount(0);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('«Авторы / Credits»: CC-BY волк, SRD 5.2.1, шрифты — из ATTRIBUTION.md', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/');
  await page.locator('[data-credits-btn]').click();
  await expect(page).toHaveURL(/credits=1/);
  const ccby = page.locator('[data-credits-ccby]');
  await expect(ccby).toContainText('[Animated] Wolf');
  await expect(ccby).toContainText('CoinCoin');
  await expect(ccby).toContainText('CC-BY-4.0');
  const srd = page.locator('[data-credits-srd]');
  await expect(srd).toContainText('System Reference Document 5.2.1');
  await expect(srd).toContainText('Creative Commons Attribution 4.0 International License');
  await expect(page.locator('[data-credits]')).toContainText('Pixelify Sans');
  await expect(page.locator('[data-credits]')).toContainText('Google Gemini');
  await page.locator('[data-lang-btn="en"]').click();
  await expect(page.locator('#cr-title')).toHaveText('Credits');
  await page.goBack();
  await expect(page.locator('[data-skin-card]')).toHaveCount(5);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('URL-параметры: ui=0, lang, seed, F9 без HUD, «Назад» в хаб, галерея', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?skin=s4&cp=inventory&lang=en&ui=0&seed=42');
  await lpReady(page);
  await expect(page.locator('.lp-ui')).toHaveCount(0);
  expect(await seedType(page)).toBe('string');
  await page.keyboard.press('F9');
  await expect.poll(async () => (await lpStatus(page)).requested).toBe('s5-tabletop');
  await lpReady(page);
  await expect(page).toHaveURL(/skin=s5-tabletop&cp=inventory&seed=42&lang=en&ui=0/);

  await page.goto('/?lang=en');
  await expect(page.locator('[data-play-skin]').first()).toHaveText('Play');
  await page.locator('[data-play-skin="s3-manhwa"]').click();
  await lpReady(page);
  await expect(page.locator('.lp-ui')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.lp-ui--webtoon')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-skin-card]')).toHaveCount(5);

  await page.goto('/?gallery=1&layout=pixel&scene=combat');
  await expect(page.locator('.lp-ui--pixel')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});
