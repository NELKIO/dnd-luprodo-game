/**
 * Галерея UI-кита: скриншот каждой раскладки (и ключевых сцен) без ошибок в консоли; вложенные тултипы
 * (T закрепляет, Esc закрывает цепочку), перетаскивание предметов, клавиатура и фокус окон, точечные перерисовки.
 *
 * Снимки в `docs/stage0/screens/ui-gallery/` переписываются только с `UPDATE_SCREENS=1`; по умолчанию — во
 * временную `apps/web/test-results/ui-gallery/` (в git не попадает).
 */
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const DOCS = join(import.meta.dirname, '../../../docs/stage0/screens/ui-gallery');
const OUT = process.env.UPDATE_SCREENS === '1' ? DOCS : join(import.meta.dirname, '../test-results/ui-gallery');
const LAYOUTS = ['bg3', 'diablo', 'webtoon', 'pixel', 'tabletop'] as const;
const SCENES = ['target', 'reaction', 'inventory', 'dialogue', 'roll', 'sheet', 'end'] as const;
const BG3_EXTRA = ['levelup', 'settings', 'menu'] as const;

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  return errors;
}

async function open(page: Page, layout: string, scene: string, extra = '') {
  await page.goto(`/?gallery=1&layout=${layout}&scene=${scene}&lang=ru${extra}`);
  await page.locator('.lp-ui').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
}

const activeInfo = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return {
      tag: a?.tagName ?? null,
      inDialog: !!a?.closest('[role="dialog"]'),
      text: a?.textContent?.trim().slice(0, 40) ?? '',
    };
  });

for (const layout of LAYOUTS) {
  test(`раскладка ${layout}: бой с числами урона и сцены`, async ({ page }) => {
    const errors = watchConsole(page);
    await open(page, layout, 'combat');
    await expect(page.locator(`.lp-ui--${layout} .lp-hotbar`)).toBeVisible();
    // Две записанные команды: Пим отходит и бьёт «Огненным снарядом» — всплывает число урона.
    await page.locator('[data-play]').click();
    await page.waitForTimeout(900);
    await page.locator('[data-play]').click();
    await expect(page.locator('.lp-float').first()).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(OUT, `${layout}.png`) });

    for (const scene of [...SCENES, ...(layout === 'bg3' ? BG3_EXTRA : [])]) {
      await open(page, layout, scene);
      await page.screenshot({ path: join(OUT, `${layout}-${scene}.jpg`), type: 'jpeg', quality: 82 });
    }
    expect(errors).toEqual([]);
  });
}

