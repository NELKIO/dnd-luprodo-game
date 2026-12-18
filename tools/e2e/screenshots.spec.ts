/**
 * Снимки стилей: каждый скин × 7 контрольных точек (`?skin=<id>&cp=<cp>`, свежая загрузка страницы) → `<skin>/<cp>.png`,
 * 1600×900, системный Chrome с GPU.
 *
 * - По умолчанию снимки пишутся в `tools/e2e/test-results/screens/` (в git не попадают).
 * - `UPDATE_SCREENS=1` — в `docs/stage0/screens/<skin>/<cp>.png`, и снимок боя настоящего скина копируется в
 *   превью карточки хаба `apps/web/public/hub/<skin>.jpg`. Скины-заглушки (рендер блоками) в `docs/` не пишутся,
 *   пока не задано `SCREENS_FALLBACK=1`.
 * - `SCREENS_SKINS=s5-tabletop,s2-stylized-3d` — снять только эти стили.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { CHECKPOINTS, lpReady, SKINS, settle, watchConsole } from './hub';

const ROOT = join(import.meta.dirname, '../..');
const UPDATE = process.env.UPDATE_SCREENS === '1';
const WITH_FALLBACK = process.env.SCREENS_FALLBACK === '1';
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
      await page.evaluate(() => document.fonts.ready);
      await settle(page, 1200);
      const toDocs = UPDATE && (!st.fallback || WITH_FALLBACK);
      const dir = join(toDocs ? DOCS : TMP, skin);
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: join(dir, `${cp}.png`) });
      if (cp === 'combat' && toDocs && !st.fallback) {
        mkdirSync(HUB, { recursive: true });
        await page.screenshot({ path: join(HUB, `${skin}.jpg`), type: 'jpeg', quality: 78 });
      }
      if (UPDATE && !toDocs)
        test.info().annotations.push({ type: 'fallback', description: `${skin}/${cp}: заглушка — в docs/ не записан` });
    }
    con.report(test.info());
    expect(con.errors).toEqual([]);
  });
}
