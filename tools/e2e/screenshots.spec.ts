/**
 * Снимки трёх стилей-финалистов × 7 точек, 1600×900, системный Chrome с GPU.
 * По умолчанию — tools/e2e/test-results/screens/. UPDATE_SCREENS=1 — docs/stage0/screens/<skin>/<cp>.jpg
 * и превью боя apps/web/public/hub/<skin>.jpg. SCREENS_SKINS=s3-manhwa,s4-pixel-3d — фильтр.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { CHECKPOINTS, expectCheckpoint, lpReady, SKINS, settle, watchConsole } from './hub';

const ROOT = join(import.meta.dirname, '../..');
const UPDATE = process.env.UPDATE_SCREENS === '1';
const TMP = join(import.meta.dirname, 'test-results/screens');
const DOCS = join(ROOT, 'docs/stage0/screens');
const HUB = join(ROOT, 'apps/web/public/hub');
const ONLY = process.env.SCREENS_SKINS?.split(',').map((s) => s.trim());

for (const skin of SKINS) {
  test(`снимки ${skin}: 7 контрольных точек`, async ({ page }) => {
    test.skip(!!ONLY && !ONLY.includes(skin), 'SCREENS_SKINS');
    test.setTimeout(240_000);
    const con = watchConsole(page);
    for (const cp of CHECKPOINTS) {
      await page.goto(`/?skin=${skin}&cp=${cp}&lang=ru`);
      const st = await lpReady(page);
      expect(st.active).toBe(skin);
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
      expect(colors, `${skin}/${cp}: пустой кадр мира`).toBeGreaterThan(8);
      const shot = await page.screenshot({ type: 'jpeg', quality: 85 });
      expect(con.errors).toEqual([]);
      const dir = join(UPDATE ? DOCS : TMP, skin);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${cp}.jpg`), shot);
      if (cp === 'combat' && UPDATE) {
        mkdirSync(HUB, { recursive: true });
        writeFileSync(join(HUB, `${skin}.jpg`), shot);
      }
    }
    con.report(test.info());
    expect(con.errors).toEqual([]);
  });
}
