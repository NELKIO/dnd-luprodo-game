import type { BattleConfig, LiveGameSession } from '@luprodo/game';
import { expect, type Page, test } from '@playwright/test';

async function creator(page: Page) {
  await page.goto('/?lang=en');
  await page.locator('[data-menu-creator]').click();
}
async function expectLevelGrid(page: Page, selector: string) {
  const levels = page.locator(selector);
  await expect(levels).toHaveCount(20);
  const cells = await levels.evaluateAll((buttons) =>
    buttons.map((button) => {
      const { left, right, top } = button.getBoundingClientRect();
      return {
        left,
        top,
        label: button.textContent,
        fits: left >= 0 && right <= innerWidth && button.scrollWidth <= button.clientWidth + 1,
      };
    }),
  );
  expect(cells.map((cell) => cell.label)).toEqual(Array.from({ length: 20 }, (_, i) => String(i + 1)));
  expect(cells.every((cell) => cell.fits)).toBe(true);
  expect(new Set(cells.slice(0, 10).map((cell) => cell.top)).size).toBe(1);
  expect(new Set(cells.slice(10).map((cell) => cell.top)).size).toBe(1);
  expect(cells[10]?.top).toBeGreaterThan(cells[0]?.top ?? 0);
  expect(cells.slice(10).map((cell) => cell.left)).toEqual(cells.slice(0, 10).map((cell) => cell.left));
}

const viewports = [
  [1280, 800],
  [1440, 900],
  [390, 844],
] as const;
for (const [width, height] of viewports) {
  test(`Tower levels: two rows of ten at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?lang=en');
    await page.locator('[data-menu-tower]').click();
    const start = page.locator('.tw-settings .tw-primary');
    await expect(start).toBeInViewport({ ratio: 1 });
    await expectLevelGrid(page, '[data-tower-level]');
    await expect(page.locator('[data-tower-level="1"]')).toBeDisabled();
    await expect(page.locator('[data-tower-level="2"]')).toBeDisabled();
    const auto = page.locator('.tw-levels button').first();
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    const max = page.locator('[data-tower-level="20"]');
    await max.click();
    await expect(max).toHaveAttribute('aria-pressed', 'true');
    await expect(start).toBeEnabled();
    await expect(start).toBeInViewport({ ratio: 1 });
    await auto.click();
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
  });
  test(`Lobby levels: two rows of ten at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?lang=ru');
    await page.locator('[data-menu-simulator]').click();
    await page.locator('[data-battle-mode="pve"]').click();
    await page.locator('[data-team="alpha"] .bl-recruit').click();
    await page.locator('[data-alpha-tab="heroes"]').click();
    await expectLevelGrid(page, '[data-hero-level]:not([data-hero-level="default"])');
    const base = page.locator('[data-hero-level="default"]');
    expect(await base.evaluate((button) => button.clientWidth >= (button.parentElement?.clientWidth ?? 0) - 2)).toBe(
      true,
    );
    await page.locator('[data-alpha-tab="archetypes"]').click();
    await expectLevelGrid(page, '[data-archetype-level]');
  });
}

