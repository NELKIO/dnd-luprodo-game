// Скриншоты dev-страницы render-core (Chromium из @playwright/test, без окна).
// Запуск из корня: node packages/render-core/dev/shot.mjs [base-url] [out-dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5199/';
const out = process.argv[3] ?? '.playwright-mcp';
const shots = [
  ['render-core-combat-orbit', '?cp=combat&style=stylized&hover=25,24&focus=19,17'],
  ['render-core-combat-enemy', '?cp=combat&style=manhwa&hover=entity:corvin&focus=16,16'],
  ['render-core-aoe-cone', '?cp=aoe&style=painted&focus=19,15'],
  ['render-core-stairs-tactical', '?cp=combat&style=tabletop&cam=tactical&hover=1.5,25&focus=10,19'],
  ['render-core-pixel-iso30', '?cp=combat&style=pixel&cam=iso30&hover=12,17&focus=15,15'],
  ['render-core-gallery-sphere', '?cp=combat&style=stylized&aoe=sphere:10.5,25.5,4.5&focus=12,24&yaw=-20'],
  ['render-core-gallery-cone-iso35', '?cp=combat&style=painted&cam=iso35&aoe=cone:14,24,9,0,1&focus=14,26'],
  ['render-core-aoe-hatch-multiply', '?cp=aoe&style=tabletop&pattern=hatch&blend=multiply&focus=19,15'],
  ['render-core-aoe-halftone', '?cp=aoe&style=manhwa&pattern=halftone&focus=19,15'],
  ['render-core-boom-gallery', '?cp=combat&style=stylized&focus=10,26.5&yaw=180&hover=10,25'],
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));
for (const [name, query] of shots) {
  await page.goto(base + query);
  await page.waitForFunction(() => window.__rc && window.__rc.frames() > 60, null, { timeout: 30000 });
  const file = join(out, `${name}.png`);
  await page.screenshot({ path: file });
  const info = await page.evaluate(() => {
    const r = window.__rc;
    return { calls: r.ctx.renderer.info.render.calls, fps: Math.round(r.loop.stats.fps) };
  });
  console.log(file, JSON.stringify(info));
}
await browser.close();
if (errors.length) {
  console.error(`console errors:\n${errors.join('\n')}`);
  process.exit(1);
}
