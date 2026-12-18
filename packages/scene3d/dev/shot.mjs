// Скриншоты dev-страницы scene3d в системном Chrome с GPU (Playwright `channel: 'chrome'`).
// Запуск из корня: node packages/scene3d/dev/shot.mjs [out-dir] [base-url] [-- query ...]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const sep = args.indexOf('--');
const pos = sep >= 0 ? args.slice(0, sep) : args;
const extra = sep >= 0 ? args.slice(sep + 1) : null;
const out = pos[0] ?? 'docs/stage0/screens/scene3d';
const base = pos[1] ?? 'http://localhost:5201/';
const W = Number(process.env.SHOT_W ?? 1920);
const H = Number(process.env.SHOT_H ?? 1080);

/** Кадры по контрольным точкам: имя, запрос, ожидание после готовности (мс). */
const SHOTS = [
  ['scene3d-start', '?cp=start&focus=16.5,9&yaw=0&zoom=-1', 1500],
  ['scene3d-dialogue', '?cp=dialogue&focus=16.2,16.5&yaw=-25&zoom=3', 1500],
  ['scene3d-roll', '?cp=roll&focus=15.5,17&yaw=35&zoom=2', 1500],
  ['scene3d-combat', '?cp=combat&focus=17,17.5&yaw=-15&hover=entity:bandit2', 1500],
  ['scene3d-aoe', '?cp=aoe&focus=18.5,15.5&yaw=20&zoom=2', 1500],
  ['scene3d-inventory', '?cp=inventory&focus=16.5,22.5&yaw=200&zoom=2', 1500],
  ['scene3d-end', '?cp=end&focus=16,20&yaw=180&zoom=-1', 1500],
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
  if (m.type() === 'warning' && !/GPU stall|Automatic fallback/.test(m.text()))
    console.log('warn:', m.text().slice(0, 200));
});
page.on('pageerror', (e) => errors.push(String(e)));
const list = extra ? extra.map((q, i) => [`custom-${i}`, q, 1500]) : SHOTS;
const report = [];
for (const [name, query, wait] of list) {
  await page.goto(base + query + (query.includes('clean') ? '' : '&clean=1'));
  await page.waitForFunction(() => window.__s3d && window.__s3d.frames() > 30, null, { timeout: 90000 });
  await page.waitForTimeout(Number(wait));
  await page.waitForFunction(() => !window.__s3d.playing(), null, { timeout: 60000 });
  const file = join(out, `${name}.png`);
  await page.screenshot({ path: file });
  const info = await page.evaluate(() => ({
    ...window.__s3d.info(),
    avgFps: Math.round(window.__s3d.avgFps(120)),
    initMs: Math.round(window.__s3d.initMs),
    errors: window.__s3d.errors,
  }));
  report.push({ name, query, ...info });
  console.log(file, JSON.stringify(info));
}
await browser.close();
writeFileSync(join(out, 'shots.json'), `${JSON.stringify(report, null, 2)}\n`);
if (errors.length) {
  console.error(`console errors:\n${errors.join('\n')}`);
  process.exit(1);
}
