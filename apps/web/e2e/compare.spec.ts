import { expect, test } from '@playwright/test';

// Matrix navigation works even before all the screenshots have been taken.
test('comparison keeps the selected scene, language and mode in history', async ({ page }) => {
  await page.goto('/?lang=en');
  await page.locator('[data-compare-btn]').click();
  await expect(page.locator('[data-compare-shot]')).toHaveCount(3);
  await page.getByRole('button', { name: '3×7 grid' }).click();
  await expect(page.locator('[data-compare-shot]')).toHaveCount(21);
  const cell = page.locator('[data-compare-shot="s3-manhwa:roll"]');
  await cell.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cell).toBeFocused();
  await cell.click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('heading')).toHaveText('Pixel 3D (Gothic HD-2D) · Combat');
  await dialog.getByRole('button', { name: '1:1' }).click();
  await dialog.getByRole('button', { name: 'No HUD' }).click();
  await expect(page).toHaveURL(/\?skin=s4-pixel-3d&cp=combat&lang=en&ui=0$/);
  await page.goBack();
  await expect(page.locator('[data-compare-shot]')).toHaveCount(21);
  await page.goBack();
  await expect(page.locator('[data-hub]')).toBeVisible();
});

test('A/B flips the selected pair at the same checkpoint', async ({ page }) => {
  await page.goto('/?compare=1&mode=ab&lang=en&a=s3&b=s4&cp=roll');
  await expect(page.locator('[data-compare]')).toBeVisible();
  await page.keyboard.press('Space');
  const heading = page.getByRole('dialog').getByRole('heading');
  await expect(heading).toHaveText('Manhwa cel-shade · Check');
  await page.keyboard.press('Space');
  await expect(heading).toHaveText('Pixel 3D (Gothic HD-2D) · Check');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await expect(heading).toHaveText('Manhwa cel-shade · Dialogue');
});
