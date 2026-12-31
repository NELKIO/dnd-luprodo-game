import type { S4Renderer } from '@luprodo/skin-s4';
import { expect, test } from '@playwright/test';
import type { HubDebug } from '../src/GameHost';

test('Игровое меню: один экран, прямые входы, панели и громкость', async ({ page }) => {
  await page.goto('/');
  const sound = page.locator('[data-hub-audio]');
  const campaign = page.locator('[data-menu-campaign]');
  const tools = page.locator('[data-menu-tools]');
  const fits = async () => {
    expect(
      await page.evaluate(() => {
        const root = document.documentElement;
        return (
          root.scrollHeight <= innerHeight &&
          root.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.hub-main, .hub-menu, .hub-panel')].every(
            (el) => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth,
          )
        );
      }),
    ).toBe(true);
  };
  await expect(campaign).toBeVisible();
  await expect(page.locator('[data-hub] .lp-style-picker')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [1280, 800],
    [1440, 900],
    [1920, 1080],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await fits();
    for (const key of ['simulator', 'tower', 'creator', 'map-editor', 'exams', 'echo', 'dm', 'saves']) {
      await expect(page.locator(`[data-menu-${key}]`)).toBeInViewport({ ratio: 1 });
    }
    await expect(page.locator('[data-menu-dm] .lp-glyph')).toBeVisible();
    await expect(page.locator('.hub-shot')).toHaveCSS('object-fit', 'cover');
    expect(await page.locator('.hub-shot').boundingBox()).toEqual({ x: 0, y: 0, width, height });
    await campaign.click();
    await expect(page.locator('[data-menu-trial]')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('[data-menu-episode]')).toHaveCount(2);
    await expect(page.locator('[data-menu-episode]').last()).toBeInViewport({ ratio: 1 });
    await fits();
    await expect(page.locator('#hub-audio')).toBeHidden();
    await sound.click();
    await expect(page.locator('[data-hub-volume]')).toHaveCount(3);
    await expect(page.locator('[data-hub-volume="sfx"]')).toBeInViewport({ ratio: 1 });
    const audio = await page.locator('#hub-audio').boundingBox();
    const header = await page.locator('.hub-panel-head').boundingBox();
    if (!audio || !header) throw new Error('Missing audio popover or campaign header');
    expect(audio.x + audio.width <= header.x || audio.y >= header.y + header.height).toBe(true);
    const mute = page.locator('[data-hub-mute]');
    const muted = await mute.isChecked();
    await mute.click();
    await expect(mute).toBeChecked({ checked: !muted });
    await page.keyboard.press('Escape');
    await expect(sound).toBeFocused();
    await expect(page.locator('#hub-audio')).toBeHidden();
    await expect(campaign).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(campaign).toBeFocused();
    await tools.click();
    await expect(page.locator('[data-menu-map-editor]')).toContainText('Конструктор арен');
    await expect(page.locator('[data-menu-exams]')).toContainText('0/3');
    await fits();
    await page.locator('[data-hub-close]').click();
    await expect(tools).toBeFocused();
  }
});

test('Клавиатура и витрина: переключение панелей, память Яса и репетиции', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({ revision: 1, source: 'stage0-caravan', event: 'yasReceipt', detail: 'flourRuse', savedAt: 123 }),
    );
  }, 'luprodo.chronicle.v1.yasReceipt');
  await page.goto('/');
  await page.locator('[data-menu-simulator]').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-menu-campaign]')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.locator('[data-remember-caravan]').check();
  await page.locator('[data-menu-tools]').click();
  await expect(page.locator('[data-hub-panel="tools"]')).toBeVisible();
  await page.locator('[data-hub-audio]').click();
  await page.locator('[data-lang-btn="en"]').click();
  await expect(page.locator('#hub-audio')).toBeHidden();
  await expect(page.locator('[data-menu-exams]')).toContainText('Academy Exams');
  await page.locator('[data-menu-campaign]').click();
  await expect(page.locator('[data-remember-caravan]')).toBeChecked();
  await page.locator('[data-menu-trial]').click();
  await expect(page).toHaveURL(/scenario=stage0-trial-flourRuse&lang=en/);
  for (const id of ['stage0-echo-orrery', 'stage0-echo-forge']) {
    await page.goBack();
    await page.locator('[data-menu-campaign]').click();
    await page.locator(`[data-menu-episode="${id}"]`).click();
    await expect(page).toHaveURL(new RegExp(`scenario=${id}&lang=en`));
  }
});

test('Главное меню: светлая системная тема открывает атмосферу сакуры', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('[data-hub]')).toHaveClass(/hub--sakura/);
  await expect(page.locator('.hub-shot')).toHaveAttribute('src', /hub\/sakura\.jpg$/);
  await expect(page.locator('[data-preset-pick="sakura"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'false');
});