for (const [width, height] of viewports)
  test.describe(`${width}×${height}`, () => {
    const mobile = width === 390;
    test.use({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
    });
    test('Wizard: Epic Boon, signatures, bilingual search and sheet', async ({ page }) => {
      await creator(page);
      const pick = async (selector: string) => {
        const el = page.locator(selector).first();
        if (mobile) await el.tap();
        else await el.click();
      };
      await pick('[data-creator-tab="class"]');
      await pick('[data-creator-class="wizard"]');
      await expectLevelGrid(page, '[data-creator-level-pick]');
      await pick('[data-creator-upgrade]');
      await expectLevelGrid(page, '[data-level-target]');
      await expect(page.locator('[data-level-target="1"]')).toBeDisabled();
      await pick('[data-level-modal] header button');
      await pick('[data-creator-level-pick="20"]');
      await expect(page.locator('[data-creator-upgrade]')).toBeDisabled();
      await pick('[data-creator-tab="skills"]');
      await expect(page.locator('[data-creator-boon]')).toHaveCount(12);
      await pick('[data-creator-boon="boonOfTruesight"]');
      await pick('[data-boon-ability="int"]');
      await expect(page.locator('[data-boon-ability="int"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-boon-ability="int"]')).toContainText('21');
      const a = page.locator('[data-creator-signature="1"]');
      const b = page.locator('[data-creator-signature="2"]');
      await a.selectOption({ index: 1 });
      await b.selectOption({ index: 1 });
      expect(await a.inputValue()).not.toBe(await b.inputValue());
      await pick('[data-creator-circle-filter="9"]');
      const search = page.locator('[data-creator-search]');
      for (const text of ['meteor', 'метеор']) {
        await search.fill(text);
        await expect(page.locator('[data-creator-spell="meteorSwarm"]')).toBeVisible();
      }
      const school = page.locator('[data-creator-school]');
      await school.selectOption('enchantment');
      await expect(page.locator('[data-creator-spell="meteorSwarm"]')).toHaveCount(0);
      await school.selectOption('evocation');
      await expect(page.locator('[data-creator-spell="meteorSwarm"]')).toBeVisible();
      await pick('[data-creator-concentration]');
      await expect(page.locator('[data-creator-spell="meteorSwarm"]')).toHaveCount(0);
      await expect(page.locator('[data-creator-errors="0"]')).toBeAttached();
      await pick('.cc-sheet-toggle');
      await expect(page.locator('[data-sheet-boon="boonOfTruesight"]')).toBeVisible();
      await expect(page.locator('[data-sheet-signatures] [data-sheet-pool]')).toHaveCount(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    });
  });

test('Manual 18 → 20 upgrade links to both apex choices and rolls them back at 18', async ({ page }) => {
  await creator(page);
  const pick = (selector: string) => page.locator(selector).first().click();
  await pick('[data-creator-tab="class"]');
  await pick('[data-creator-class="wizard"]');
  await pick('[data-creator-level-pick="18"]');
  await pick('[data-creator-upgrade]');
  await expect(page.locator('[data-level-target="19"]')).toHaveAttribute('aria-pressed', 'true');
  await pick('[data-level-target="20"]');
  await page.getByRole('button', { name: 'Choose manually' }).click();
  const choices = page.locator('.cc-up__choices');
  await expect(choices).toContainText('Epic Boon');
  await choices.getByRole('button', { name: /Signature Spells/ }).click();
  await pick('[data-level-apply]');
  await expect(page.locator('[data-creator-capstone]')).toBeFocused();
  const guide = page.locator('.cc-guide select');
  const boon = await guide.locator('option').filter({ hasText: 'Epic Boon' }).getAttribute('value');
  if (!boon) throw Error('Missing guided level 19 choice');
  await guide.selectOption(boon);
  await expect(page.locator('[data-creator-boon-panel]')).toBeFocused();
  await pick('[data-creator-boon="boonOfEnergyResistance"]');
  await expect(page.locator('[data-creator-boon-panel] select')).toHaveCount(2);
  await pick('[data-creator-tab="class"]');
  await pick('[data-creator-level-pick="18"]');
  await pick('[data-creator-tab="skills"]');
  await expect(page.locator('[data-creator-boon-panel],[data-creator-capstone]')).toHaveCount(0);
  await expect(page.locator('[data-creator-errors="0"]')).toBeAttached();
});

test('Blocked storage never reports a durable save; declining discard keeps the edited hero', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Denied', 'SecurityError');
      },
    });
  });
  await creator(page);
  const name = page.locator('[data-creator-name]');
  await name.fill('Temporary');
  await page.locator('[data-creator-save]').click();
  await expect(page.locator('[data-creator-toast="warn"]')).toContainText('until reload');
  await name.fill('Keep me');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.locator('[data-creator-back]').click();
  await expect(name).toHaveValue('Keep me');
});

test('JSON preview leaves the original sheet intact; deletion cannot transfer to another hero', async ({ page }) => {
  await creator(page);
  const name = page.locator('[data-creator-name]');
  const roster = page.locator('[data-creator-roster]');
  const presets = page.locator('.cc-presets summary');
  const tools = page.locator('.cc-tools summary');
  await name.fill('Astra');
  await page.locator('[data-creator-save]').click();
  const id = await roster.inputValue();
  const download = page.waitForEvent('download');
  await tools.click();
  await page.locator('[data-creator-export]').click();
  const file = await (await download).path();
  const key = `luprodo.sheet.v1.${id}`;
  const original = JSON.stringify({ currentHp: 1, notes: 'Do not overwrite' });
  await page.evaluate(({ key, original }) => localStorage.setItem(key, original), { key, original });
  await page.locator('.cc-tools input[type=file]').setInputFiles(file);
  await expect(roster).toHaveValue('');
  await page.locator('.cc-sheet-toggle').click();
  await expect(page.locator('[data-sheet-hp]')).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe(original);
  await page.reload();
  if (await page.locator('[data-menu-creator]').count()) await page.locator('[data-menu-creator]').click();
  await presets.click();
  await page.locator('[data-creator-new]').click();
  await name.fill('Beryl');
  await page.locator('[data-creator-save]').click();
  const second = await roster.inputValue();
  await presets.click();
  await roster.selectOption(id);
  await tools.click();
  await page.locator('[data-creator-delete]').click();
  await presets.click();
  await roster.selectOption(second);
  await tools.click();
  await page.locator('[data-creator-delete]').click();
  await expect(page.locator('[data-creator-delete]')).toContainText('Beryl');
  await expect(roster.locator('option')).toHaveCount(2);
});

async function startWizard(page: Page) {
  await page.goto('/?lang=en');
  const click = (s: string) => page.locator(s).first().click();
  await click('[data-menu-simulator]');
  await click('[data-battle-mode="pve"]');
  await expect(page.locator('[data-team="alpha"] [data-slot-remove]').first()).toBeVisible();
  for (const team of ['alpha', 'beta']) {
    const remove = `[data-team="${team}"] [data-slot-remove]`;
    while (await page.locator(remove).count()) await click(remove);
  }
  await click('[data-team="alpha"] .bl-recruit');
  await click('[data-alpha-tab="archetypes"]');
  await click('[data-archetype-level="20"]');
  await click('[data-pick-archetype="classWizard"]');
  await click('[data-team="beta"] .bl-recruit');
  await click('[data-beta-tab="bestiary"]');
  await click('[data-bestiary-enemy="scout"]');
  await page.locator('[data-battle-seed]').fill('apex-20');
  await click('[data-battle-start]');
  await expect(page.locator('[data-ready="1"]').first()).toBeVisible({ timeout: 60000 });
}

