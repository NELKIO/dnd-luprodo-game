/**
 * Галерея UI-кита: скриншот каждой раскладки (и ключевых сцен) в docs/stage0/screens/ui-gallery/, без ошибок в
 * консоли; проверки вложенных тултипов (T закрепляет, Esc закрывает цепочку) и перетаскивания предметов.
 */
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const OUT = join(import.meta.dirname, '../../../docs/stage0/screens/ui-gallery');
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

async function open(page: Page, layout: string, scene: string, lang = 'ru') {
  await page.goto(`/?gallery=1&layout=${layout}&scene=${scene}&lang=${lang}`);
  await page.locator('.lp-ui').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
}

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
  await page.locator('.lp-member__marks, .lp-slot:not(.lp-slot--empty)').first().waitFor();
  await page.locator('.lp-slot:not(.lp-slot--empty)').nth(5).hover();
  const tip = page.locator('.lp-tip');
  await expect(tip.first()).toBeVisible();
  const kw = tip.first().locator('.lp-kw').first();
  if (await kw.count()) {
    await kw.hover();
    await expect(tip).toHaveCount(2);
  }
  await page.keyboard.press('t');
  await expect(page.locator('.lp-tip.is-pinned').first()).toBeVisible();
  await page.mouse.move(800, 450);
  await page.waitForTimeout(500);
  await expect(page.locator('.lp-tip.is-pinned').first()).toBeVisible();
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