test('Академия Лупродо: язык, выбор атмосферы и сцены, авторы, назад', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page).toHaveTitle('Академия Лупродо');
  await expect(page.locator('[data-menu-simulator]')).toHaveText('Симулятор битв');
  await expect(page.locator('[data-menu-creator]')).toHaveText('Герои и лист');
  await expect(page.locator('[data-menu-creator]')).toHaveAttribute('title', 'Редактор персонажей');
  await expect(page.locator('[data-menu-dm]')).toHaveText('Ширма мастера');
  await expect(page.locator('[data-menu-tournament]')).toHaveText('Пробная глава 1: Финал турнира');
  await expect(page.locator('[data-menu-caravan]')).toHaveText('Пробная глава 2: Засада на караван');
  await expect(page.locator('[data-menu-trial]')).toHaveText('Пробная глава 3: Двор испытаний');
  await expect(page.locator('[data-menu-new]')).toHaveText('Пробная глава 3: Двор испытаний');
  await expect(page.locator('[data-menu-battle]')).toHaveCount(0);
  await expect(page.locator('[data-menu-continue]')).toHaveCount(0);
  await expect(page.locator('#hub-saves')).toHaveCount(0);
  await expect(page.locator('[data-hub]')).toHaveClass(/hub--twilight/);
  await expect(page.locator('.hub-shot')).toHaveAttribute('src', /hub\/twilight\.jpg$/);
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-preset-pick="sakura"]')).toHaveAttribute('aria-pressed', 'false');
  // Live switch follows system color scheme before any manual preset choice.
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('[data-hub]')).toHaveClass(/hub--sakura/);
  await expect(page.locator('.hub-shot')).toHaveAttribute('src', /hub\/sakura\.jpg$/);
  await expect(page.locator('[data-preset-pick="sakura"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'false');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('[data-hub]')).toHaveClass(/hub--twilight/);
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-hub] .hub-dev')).toHaveCount(0);
  await page.locator('[data-preset-pick="sakura"]').click();
  await expect(page.locator('[data-hub]')).toHaveClass(/hub--sakura/);
  await expect(page.locator('.hub-shot')).toHaveAttribute('src', /hub\/sakura\.jpg$/);
  await expect(page.locator('[data-preset-pick="sakura"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-preset-pick="twilight"]').click();
  await expect(page.locator('[data-hub]')).toHaveClass(/hub--twilight/);
  await expect(page.locator('.hub-shot')).toHaveAttribute('src', /hub\/twilight\.jpg$/);
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'true');
  // Once the user picks a preset manually, system theme changes do not override it.
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('[data-hub]')).toHaveClass(/hub--twilight/);
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-lang-btn="en"]').click();
  await expect(page).toHaveTitle('LUPRODO Academy');
  await expect(page.locator('[data-menu-simulator]')).toHaveText('Battle Simulator');
  await expect(page.locator('[data-menu-creator]')).toHaveText('Heroes & Sheets');
  await expect(page.locator('[data-menu-creator]')).toHaveAttribute('title', 'Character Creator');
  await test.step('Ширма и проектор открываются отдельно и синхронизируют занавес', async () => {
    const deskOpened = page.context().waitForEvent('page');
    await page.getByRole('link', { name: 'DM Screen' }).click();
    const desk = await deskOpened;
    await expect(desk.locator('.dm-desk h1')).toHaveText('DM Screen');
    const projectorOpened = page.context().waitForEvent('page');
    await desk.getByRole('button', { name: 'Open player display (Projector)' }).click();
    const projector = await projectorOpened;
    await expect(projector.locator('.dm-veil')).toBeVisible();
    await desk.locator('.dm-curtain').click();
    await expect(projector.locator('.dm-tv h1')).toContainText('Round 1');
    await expect(projector.locator('.dm-desk, [data-hub]')).toHaveCount(0);
    await desk.locator('.dm-curtain').click();
    await expect(projector.locator('.dm-veil')).toBeVisible();
    await projector.close();
    await desk.close();
  });
  await expect(page.locator('[data-menu-tournament]')).toHaveText('Story trial 1: Tournament Final');
  await expect(page.locator('[data-menu-caravan]')).toHaveText('Story trial 2: Caravan Ambush');
  await expect(page.locator('[data-menu-trial]')).toHaveText('Story trial 3: Trial Courtyard');
  await expect(page.locator('[data-menu-new]')).toHaveText('Story trial 3: Trial Courtyard');
  await expect(page.locator('[data-menu-battle]')).toHaveCount(0);
  await expect(page.locator('[data-menu-continue]')).toHaveCount(0);
  await page.locator('[data-credits-btn]').click();
  await expect(page.locator('[data-credits-srd]')).toContainText('System Reference Document 5.2.1');
  await expect(page.locator('[data-credits-ccby]')).toContainText('CoinCoin');
  await page.goBack();
  await expect(page.locator('[data-credits-btn]')).toBeFocused();
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-lang-btn="ru"]').click();
  await page.locator('[data-preset-pick="sakura"]').click();
  await page.locator('[data-menu-campaign]').click();
  await page.locator('[data-menu-tournament]').click();
  await expect(page).toHaveURL(/cp=start&preset=twilight&scenario=stage0-tournament&lang=ru/);
  await page.goBack();
  await page.locator('[data-menu-campaign]').click();
  await page.locator('[data-menu-caravan]').click();
  await expect(page).toHaveURL(/cp=start&preset=twilight&scenario=stage0-caravan&lang=ru/);
  await page.goBack();
  await page.locator('[data-menu-campaign]').click();
  await page.locator('[data-menu-new]').click();
  await expect(page).toHaveURL(/cp=start&preset=sakura&scenario=stage0-trial&lang=ru/);
  await page.goBack();
  await page.locator('[data-menu-simulator]').click();
  await expect(page).toHaveURL(/page=battle&lang=ru/);
  await expect(page.locator('[data-battle-lobby]')).toBeVisible();
  await page.goBack();
  await page.locator('[data-menu-creator]').click();
  await expect(page).toHaveURL(/page=creator&lang=ru/);
  await expect(page.locator('[data-creator]')).toBeVisible();
  await page.goBack();
  await page.goto('/?gallery=1');
  await expect(page.locator('[data-hub]')).toBeVisible();
  await expect(page.locator('[data-hub] .hub-dev')).toHaveCount(0);
});

