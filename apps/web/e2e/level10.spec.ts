import { expect, test } from '@playwright/test';

test('Creator and Battle Lobby offer levels beyond 10; a level 10 party fights the obsidian dragon', async ({
  page,
}) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(9000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.locator('[data-menu-creator]').click();
  await page.locator('[data-creator-tab="class"]').click();
  await page.locator('[data-creator-class="wizard"]').click();
  await expect(page.locator('[data-creator-level-pick]')).toHaveCount(14);
  await page.locator('[data-creator-level-pick="10"]').click();
  await expect(page.locator('[data-creator-level-up]')).toBeEnabled();
  await page.locator('[data-lang-btn="en"]').first().click();
  await expect(page.locator('[data-creator-level]')).toContainText('10');
  await page.goto('/');
  await page.locator('[data-menu-simulator]').click();
  await page.locator('[data-battle-mode="spectate"]').click();
  const slots = page.locator('[data-team="alpha"] [data-slot-remove]');
  while (await slots.count()) await slots.first().click();
  await page.locator('[data-team="alpha"] .bl-recruit[aria-expanded="false"]').click();
  await page.locator('[data-alpha-tab="archetypes"]').click();
  await expect(page.locator('[data-archetype-level]')).toHaveCount(14);
  await page.locator('[data-archetype-level="10"]').click();
  for (const id of ['classWizard', 'classFighter', 'classCleric', 'classBarbarian'])
    await page.locator(`[data-pick-archetype="${id}"]`).click();
  await page.locator('[data-team="beta"] .bl-recruit').click();
  await page.locator('[data-encounter-preset="obsidianRoost"]').click();
  await expect(page.locator('[data-battle-start]')).toBeEnabled();
  await page.locator('[data-battle-start]').click();
  await expect(page.locator('[data-legendary-pips]')).toBeVisible({ timeout: 60000 });
  const round = page.locator('.lp-initiative__roundlabel');
  await expect(round).toBeVisible();
  const first = await round.innerText();
  await expect(round).not.toHaveText(first, { timeout: 95000 });
  expect(errors).toEqual([]);
});
