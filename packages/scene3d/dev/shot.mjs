// Скриншоты dev-страницы scene3d в системном Chrome с GPU (Playwright `channel: 'chrome'`).
// Запуск из корня: node packages/scene3d/dev/shot.mjs [out-dir] [base-url] [-- query ...]
// Переменные: SHOT_W/SHOT_H — CSS-размер (1920×1080), SHOT_DPR — deviceScaleFactor (1), SHOT_UNCAPPED=1 — без vsync
// (замер «сколько может»), SHOT_PERF=<мс> — после снимка мерить FPS столько мс (кадры dev-страницы / время),
// SHOTS_ONLY=<regexp> — только эти кадры.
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
const DPR = Number(process.env.SHOT_DPR ?? 1);
const PERF = Number(process.env.SHOT_PERF ?? 0);
const UNCAPPED = process.env.SHOT_UNCAPPED === '1';

/**
 * Кадры: имя, запрос, ожидание (мс), `mid` — снимать посреди проигрывания (`&play=n`): ждать, пока число частиц
 * вырастет на `mid` (снаряд/конус в воздухе), затем `ожидание` мс — и снимок, не дожидаясь конца подачи.
 */
const SHOTS = [
  ['scene3d-start', '?cp=start&focus=16.3,5&yaw=150&zoom=4', 1500],
  ['scene3d-dialogue', '?cp=dialogue&focus=16.2,16.5&yaw=-25&zoom=3', 1500],
  ['scene3d-roll', '?cp=roll&focus=15.5,17&yaw=35&zoom=2', 1500],
  ['scene3d-combat', '?cp=combat&focus=17,17.5&yaw=-15&hover=entity:bandit2', 1500],
  ['scene3d-aoe', '?cp=aoe&focus=18.5,15.5&yaw=20&zoom=2', 1500],
  ['scene3d-inventory', '?cp=inventory&focus=16.4,24.6&yaw=70&zoom=3', 1500],
  ['scene3d-end', '?cp=end&focus=16.5,20.5&yaw=-20&zoom=1', 1500],
  // Дополнительно: подача событий и режимы материалов.
  ['extra-combat-firebolt', '?cp=combat&play=2&follow=0&focus=19,16&yaw=-20&zoom=3', 120, 90],
  ['extra-aoe-burning-hands', '?cp=aoe&play=1&follow=0&focus=19.2,15.6&yaw=-30&zoom=5', 60, 220],
  ['extra-inventory-equipped', '?cp=inventory&play=2&focus=16,24.6&yaw=110&zoom=6', 1500],
  ['extra-combat-toon', '?cp=combat&mode=toon&focus=17,17.5&yaw=-15&hover=entity:bandit2', 1500],
  ['extra-combat-flat', '?cp=combat&mode=flat&focus=17,17.5&yaw=-15&hover=entity:bandit2', 1500],
];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--use-angle=metal',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    ...(UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
  ],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
  if (m.type() === 'warning' && !/GPU stall|Automatic fallback/.test(m.text()))
    console.log('warn:', m.text().slice(0, 200));
});
page.on('pageerror', (e) => errors.push(String(e)));
const list = extra ? extra.map((q, i) => [`custom-${i}`, q, 1500]) : SHOTS;
const report = [];
const only = process.env.SHOTS_ONLY ? new RegExp(process.env.SHOTS_ONLY) : null;
for (const [name, query, wait, mid] of list) {
  if (only && !only.test(name)) continue;
  await page.goto(base + query + (query.includes('clean') ? '' : '&clean=1'));
  await page.waitForFunction(() => window.__s3d && window.__s3d.frames() > 30, null, { timeout: 90000 });
  if (mid) {
    const base = await page.evaluate(() => window.__s3d.info().particles);
    await page.waitForFunction((n) => window.__s3d.info().particles > n, base + Number(mid), {
      timeout: 20000,
      polling: 16,
    });
    await page.waitForTimeout(Number(wait));
  } else {
    await page.waitForTimeout(Number(wait));
    await page.waitForFunction(() => !window.__s3d.playing(), null, { timeout: 60000 });
  }
  const file = join(out, `${name}.jpg`);
  await page.screenshot({ path: file, type: 'jpeg', quality: 90 });
  const info = await page.evaluate(async (perf) => {
    const s = window.__s3d;
    const out = {
      ...s.info(),
      avgFps: Math.round(s.avgFps(120)),
      initMs: Math.round(s.initMs),
      errors: s.errors,
    };
    if (perf > 0) {
      const f0 = s.frames();
      const t0 = performance.now();
      await new Promise((r) => setTimeout(r, perf));
      out.perfFps = Math.round(((s.frames() - f0) * 10000) / (performance.now() - t0)) / 10;
      out.dpr = s.scene.three.size.pixelRatio;
      out.buffer = [s.scene.three.canvas.width, s.scene.three.canvas.height];
    }
    return out;
  }, PERF);
  report.push({ name, query, ...info });
  console.log(file, JSON.stringify(info));
}
await browser.close();
writeFileSync(join(out, 'shots.json'), `${JSON.stringify(report, null, 2)}\n`);
if (errors.length) {
  console.error(`console errors:\n${errors.join('\n')}`);
  process.exit(1);
}
