/**
 * Срез хаба: хаб → «Играть» → F9 по всем трём стилям-финалистам без потери состояния и без ошибок консоли;
 * в каждом стиле — переход на все 7 контрольных точек через `window.__luprodo.jump` и два записанных шага боя.
 * Плюс dev-оверлей, экран «Авторы», URL-параметры, галерея UI, правый drag камеры, тултип и compare 3×7.
 */
import { expect, type Page, test } from '@playwright/test';
import {
  CHECKPOINTS,
  type Checkpoint,
  expectCheckpoint,
  type HubDebugApi as Lp,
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
const jump = (page: Page, cp: Checkpoint) =>
  page.evaluate((c) => (window as unknown as { __luprodo: Lp }).__luprodo.jump(c), cp);
const setSkin = (page: Page, id: string) =>
  page.evaluate((s) => (window as unknown as { __luprodo: Lp }).__luprodo.setSkin(s), id);
const playScript = (page: Page, n: number) =>
  page.evaluate((k) => (window as unknown as { __luprodo: Lp }).__luprodo.playScript(k), n);
const seq = (page: Page) => page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.state().seq);
const seedType = (page: Page) =>
  page.evaluate(() => typeof (window as unknown as { __luprodo: Lp }).__luprodo.seed);

test('хаб → игра → F9 по всем стилям: состояние то же, все контрольные точки, без ошибок', async ({ page }) => {
  test.setTimeout(360_000);
  const con = watchConsole(page);
  await page.goto('/');
  await expect(page.locator('[data-skin-card]')).toHaveCount(3);
  await expect(page.locator('[data-status="loading"]')).toHaveCount(0);
  await page.locator('[data-cp-select]').selectOption('combat');
  await page.locator('[data-play-skin="s2-stylized-3d"]').click();
  await expect(page).toHaveURL(/\?skin=s2-stylized-3d&cp=combat&lang=ru$/);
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
  await expect(page.locator('.lp-ui--bg3')).toBeVisible();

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
  await expect(page.locator('[data-skin-card]')).toHaveCount(3);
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
  await expect.poll(async () => (await lpStatus(page)).requested).toBe('s2-stylized-3d');
  await lpReady(page);
  await expect(page).toHaveURL(/skin=s2-stylized-3d&cp=inventory&seed=42&lang=en&ui=0/);

  await page.goto('/?lang=en');
  await expect(page.locator('[data-play-skin]').first()).toHaveText('Play');
  await page.locator('[data-play-skin="s3-manhwa"]').click();
  await lpReady(page);
  await expect(page.locator('.lp-ui')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.lp-ui--bg3')).toBeVisible();
  await page.goBack();
  await expect(page.locator('[data-skin-card]')).toHaveCount(3);

  await page.goto('/?gallery=1&layout=diablo&scene=combat');
  await expect(page.locator('.lp-ui--diablo')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('интерактивность: быстрые F9×2, камера/пикинг/FPS по 3 стилям, диалог S3, тултип и compare 3×7', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const con = watchConsole(page);

  // Быстрые F9×2 без ожидания: гонка отмены старого init → ровно один контейнер и одна тема, состояние не меняется.
  await page.goto('/?skin=s2-stylized-3d&cp=combat&lang=ru');
  await lpReady(page);
  const state0 = await lpStateJson(page);
  await page.keyboard.press('F9');
  await page.keyboard.press('F9');
  await expect.poll(async () => (await lpReady(page)).active).toBe('s4-pixel-3d');
  await expect(page.locator('.gh-world > .gh-render')).toHaveCount(1);
  await expect(page.locator('link[data-skin-theme]')).toHaveCount(1);
  expect(await lpStateJson(page)).toBe(state0);

  // Камера, пикинг в центре арены и живые FPS/draw calls для каждого из 3 стилей.
  const perfSummary: string[] = [];
  for (const skin of SKINS) {
    await page.goto(`/?skin=${skin}&cp=combat&lang=ru`);
    await lpReady(page);
    await settle(page, 600);

    const pickOk = await page.evaluate(() => {
      const d = (window as unknown as {
        __luprodo: {
          renderer(): {
            pick(x: number, y: number): { point?: unknown; entity?: string; prop?: string };
            camera: { rotate(deg: number): void; zoom(d: number): void };
          };
        };
      }).__luprodo;
      const r = d.renderer();
      r.camera.zoom(1);
      r.camera.rotate(20);
      const hit = r.pick(800, 450);
      return !!(hit.point || hit.entity || hit.prop);
    });
    expect(pickOk, `${skin}: пикинг в центре экрана не сработал`).toBe(true);

    await page.keyboard.press('Backquote');
    await expect(page.locator('[data-dev-overlay]')).toBeVisible();
    await expect.poll(async () => Number(await page.locator('[data-dev-fps]').textContent())).toBeGreaterThan(0);
    await settle(page, 400);
    const fps = await page.locator('[data-dev-fps]').textContent();
    const calls = await page.locator('[data-dev-calls]').textContent();
    perfSummary.push(`${skin}: fps=${fps} calls=${calls}`);
    await page.keyboard.press('Backquote');
  }
  console.log('[stage0-perf]', perfSummary.join(' | '));

  // Проверка правого drag камеры в режиме таргетинга S3: перетаскивание НЕ отменяет таргетинг!
  await page.goto('/?skin=s3-manhwa&cp=aoe&lang=ru');
  await lpReady(page);
  await expect(page.locator('.lp-ui')).toHaveClass(/is-targeting/);
  await page.mouse.move(720, 420);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(840, 440, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('.lp-ui')).toHaveClass(/is-targeting/);

  // Проверка тултипа слота хотбара: dd-факты разнесены (display: inline-flex с gap), нет склейки.
  await page.goto('/?skin=s3-manhwa&cp=combat&lang=ru');
  await lpReady(page);
  await page.locator('.lp-hotbar .lp-slot').first().hover();
  await expect(page.locator('.lp-tip')).toBeVisible();
  const ddStyle = await page
    .locator('.lp-tip__fact dd')
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return { display: s.display, columnGap: s.columnGap };
    });
  expect(ddStyle.display).toMatch(/flex/);
  expect(Number.parseFloat(ddStyle.columnGap)).toBeGreaterThanOrEqual(4);

  // S3: тёмный иллюстрированный диалог с 3 панелями и переходом по клику на вариант ответа.
  await page.goto('/?skin=s3-manhwa&cp=dialogue&lang=ru');
  await lpReady(page);
  await expect(page.locator('.s3-wt__panel')).toHaveCount(3);
  await page.locator('.s3-wt__optbtn').first().click();
  await expect(page.locator('.lp-rollview')).toBeVisible();

  // Страница сравнения /?compare=1: все 21 настоящих JPEG загружаются без 404.
  await page.goto('/?compare=1&mode=matrix&lang=ru');
  await expect(page.locator('[data-compare-shot]')).toHaveCount(21);
  const broken = await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>('[data-compare-shot] img')];
    for (const img of imgs) img.loading = 'eager';
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((res) => {
              img.addEventListener('load', () => res(), { once: true });
              img.addEventListener('error', () => res(), { once: true });
            }),
      ),
    );
    return { total: imgs.length, bad: imgs.filter((i) => i.naturalWidth === 0).map((i) => i.src) };
  });
  expect(broken.total).toBe(21);
  expect(broken.bad).toEqual([]);

  con.report(test.info());
  expect(con.errors).toEqual([]);
});
