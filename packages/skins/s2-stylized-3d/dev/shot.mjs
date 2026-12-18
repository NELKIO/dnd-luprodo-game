// Скриншоты dev-страницы S2 в системном Chrome с GPU (Playwright `channel: 'chrome'`).
// Запуск из корня: node packages/skins/s2-stylized-3d/dev/shot.mjs [out-dir] [base-url] [-- query ...]
// SHOTS_ONLY=<regexp> — только часть кадров; SHOT_DPR=2 — плотность пикселей; SHOT_W/SHOT_H — размер окна.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const sep = args.indexOf('--');
const pos = sep >= 0 ? args.slice(0, sep) : args;
const extra = sep >= 0 ? args.slice(sep + 1) : null;
const out = pos[0] ?? 'docs/stage0/screens/s2-stylized-3d';
const base = pos[1] ?? 'http://localhost:5202/';
const W = Number(process.env.SHOT_W ?? 1920);
const H = Number(process.env.SHOT_H ?? 1080);
const DPR = Number(process.env.SHOT_DPR ?? 1);

/**
 * Кадры: имя, запрос, ожидание (мс), `mid` — снимать посреди проигрывания (`&play=n`): ждать, пока число частиц
 * вырастет на `mid`, затем `ожидание` мс — и снимок, не дожидаясь конца подачи.
 */
const SHOTS = [
  ['start', '?cp=start&ui=1&focus=16.3,5.5&yaw=150&zoom=3', 2500],
  ['dialogue', '?cp=dialogue&ui=1&focus=16.2,16.5&yaw=-25&zoom=3', 2500],
  ['roll', '?cp=roll&ui=1&focus=15.5,17&yaw=35&zoom=2', 2500],
  ['combat', '?cp=combat&ui=1&focus=17,17.5&yaw=-15&hover=entity:bandit2', 2500],
  ['aoe', '?cp=aoe&ui=1&focus=18.5,15.5&yaw=20&zoom=2', 2500],
  ['inventory', '?cp=inventory&ui=1&focus=16.4,24.6&yaw=70&zoom=3', 2500],
  ['end', '?cp=end&ui=1&focus=16.5,20.5&yaw=-20&zoom=1', 2500],
  // Дополнительно: красивые кадры без HUD и подача.
  ['extra-beauty-gate', '?cp=start&focus=16,7&yaw=170&zoom=5', 3000],
  ['extra-beauty-courtyard', '?cp=combat&focus=15,15&yaw=-135&zoom=-2', 3000],
  ['extra-combat-firebolt', '?cp=combat&play=2&follow=0&focus=19,16&yaw=-20&zoom=3', 120, 90],
  ['extra-aoe-burning-hands', '?cp=aoe&play=1&follow=0&focus=19.2,15.6&yaw=-30&zoom=5', 60, 220],
  ['extra-tactical', '?cp=combat&ui=1&cam=tactical&hover=entity:bandit2', 2500],
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
  if (m.type() === 'warning' && !/GPU stall|Automatic fallback/.test(m.text()))
    console.log('warn:', m.text().slice(0, 200));
});
page.on('pageerror', (e) => errors.push(String(e)));
const list = extra ? extra.map((q, i) => [`custom-${i}`, q, 2500]) : SHOTS;
const report = [];
const only = process.env.SHOTS_ONLY ? new RegExp(process.env.SHOTS_ONLY) : null;
for (const [name, query, wait, mid] of list) {
  if (only && !only.test(name)) continue;
  await page.goto(base + query + (query.includes('clean') ? '' : '&clean=1'));
  await page.waitForFunction(() => window.__s2 && window.__s2.frames() > 30, null, { timeout: 90000 });
  if (mid) {
    const b = await page.evaluate(() => window.__s2.info().particles);
    await page.waitForFunction((n) => window.__s2.info().particles > n, b + Number(mid), {
      timeout: 20000,
      polling: 16,
    });
    await page.waitForTimeout(Number(wait));
  } else {
    await page.waitForTimeout(Number(wait));
    await page.waitForFunction(() => !window.__s2.playing(), null, { timeout: 60000 });
  }
  const file = join(out, `${name}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 90 });
  const info = await page.evaluate(() => ({
    ...window.__s2.info(),
    avgFps: Math.round(window.__s2.avgFps(120)),
    initMs: Math.round(window.__s2.initMs),
    errors: window.__s2.errors,
  }));
  report.push({ name, query, ...info });
  console.log(file, JSON.stringify(info));
}
await browser.close();
if (!extra && !only) writeFileSync(join(out, 'shots.json'), `${JSON.stringify(report, null, 2)}\n`);
if (errors.length) {
  console.error(`console errors:\n${errors.join('\n')}`);
  process.exit(1);
}
