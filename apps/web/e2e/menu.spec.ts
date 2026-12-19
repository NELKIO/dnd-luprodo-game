import { expect, test } from '@playwright/test';

test('Академия Лупродо: язык, выбор атмосферы и сцены, авторы, назад', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Академия Лупродо');
  await expect(page.locator('[data-menu-new]')).toHaveText('Новая игра');
  await expect(page.locator('[data-menu-continue]')).toBeDisabled();
  await expect(page.locator('#hub-saves')).toHaveText('Нет сохранений · F5 в игре');
  await expect(page.locator('[data-preset-pick="sakura"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-cp-select] option')).toHaveCount(7);
  await page.locator('[data-preset-pick="twilight"]').click();
  await page.locator('[data-lang-btn="en"]').click();
  await expect(page).toHaveTitle('LUPRODO Academy');
  await expect(page.locator('#hub-saves')).toHaveText('No saved games yet · Press F5 in game');
  await expect(page.locator('[data-menu-battle]')).toHaveText('Battle Mode');
  await page.locator('[data-credits-btn]').click();
  await expect(page.locator('[data-credits-srd]')).toContainText('System Reference Document 5.2.1');
  await expect(page.locator('[data-credits-ccby]')).toContainText('CoinCoin');
  await page.goBack();
  await expect(page.locator('[data-credits-btn]')).toBeFocused();
  await expect(page.locator('[data-preset-pick="twilight"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-cp-select]').selectOption('dialogue');
  await page.locator('[data-menu-new]').click();
  await expect(page).toHaveURL(/cp=dialogue&preset=twilight&lang=en/);
  await page.goBack();
  await page.locator('[data-lang-btn="ru"]').click();
  await page.locator('[data-preset-pick="sakura"]').click();
  await page.locator('[data-menu-battle]').click();
  await expect(page).toHaveURL(/cp=combat&preset=sakura&lang=ru/);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Галерея UI' })).toHaveAttribute('href', /gallery=1/);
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
  const savedSeq = await page.evaluate(
    () => (window as unknown as { __luprodo: { state(): { seq: number } } }).__luprodo.state().seq,
  );
  await page.keyboard.press('F5');
  await expect(page.locator('[data-save-toast]')).toHaveText('Игра сохранена');
  await page.goto('/');
  await expect(page.locator('[data-menu-continue]')).toBeEnabled();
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
