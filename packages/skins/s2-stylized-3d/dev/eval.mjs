// Выполнить выражение на dev-странице S2: node packages/skins/s2-stylized-3d/dev/eval.mjs '<query>' '<js-выражение>'
import { chromium } from '@playwright/test';

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => {
  if (m.type() === 'error') console.log('ERR', m.text());
});
await page.goto(`http://localhost:5202/${process.argv[2] ?? '?cp=combat&clean=1'}`);
await page.waitForFunction(() => window.__s2 && window.__s2.frames() > 30, null, { timeout: 90000 });
const r = await page.evaluate(process.argv[3] ?? '1');
console.log(JSON.stringify(r, null, 1));
await browser.close();
