import type { LiveGameSession } from '@luprodo/game';
import { expect, type Page, test } from '@playwright/test';

async function creator(page: Page) {
  await page.goto('/?lang=en');
  await page.locator('[data-menu-creator]').click();
}
for (const mobile of [false, true])
  test.describe(mobile ? '390×844' : '1280×800', () => {
    test.use({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 },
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

test('Mobile Tower keeps the start action within reach and offers level 20', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?lang=en');
  await page.locator('[data-menu-tower]').click();
  const start = page.locator('.tw-settings .tw-primary');
  await expect(start).toBeInViewport({ ratio: 1 });
  await page.locator('.tw-options select').last().selectOption('20');
  await expect(start).toBeEnabled();
  await expect(start).toBeInViewport({ ratio: 1 });
});

test('Meteor Swarm: Core hotbar → four real map clicks → confirm', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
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
  await expect(page.locator('[data-hud-tab="core"]')).toHaveAttribute('aria-selected', 'true', { timeout: 30000 });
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
