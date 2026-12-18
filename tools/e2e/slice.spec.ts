import { expect, type Page, test } from '@playwright/test';
import {
  CHECKPOINTS,
  type Checkpoint,
  expectCheckpoint,
  expectPreset,
  type HubDebugApi as Lp,
  lpReady,
  lpStateJson,
  PRESETS,
  settle,
  watchConsole,
} from './hub';

const jump = (page: Page, cp: Checkpoint) =>
  page.evaluate((c) => (window as unknown as { __luprodo: Lp }).__luprodo.jump(c), cp);
const playScript = (page: Page, n: number) =>
  page.evaluate((k) => (window as unknown as { __luprodo: Lp }).__luprodo.playScript(k), n);
const seq = (page: Page) => page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.state().seq);
const yaw = (page: Page) => page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.renderer().scene3d.controller.rig.yaw);

for (const preset of PRESETS) {
  test(`${preset}: Академия Лупродо → игра → 7 точек и два шага боя`, async ({ page }) => {
    const con = watchConsole(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Академия Лупродо');
    await page.locator(`[data-preset-pick="${preset}"]`).click();
    await expect(page.locator('.hub-shot')).toHaveAttribute('src', `/hub/${preset}.jpg`);
    await expect.poll(() => page.locator('.hub-shot').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    const battle = preset === 'twilight';
    await page.locator(battle ? '[data-menu-battle]' : '[data-menu-new]').click();
    await lpReady(page);
    await expectPreset(page, preset);
    await expectCheckpoint(page, battle ? 'combat' : 'start');
    await expect(page.locator('.lp-ui--bg3')).toBeVisible();
    for (const cp of CHECKPOINTS) {
      await jump(page, cp);
      await lpReady(page);
      await expectCheckpoint(page, cp);
      await expectPreset(page, preset);
      await settle(page, 150);
    }
    await jump(page, 'combat');
    await lpReady(page);
    const seq0 = await seq(page);
    expect(await playScript(page, 2)).toBe(2);
    expect(await seq(page)).toBeGreaterThan(seq0);
    con.report(test.info());
    expect(con.errors).toEqual([]);
  });

  test(`${preset}: 450p, пикинг, 60 FPS и правый drag камеры в таргетинге`, async ({ page }) => {
    const con = watchConsole(page);
    await page.goto(`/?cp=combat&preset=${preset}&dev=1`);
    await lpReady(page);
    await expectPreset(page, preset);
    await settle(page);
    await expect(page.locator('.gh-world canvas').first()).toHaveJSProperty('height', 450);
    const picked = await page.evaluate(() => {
      const r = (window as unknown as { __luprodo: Lp }).__luprodo.renderer();
      r.camera.zoom(1);
      const hit = r.pick(innerWidth / 2, innerHeight / 2);
      return !!(hit.point || hit.entity || hit.prop);
    });
    expect(picked).toBe(true);
    const fps = page.locator('[data-dev-fps]');
    const calls = page.locator('[data-dev-calls]');
    await expect.poll(async () => Number(await calls.textContent())).toBeGreaterThan(0);
    // Допуск на округление и пропуск одного кадра в окне измерения 0,5 с.
    await expect.poll(async () => Number(await fps.textContent())).toBeGreaterThanOrEqual(58);
    console.log(`[${preset}] fps=${await fps.textContent()} calls=${await calls.textContent()}`);
    await page.keyboard.press('Backquote');
    await jump(page, 'aoe');
    await lpReady(page);
    await expectCheckpoint(page, 'aoe');
    const before = await yaw(page);
    await page.mouse.move(720, 420);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(900, 440, { steps: 6 });
    await page.mouse.up({ button: 'right' });
    await expect.poll(async () => Math.abs((await yaw(page)) - before)).toBeGreaterThan(0.5);
    await expectCheckpoint(page, 'aoe');
    con.report(test.info());
    expect(con.errors).toEqual([]);
  });
}

test('Backquote: смена атмосферы на месте без потери GameState, камеры и таргетинга', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?skin=s4&cp=combat');
  await lpReady(page);
  await expectPreset(page, 'sakura');
  await expect(page.locator('[data-dev-overlay]')).toHaveCount(0);
  await page.keyboard.press('Backquote');
  await expect(page.locator('[data-dev-overlay]')).toBeVisible();
  await expect(page.locator('[data-dev-mode]')).toHaveText('combat');
  await expect(page.locator('[data-dev-turn]')).toContainText('round');
  await expect(page.locator('[data-dev-seq]')).toHaveText(String(await seq(page)));
  await page.locator('[data-cp-btn="aoe"]').click();
  await lpReady(page);
  await expectCheckpoint(page, 'aoe');
  const state = await lpStateJson(page);
  const renderer = await page.evaluateHandle(() => (window as unknown as { __luprodo: Lp }).__luprodo.renderer());
  for (const p of ['twilight', 'sakura'] as const) {
    await page.locator(`[data-preset-btn="${p}"]`).click();
    await expectPreset(page, p);
    await expect(page).toHaveURL(new RegExp(`cp=aoe&preset=${p}`));
    await expectCheckpoint(page, 'aoe');
    expect(await renderer.evaluate((r) => r === (window as unknown as { __luprodo: Lp }).__luprodo.renderer())).toBe(true);
    expect(await lpStateJson(page)).toBe(state);
  }
  await page.keyboard.press('Backquote');
  await expect(page.locator('[data-dev-overlay]')).toHaveCount(0);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Иллюстрированный диалог: три тёмные манхва-панели → бросок', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=dialogue');
  await lpReady(page);
  await expectCheckpoint(page, 'dialogue');
  await expect(page.locator('.lp-story')).toHaveCSS('background-color', 'rgb(17, 15, 23)');
  await expect(page.locator('[data-story-panel] img')).toHaveCount(3);
  await page.locator('.lp-story__optbtn').first().click();
  await expect(page.locator('.lp-rollview')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Тултип хотбара: значения фактов разделены зазором', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=combat');
  await lpReady(page);
  await page.locator('.lp-hotbar .lp-slot').first().hover();
  await expect(page.locator('.lp-tip')).toBeVisible();
  const ddStyle = await page.locator('.lp-tip__fact dd').first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { display: s.display, columnGap: s.columnGap };
  });
  expect(ddStyle.display).toMatch(/flex/);
  expect(Number.parseFloat(ddStyle.columnGap)).toBeGreaterThanOrEqual(4);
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
  await expect(page.locator('[data-menu-new]')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('URL: ui=0, seed, debug API и F9 без HUD, EN, «Назад» в меню, галерея', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?skin=s4&cp=inventory&lang=en&ui=0&seed=42');
  await lpReady(page);
  await expect(page.locator('.lp-ui')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.setPreset('twilight'));
  await expectPreset(page, 'twilight');
  await page.keyboard.press('F9');
  await expectPreset(page, 'sakura');
  await expect(page).toHaveURL(/cp=inventory&preset=sakura&seed=42&lang=en&ui=0/);
  await page.goto('/?lang=en');
  await page.locator('[data-menu-new]').click();
  await lpReady(page);
  await expect(page.locator('.lp-ui--bg3')).toHaveAttribute('lang', 'en');
  await page.goBack();
  await expect(page.locator('[data-menu-new]')).toBeVisible();
  await page.goto('/?gallery=1&layout=diablo&scene=combat');
  await expect(page.locator('.lp-ui--diablo')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});