test('вложенные тултипы: ключевое слово в тултипе, T закрепляет, Esc закрывает цепочку', async ({ page }) => {
  const errors = watchConsole(page);
  await open(page, 'bg3', 'combat');
  // Первая кнопка хотбара, в тултипе которой есть ключевое слово (тип урона, правило).
  const slot = page.locator('.lp-hotbar .lp-slot:not(.lp-slot--empty)');
  await expect(slot.first()).toBeVisible();
  const tip = page.locator('.lp-tip');
  let found = false;
  for (let i = 0; i < (await slot.count()) && !found; i++) {
    await page.mouse.move(800, 300);
    await expect(tip).toHaveCount(0);
    await slot.nth(i).hover();
    await expect(tip.first()).toBeVisible();
    found = (await tip.first().locator('.lp-kw').count()) > 0;
  }
  expect(found, 'у одной из кнопок хотбара в тултипе есть ключевое слово').toBe(true);
  const kw = tip.first().locator('.lp-kw').first();
  await expect(kw).toBeVisible();
  await kw.hover();
  await expect(tip).toHaveCount(2);
  await expect(tip.nth(1)).toHaveClass(/is-nested/);

  await page.keyboard.press('t');
  await expect(page.locator('.lp-tip.is-pinned')).toHaveCount(2);
  await page.mouse.move(800, 450);
  await page.waitForTimeout(500);
  await expect(page.locator('.lp-tip.is-pinned')).toHaveCount(2);
  await page.screenshot({ path: join(OUT, 'bg3-tooltips.jpg'), type: 'jpeg', quality: 82 });
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('инвентарь: перетаскивание зелья из сундука в сумку', async ({ page }) => {
  const errors = watchConsole(page);
  await open(page, 'bg3', 'inventory');
  const before = await page.locator('.lp-bag .lp-item:not(.lp-item--empty)').count();
  const potion = page.locator('.lp-container__grid .lp-item').last();
  const bag = page.locator('.lp-bag');
  const a = await potion.boundingBox();
  const b = await bag.boundingBox();
  if (!a || !b) throw new Error('no boxes');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 30, { steps: 4 });
  await page.mouse.move(b.x + b.width - 40, b.y + b.height - 40, { steps: 8 });
  await expect(page.locator('.lp-dragghost')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.lp-bag .lp-item:not(.lp-item--empty)')).toHaveCount(before + 1);
  expect(errors).toEqual([]);
});

test('клавиатура: Space и Tab на кнопках работают как обычно, а не как игровые клавиши', async ({ page }) => {
  const errors = watchConsole(page);
  await open(page, 'bg3', 'combat');
  const tabs = page.locator('.lp-hotbar [role="tab"]');
  await tabs.nth(0).focus();
  await page.keyboard.press('Tab');
  await expect(tabs.nth(1)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Shift+Tab');
  await expect(tabs.nth(0)).toBeFocused();
  expect(errors).toEqual([]);
});

test('окна: фокус в окне, Tab не выходит за окно, Esc возвращает фокус открывшему', async ({ page }) => {
  const errors = watchConsole(page);
  await open(page, 'bg3', 'combat');
  const opener = page.locator('.lp-topbtn').first();
  await opener.click();
  const dialog = page.locator('.lp-window[role="dialog"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect((await activeInfo(page)).inDialog).toBe(true);
  for (let i = 0; i < 40; i++) await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab');
  expect((await activeInfo(page)).inDialog).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  // С клавиатуры (фокус на body): C открывает лист, фокус уходит в окно.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('c');
  await expect(dialog).toBeVisible();
  expect((await activeInfo(page)).inDialog).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('производительность: наведение на мир и на кнопки хотбара не перерисовывает несвязанные слоты', async ({
  page,
}) => {
  const errors = watchConsole(page);
  await open(page, 'bg3', 'combat', '&probe=1');
  const units = page.locator('[data-lp-world] [data-entity]');
  await expect(units.first()).toBeVisible();
  type Probe = { __lpSlotRenders?: Record<string, number> };
  const reset = () =>
    page.evaluate(() => {
      (window as unknown as Probe).__lpSlotRenders = {};
    });
  const counts = () => page.evaluate(() => ({ ...(window as unknown as Probe).__lpSlotRenders }));

  // 1) Курсор ходит по миру: по юнитам и по земле.
  await reset();
  const n = await units.count();
  for (let i = 0; i < n; i++) {
    const box = await units.nth(i).boundingBox();
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
  }
  await page.mouse.move(700, 420, { steps: 10 });
  await page.waitForTimeout(300);
  const world = await counts();
  expect(world.HoverPreview ?? 0, 'превью наведения обновляется').toBeGreaterThan(0);
  for (const s of [
    'TopBar',
    'PartyPanel',
    'InitiativeBar',
    'CombatLog',
    'Hotbar',
    'Toasts',
    'DialogueView',
    'RollView',
  ])
    expect(world[s] ?? 0, `${s} не перерисовывается от наведения на мир`).toBe(0);

  // 2) Наведение на кнопки хотбара: подсветка трат в ресурсах и тултип, остальное — без перерисовки.
  await page.mouse.move(5, 5);
  await page.waitForTimeout(200);
  await reset();
  const slots = page.locator('.lp-hotbar .lp-slot:not(.lp-slot--empty)');
  for (let i = 0; i < Math.min(4, await slots.count()); i++) await slots.nth(i).hover();
  await page.waitForTimeout(300);
  const bar = await counts();
  expect(bar.ResourceBar ?? 0, 'траты подсвечиваются в полосе ресурсов').toBeGreaterThan(0);
  for (const s of ['TopBar', 'PartyPanel', 'InitiativeBar', 'CombatLog', 'HoverPreview', 'Toasts'])
    expect(bar[s] ?? 0, `${s} не перерисовывается от наведения на хотбар`).toBe(0);
  expect(errors).toEqual([]);
});
