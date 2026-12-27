import type { S4Renderer } from '@luprodo/skin-s4';
import { expect, type Page, test } from '@playwright/test';

async function ready(page: Page) {
  await expect(page.locator('[data-game][data-ready="1"]')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[data-fallback]')).toHaveCount(0);
  await page.evaluate(() => window.__luprodo?.ready());
}

test('Башня: итог реального хода открывает дары, святилище и следующий этаж', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?lang=en');
  await page.locator('[data-menu-tower]').click();
  await page.locator('.tw-key input').fill('spire-e2e');
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page.locator('.tw-settings .tw-primary').click();
  await expect(page.locator('.tw-banner h2')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.locator('.tw-battle .tw-primary').click();
  await ready(page);
  const result = await page.evaluate(() => {
    const api = window.__luprodo;
    if (!api) throw new Error('Missing host');
    const { session } = api;
    session.setAutoAi?.(false);
    // Set up the last turn, then let the live transport and tower listener settle it.
    const state = structuredClone(session.getState());
    if (!state.combat) throw new Error('Missing combat');
    delete state.pendingReaction;
    state.combat.index = state.combat.order.findIndex((entry) => entry.entityId === 'spire_0');
    state.combat.turn.actorId = 'spire_0';
    for (const enemy of Object.values(state.entities)) {
      if (enemy.faction !== 'hostile') continue;
      enemy.hp.current = 0;
      enemy.life.state = 'dead';
    }
    session.debug.load(state);
    const end = session.send({ t: 'endTurn', actor: 'spire_0' });
    return { seed: api.seed, ended: end.ok && session.getState().mode === 'ended' };
  });
  expect(result).toEqual({ seed: 'spire-e2e:spire:1', ended: true });
  await page.getByRole('button', { name: 'Return to the tower' }).click();
  await expect(page.locator('.tw-choices button')).toHaveCount(3);
  await page.locator('.tw-choices button').first().click();
  const shrine = page.locator('.tw-choices button:enabled').first();
  await shrine.evaluate((button) => button.scrollIntoView());
  await shrine.click();
  await expect(page.locator('.tw-banner h2')).toContainText('Floor 2');
  await expect(page.locator('.tw-banner h2')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.reload();
  await page.locator('.tw-battle .tw-primary').click();
  await ready(page);
  expect(await page.evaluate(() => window.__luprodo?.seed)).toBe('spire-e2e:spire:2');
});

test('Конструктор: тест черновика, возврат к правкам и запуск сохранённой арены в симуляторе', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-menu-map-editor]').click();
  await page.locator('.me-name').fill('Черновик 3D');
  await page.getByRole('button', { name: 'Проверить в 3D-бою' }).click();
  await ready(page);
  const id = await page.evaluate(() => window.__luprodo?.state().mapId);
  expect(id).toMatch(/^custom_/);
  await page.getByRole('button', { name: 'Меню Esc' }).click();
  await page.getByRole('button', { name: 'К конструктору арен' }).click();
  await expect(page.locator('.me-name')).toHaveValue('Черновик 3D');
  await page.getByRole('button', { name: /Сохранить/ }).click();
  await page.getByRole('button', { name: /Назад/ }).click();
  await page.locator('[data-menu-simulator]').click();
  await page.locator(`[data-arena-card="${id}"]`).click();
  await page.locator('[data-ai-difficulty]').selectOption('master');
  await page.locator('[data-battle-start]').click();
  await ready(page);
  expect(await page.evaluate(() => window.__luprodo?.state().flags['battle.aiDifficulty'])).toBe('master');
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__luprodo?.state().mapId)).toBe(id);
});

test('Ширма: бой с одним выбранным врагом и возврат без потери волны', async ({ page }) => {
  await page.goto('/?page=dm&lang=en');
  await page.getByRole('button', { name: 'Encounter builder' }).click();
  await page.locator('.dm-enemy').filter({ hasText: /Wolf/ }).first().click();
  await page.getByRole('button', { name: 'Launch in 3D' }).click();
  await ready(page);
  expect(
    await page.evaluate(
      () => Object.values(window.__luprodo?.state().entities ?? {}).filter((c) => c.faction === 'hostile').length,
    ),
  ).toBe(1);
  await page.getByRole('button', { name: 'Menu Esc' }).click();
  await page.getByRole('button', { name: 'Back to DM screen' }).click();
  await expect(page.locator('.dm-wave')).toContainText('Wolf');
});

test('Третий звонок: счёт и кольцо на поверхности 3D-моста', async ({ page }) => {
  await page.goto('/?page=battle');
  await page.locator('[data-arena-card="astralBridge"]').click();
  await page.locator('.bl-bell input').check();
  await page.locator('[data-battle-start]').click();
  await ready(page);
  await expect(page.locator('.lp-bell')).toBeVisible();
  expect(
    await page.evaluate(() => {
      const api = window.__luprodo;
      const renderer = api?.renderer() as S4Renderer;
      return (
        !!api?.session.input.snapshot().overlay.bellZone &&
        renderer.scene3d?.three.scene.getObjectByName('overlay.bellZone')?.visible
      );
    }),
  ).toBe(true);
});
