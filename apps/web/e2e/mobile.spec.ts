import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

test('Тач: выбор цели не выполняет действие, удержание не нажимает кнопку, HUD выдерживает поворот', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto('/?cp=combat');
  await page.waitForSelector('[data-ready="1"]');
  const seq = () =>
    page.evaluate(() => (window as unknown as { __luprodo: { state(): { seq: number } } }).__luprodo.state().seq);
  const before = await seq();
  const portrait = page.locator('.lp-init.is-hostile .lp-init__frame').first();
  await expect(portrait).toHaveAccessibleName(/.+ · Инициатива -?\d+/);
  await portrait.tap();
  const caption = page.locator('.lp-init-caption');
  await expect(caption).toBeInViewport({ ratio: 1 });
  await expect(caption).toHaveText((await portrait.getAttribute('aria-label')) ?? '');
  const slot = page.locator('.lp-hand-ribbon .lp-slot').first();
  await slot.tap();
  await page.locator('.lp-init.is-hostile .lp-init__frame').first().tap();
  await expect(page.locator('.lp-hand-preview')).toBeVisible();
  await page.locator('.lp-hand-confirm button').first().tap();
  await page.locator('.lp-targeting .lp-btn--ghost').tap();
  await expect(slot).toBeVisible();
  expect(await seq()).toBe(before);

  await page.setViewportSize({ width: 768, height: 1024 });
  const touch = await page.context().newCDPSession(page);
  const point = await slot.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  const close = page.locator('.lp-tip__close');
  await expect(close).toBeVisible();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await close.tap();
  await expect(slot).toBeVisible();
  await expect(page.locator('.lp-targeting')).toHaveCount(0);

  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator('.lp-hand-party').tap();
  await page.locator('.lp-hand-options > button').nth(1).tap();
  await page.locator('.lp-window__close').tap();
  const rail = page.locator('.lp-hand-rail');
  const vision = rail.getByRole('button', { name: 'Обзор врагов', exact: true });
  await vision.tap();
  await expect(vision).toHaveAttribute('aria-pressed', 'true');
  await vision.tap();
  await expect(vision).toHaveAttribute('aria-pressed', 'false');
  expect(await seq()).toBe(before);
  await rail.getByRole('button', { name: 'Меню', exact: true }).tap();
  await expect(page.locator('.lp-pause')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(844);
  expect(errors).toEqual([]);
});