test('Сохранения: F5 сохраняет, «Продолжить» в меню включается и загружает состояние, F8 загружает', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto('/?cp=combat&preset=twilight');
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __luprodo?: { ready(): Promise<void> } }).__luprodo),
  );
  await page.evaluate(() => (window as unknown as { __luprodo: { ready(): Promise<void> } }).__luprodo.ready());
  await test.step('Настройка движения сразу доходит до камеры активной сцены', async () => {
    const cameraReduced = () =>
      page.evaluate(() => {
        const api: HubDebug | undefined = window.__luprodo;
        return (api?.renderer() as S4Renderer | undefined)?.scene3d?.presentApi?.reducedMotion?.();
      });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(cameraReduced).toBe(false);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    await expect(page.locator('[data-style-choice]')).toHaveText(['Живое 3D', 'Диорама', 'Пиксель 3D']);
    const toggle = page.getByRole('switch', { name: 'Меньше анимации' });
    await toggle.click();
    await expect.poll(cameraReduced).toBe(true);
    await toggle.click();
    await expect.poll(cameraReduced).toBe(false);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  });
  const savedSeq = await page.evaluate(
    () => (window as unknown as { __luprodo: { state(): { seq: number } } }).__luprodo.state().seq,
  );
  await page.keyboard.press('F5');
  await expect(page.locator('[data-save-toast]')).toHaveText('Игра сохранена');
  await page.goto('/');
  await expect(page.locator('[data-menu-continue]')).toBeVisible();
  await expect(page.locator('[data-menu-continue]')).toBeEnabled();
  await page.locator('[data-menu-slots]').click();
  await expect(page.locator('[data-save-slots-mode="load"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-menu-slots]')).toBeFocused();
  await expect(page.locator('#hub-saves')).toHaveText(/Бой · раунд \d+ · \d{2}:\d{2}/);
  await page.locator('[data-lang-btn="en"]').click();
  await expect(page.locator('#hub-saves')).toHaveText(/Combat · round \d+ · \d{2}:\d{2}/);
  await page.locator('[data-lang-btn="ru"]').click();
  await page.locator('[data-menu-continue]').click();
  await page.waitForFunction(() =>
    Boolean((window as unknown as { __luprodo?: { ready(): Promise<void> } }).__luprodo),
  );
  await page.evaluate(() => (window as unknown as { __luprodo: { ready(): Promise<void> } }).__luprodo.ready());
  const loaded = await page.evaluate(() => {
    const lp = (window as unknown as { __luprodo: { preset: string; state(): { seq: number; mode: string } } })
      .__luprodo;
    return { preset: lp.preset, seq: lp.state().seq, mode: lp.state().mode };
  });
  expect(loaded).toEqual({ preset: 'twilight', seq: savedSeq, mode: 'combat' });
  await page.evaluate(() =>
    (window as unknown as { __luprodo: { setPreset(p: string): void } }).__luprodo.setPreset('sakura'),
  );
  await page.keyboard.press('F8');
  await expect(page.locator('[data-save-toast]')).toHaveText('Сохранение загружено');
  const afterF8 = await page.evaluate(() => {
    const lp = (window as unknown as { __luprodo: { preset: string; state(): { seq: number } } }).__luprodo;
    return { preset: lp.preset, seq: lp.state().seq };
  });
  expect(afterF8).toEqual({ preset: 'twilight', seq: savedSeq });
  expect(errors).toEqual([]);
});
