// Замер FPS dev-страницы scene3d: конфигурации по кругу (против шума от соседних GPU-задач), медиана и максимум.
// Запуск из корня: node packages/scene3d/dev/perf.mjs [раунды] -- query ...
// Переменные: PERF_DPR (2), PERF_W/PERF_H (1920×1080 CSS), PERF_UNCAPPED=1 — без vsync, PERF_MS — окно (4000).
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const sep = args.indexOf('--');
const rounds = Number((sep >= 0 ? args.slice(0, sep) : args)[0] ?? 3);
const queries = sep >= 0 ? args.slice(sep + 1) : ['?cp=combat&focus=17,17.5&yaw=-15&hover=entity:bandit2'];
const DPR = Number(process.env.PERF_DPR ?? 2);
const W = Number(process.env.PERF_W ?? 1920);
const H = Number(process.env.PERF_H ?? 1080);
const MS = Number(process.env.PERF_MS ?? 4000);
const UNCAPPED = process.env.PERF_UNCAPPED === '1';
const base = process.env.PERF_BASE ?? 'http://localhost:5201/';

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
const results = new Map(queries.map((q) => [q, []]));
for (let r = 0; r < rounds; r++) {
  for (const q of queries) {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
    await page.goto(`${base}${q}&clean=1`);
    await page.waitForFunction(() => window.__s3d && window.__s3d.frames() > 30, null, { timeout: 90000 });
    await page.waitForTimeout(2500);
    const m = await page.evaluate(async (ms) => {
      const s = window.__s3d;
      const f0 = s.frames();
      const t0 = performance.now();
      await new Promise((res) => setTimeout(res, ms));
      const three = s.scene.three;
      return {
        fps: ((s.frames() - f0) * 1000) / (performance.now() - t0),
        dpr: three.size.pixelRatio,
        buffer: `${three.canvas.width}x${three.canvas.height}`,
      };
    }, MS);
    results.get(q).push(m);
    await page.close();
  }
}
await browser.close();
for (const [q, ms] of results) {
  const fps = ms.map((m) => m.fps).sort((a, b) => a - b);
  const med = fps[Math.floor(fps.length / 2)];
  const last = ms.at(-1);
  console.log(
    JSON.stringify({
      query: q,
      dpr: DPR,
      uncapped: UNCAPPED,
      medianFps: Math.round(med * 10) / 10,
      maxFps: Math.round((fps.at(-1) ?? 0) * 10) / 10,
      minFps: Math.round((fps[0] ?? 0) * 10) / 10,
      renderDpr: last.dpr,
      buffer: last.buffer,
    }),
  );
}
