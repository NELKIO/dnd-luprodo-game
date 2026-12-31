import type { S4Renderer } from '@luprodo/skin-s4';
import { expect, test } from '@playwright/test';

test('inspect and pause own camera keys; combat mute follows the host and persists', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('luprodo.audio.v1', JSON.stringify({ muted: true })));
  await page.goto('/?cp=combat&lang=en&style=realism');
  await expect(page.locator('[data-game][data-ready="1"]')).toBeVisible({ timeout: 30000 });
  const flying = () =>
    page.evaluate(() => (window.__luprodo?.renderer() as S4Renderer | undefined)?.scene3d?.controller?.freeFly);
  await page.locator('.lp-init.is-hostile .lp-init__frame').first().hover();
  await expect(page.locator('.lp-tip').first()).toBeVisible();
  await page.keyboard.press('v');
  await expect(page.locator('.lp-sheet')).toBeVisible();
  expect(await flying()).toBe(false);
  await page.keyboard.press('Shift+v');
  expect(await flying()).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('.lp-sheet')).toHaveCount(0);
  await page.keyboard.press('Shift+v');
  expect(await flying()).toBe(true);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.keyboard.press('Shift+v');
  expect(await flying()).toBe(true);
  const mute = page.getByRole('switch', { name: 'Mute', exact: true });
  await expect(mute).toHaveAttribute('aria-checked', 'true');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-checked', 'false');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('luprodo.audio.v1') ?? '{}').muted)).toBe(false);
});

test('Escape dismisses a pinned entity tip before pausing an AI turn', async ({ page }) => {
  await page.goto('/?cp=combat');
  await expect(page.locator('[data-game][data-ready="1"]')).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => {
    const session = window.__luprodo?.session;
    if (!session) throw new Error('Missing host');
    session.setAutoAi?.(false);
    const state = structuredClone(session.getState());
    const actor = state.combat && state.entities[state.combat.turn.actorId];
    if (!actor) throw new Error('Missing combat actor');
    actor.controller = 'ai';
    session.debug.load(state);
  });
  await page.locator('.lp-init.is-hostile .lp-init__frame').first().hover();
  await expect(page.locator('.lp-tip').first()).toBeVisible();
  await page.keyboard.press('t');
  await expect(page.locator('.lp-tip.is-pinned').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.lp-tip.is-pinned')).toHaveCount(0);
  await expect(page.locator('.lp-pause')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.lp-pause')).toBeVisible();
});

test('dirty sheet edits survive reopening but never change a discarded hero’s saved bytes', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('[data-menu-creator]').click();
  const name = page.locator('[data-creator-name]');
  const save = page.locator('[data-creator-save]');
  await name.fill('Mira');
  await save.click();
  await expect(save).toHaveAttribute('data-dirty', '0');
  const key = `luprodo.sheet.v1.${await page.locator('[data-creator-roster]').inputValue()}`;
  const original = JSON.stringify({ currentHp: 5, spent: { slot1: [0], wand: [0, 1] } });
  await page.evaluate(({ key, original }) => localStorage.setItem(key, original), { key, original });
  await name.fill('Preview');
  await page.locator('.cc-sheet-toggle').click();
  const hp = page.locator('[data-sheet-hp]');
  await expect(hp).toHaveText(/^5 \/ /);
  await page.locator('.tt-health input[type=number]').first().fill('1');
  await page.locator('[data-sheet-change="damage"]').click();
  await expect(hp).toHaveText(/^4 \/ /);
  await page.locator('.cc-sheet-toggle[aria-expanded="true"]').click();
  await page.locator('.cc-sheet-toggle').click();
  await expect(hp).toHaveText(/^4 \/ /);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(original);
  page.once('dialog', (dialog) => dialog.accept());
  await page.locator('[data-creator-back]').click();
  await expect(page.locator('[data-hub]')).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(original);
});

