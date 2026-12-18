/**
 * Два пресета S4 × 7 точек, 1600×900, системный Chrome с GPU.
 * По умолчанию — tools/e2e/test-results/screens/. UPDATE_SCREENS=1 — docs/stage0/screens/s4-<preset>/<cp>.jpg
 * и превью боя apps/web/public/hub/<preset>.jpg. SCREENS_PRESETS=sakura,twilight — фильтр.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { CHECKPOINTS, expectCheckpoint, expectPreset, lpReady, PRESETS, settle, SKIN, watchConsole } from './hub';

const ROOT = join(import.meta.dirname, '../..');
const UPDATE = process.env.UPDATE_SCREENS === '1';
const TMP = join(import.meta.dirname, 'test-results/screens');
const DOCS = join(ROOT, 'docs/stage0/screens');
const HUB = join(ROOT, 'apps/web/public/hub');
const ONLY = process.env.SCREENS_PRESETS?.split(',').map((s) => s.trim());

for (const preset of PRESETS) {
  test(`снимки ${preset}: 7 контрольных точек`, async ({ page }) => {
    test.skip(!!ONLY && !ONLY.includes(preset), 'SCREENS_PRESETS');
    test.setTimeout(240_000);
    const con = watchConsole(page);
    for (const cp of CHECKPOINTS) {
      await page.goto(`/?skin=${SKIN}&cp=${cp}&preset=${preset}&lang=ru`);
      await lpReady(page);
      await expectPreset(page, preset);
      await expectCheckpoint(page, cp);
      await page.evaluate(() => document.fonts.ready);
      await settle(page, 1200);
      // Проверяем мир без HUD: пустой WebGL-кадр иначе маскируют панели интерфейса.
      const colors = await page.locator('.gh-world canvas').first().evaluate(async (canvas) => {
        const sample = document.createElement('canvas');
        sample.width = 64;
        sample.height = 36;
        const ctx = sample.getContext('2d');
        if (!ctx || !(canvas instanceof HTMLCanvasElement)) return 0;
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
            resolve();
          });
        });
        const pixels = ctx.getImageData(0, 0, sample.width, sample.height);
        return new Set(new Uint32Array(pixels.data.buffer)).size;
      });
      expect(colors, `${preset}/${cp}: пустой кадр мира`).toBeGreaterThan(8);
      const shot = await page.screenshot({ type: 'jpeg', quality: 85 });
      expect(con.errors).toEqual([]);
      const dir = join(UPDATE ? DOCS : TMP, `s4-${preset}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${cp}.jpg`), shot);
      if (cp === 'combat' && UPDATE) {
        mkdirSync(HUB, { recursive: true });
        writeFileSync(join(HUB, `${preset}.jpg`), shot);
      }
    }
    con.report(test.info());
    expect(con.errors).toEqual([]);
  });
}