async function checkFilters(page: Page) {
  const all = page.locator('[data-hud-tab="all"]');
  const core = page.locator('[data-hud-tab="core"]');
  const hidden = page.locator('.lp-hotbar__hidden');
  await expect(all).toHaveAttribute('aria-selected', 'true', { timeout: 30000 });
  await expect(hidden).toHaveCount(0);
  const total = Number(await all.getAttribute('data-count'));
  const compact = Number(await core.getAttribute('data-count'));
  expect(total).toBeGreaterThan(compact);
  expect(compact).toBeGreaterThan(0);
  await expect(all).toHaveAccessibleName(`All (${total})`);
  expect(await all.evaluate((button) => getComputedStyle(button, '::after').content)).toBe(`"${total}"`);
  await core.click();
  await expect(core).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.lp-hotbar [data-action], .lp-hand-ribbon [data-action]')).toHaveCount(compact);
  await expect(hidden).toHaveText(`+${total - compact} hidden · Show all`);
  await expect(hidden).toBeInViewport({ ratio: 1 });
  await hidden.click();
  await expect(all).toBeFocused();
  await expect(all).toHaveAttribute('aria-selected', 'true');
  await expect(hidden).toHaveCount(0);
}

test('Hotbar order and rows survive reload and re-seating; mobile offers the same All shortcut', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startWizard(page);
  const actions = page.locator('.lp-hotbar__primary [data-action]');
  const lock = page.locator('.lp-hotbar__lock');
  await expect(actions.first()).toBeVisible();
  const first = await actions.first().getAttribute('data-action');
  const second = await actions.nth(1).getAttribute('data-action');
  await lock.click();
  await page.locator('[data-socket="0"]').click();
  await page.locator('[data-socket="1"]').click();
  await page.getByRole('button', { name: /Remove a row/ }).click();
  const sockets = await page.locator('.lp-hotbar__primary [data-socket]').count();
  await page.reload();
  await expect(lock).toHaveAttribute('aria-pressed', 'true', { timeout: 60000 });
  await expect(page.locator('.lp-hotbar__primary [data-socket]')).toHaveCount(sockets);
  await lock.click();
  await page.evaluate(() => {
    const key = 'luprodo.activeSimBattle.v1';
    const config: BattleConfig = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    const wizard = config.alpha[0];
    if (!wizard) throw Error('Missing wizard');
    wizard.slotId = 'alpha_7';
    sessionStorage.setItem(key, JSON.stringify(config));
  });
  await page.reload();
  await expect(lock).toHaveAttribute('aria-pressed', 'false', { timeout: 60000 });
  await expect(actions.first()).toHaveAttribute('data-action', second ?? '');
  await expect(actions.nth(1)).toHaveAttribute('data-action', first ?? '');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.lp-hand-expand').click();
  await checkFilters(page);
});

test('Meteor Swarm: All → Core → Show all → four real map clicks → confirm', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await startWizard(page);
  await checkFilters(page);
  const click = (s: string) => page.locator(s).first().click();
  await expect(page.locator('[data-action="meteorSwarm"]')).toBeVisible({ timeout: 30000 });
  await click('.lp-init.is-hostile .lp-init__frame');
  await click('[data-action="fireBolt"]');
  await page.locator('.lp-init.is-hostile .lp-init__frame').first().hover();
  await expect(page.locator('.lp-hover')).toBeVisible();
  const intersectionArea = await page.evaluate(() => {
    const rect = (sel: string) => document.querySelector(sel)?.getBoundingClientRect();
    const a = rect('.lp-initiative-wrap');
    const b = rect('.lp-hover');
    if (!a || !b) throw Error('Missing target or initiative');
    return (
      Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
      Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
    );
  });
  expect(intersectionArea).toBe(0);
  await page.keyboard.press('Escape');
  await click('[data-action="meteorSwarm"]');
  const chip = page.locator('[data-impact-count]');
  await expect(chip).toHaveAttribute('data-impact-count', '0');
  for (const [i, x] of [540, 610, 680, 750].entries()) {
    await page.mouse.click(x, 340);
    await expect(chip).toHaveAttribute('data-impact-count', String(i + 1));
  }
  await click('.lp-targeting__confirm');
  if (await page.locator('.lp-targeting [role=alert]').count()) await click('.lp-targeting__confirm');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const s = (window as Window & { __luprodo?: { session: LiveGameSession } }).__luprodo?.session;
        return Object.values(s?.getState().entities ?? {}).find((e) => e.classes.some((c) => c.classId === 'wizard'))
          ?.resources.spellSlot?.byLevel?.[8];
      }),
    )
    .toBe(0);
});