test('crop and delete require explicit acceptance, Escape preserves editor inputs', async ({ page }) => {
  await page.goto('/?page=map-editor&lang=en');
  const size = page.getByRole('button', { name: /^Size ·/ });
  const prompt = page.locator('dialog.confirm-action');
  await size.click();
  const width = page.locator('.me-size input').first();
  const next = String(Number(await width.inputValue()) - 1);
  await width.fill(next);
  await page.locator('.me-size button').click();
  await expect(prompt).toContainText('cropped');
  await page.keyboard.press('Escape');
  await expect(prompt).toHaveCount(0);
  await expect(width).toHaveValue(next);
  await page.locator('.me-size button').click();
  await prompt.getByText('Resize').click();
  await expect(width).toHaveCount(0);
  await page.locator('.me-save').click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  const remove = page.locator('dialog .me-row').getByText('Delete');
  await remove.click();
  await prompt.getByText('Cancel').click();
  await remove.click();
  await prompt.getByText('Delete', { exact: true }).click();
  await expect(remove).toHaveCount(0);
});

test('mobile tower launch stays below the party rather than covering portraits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?page=tower&lang=ru');
  const launch = page.locator('.tw-launch .tw-primary');
  await expect(launch).toBeVisible();
  await page.locator('.tw-party').scrollIntoViewIfNeeded();
  const bottom = await page
    .locator('.tw-party .tw-slot')
    .evaluateAll((cards) => Math.max(...cards.map((card) => card.getBoundingClientRect().bottom)));
  expect(bottom).toBeGreaterThan(0);
  expect(await launch.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(bottom);
  await launch.scrollIntoViewIfNeeded();
  await expect(launch).toBeInViewport({ ratio: 1 });
});

test('cross-chapter F8 can be cancelled, then explicitly accepted', async ({ page }) => {
  await page.goto('/?cp=combat&lang=en');
  await expect(page.locator('.lp-log__list')).toBeVisible();
  await page.keyboard.press('F5');
  await expect(page.locator('[data-save-toast]')).toBeVisible();
  await page.goto('/?scenario=stage0-caravan&lang=en');
  await expect(page.locator('.lp-ui')).toBeAttached();
  const prompt = page.locator('dialog.confirm-action');
  await page.keyboard.press('F8');
  await expect(prompt).toContainText('Different chapter');
  await page.keyboard.press('Escape');
  await expect(prompt).toHaveCount(0);
  await expect(page.locator('.lp-pause')).toHaveCount(0);
  await page.keyboard.press('F8');
  await prompt.getByText('Load', { exact: true }).click();
  await expect(page.locator('.lp-log__list')).toBeVisible();
});

test('fractional HUD scale never paints a partial row beneath the log header', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?cp=combat');
  const log = page.locator('.lp-log__list');
  await expect(log).toBeVisible();
  await log.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(() =>
      log.evaluate((el) => {
        const list = el.getBoundingClientRect();
        const head = el.previousElementSibling?.getBoundingClientRect();
        const first = Array.from(el.children).find(
          (row) => row.getBoundingClientRect().bottom > list.top && getComputedStyle(row).opacity !== '0',
        );
        return !!head && !!first && head.bottom <= list.top && first.getBoundingClientRect().top >= list.top - 0.5;
      }),
    )
    .toBe(true);
});

for (const episode of ['archive', 'orrery', 'forge'])
  test(`Echo ${episode}: Tab skips the inert combat dock, Space advances the intro`, async ({ page }) => {
    await page.goto(`/?scenario=stage0-echo-${episode}`);
    await expect(page.locator('[data-dialogue-bubble]')).toBeVisible();
    await expect(page.locator('.lp-hud__controls[inert] .lp-area--dock')).toBeAttached();
    await page.keyboard.down('w');
    await page.keyboard.press('Escape');
    await expect(page.locator('.lp-pause')).toBeVisible();
    await page.keyboard.up('w');
    await page.keyboard.press('Escape');
    await expect(page.locator('.lp-pause')).toHaveCount(0);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[inert]'))).toBe(false);
    }
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const seq = await page.evaluate(() => window.__luprodo?.state().seq);
    await page.keyboard.press('Space');
    await expect.poll(() => page.evaluate(() => window.__luprodo?.state().seq)).not.toBe(seq);
  });
