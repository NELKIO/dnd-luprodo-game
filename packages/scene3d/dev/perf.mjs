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
      // The HUD's own rAF also ticks on skipped frames. Sample actual rendered frames instead.
      const times = [];
      const cpu = [];
      const loop = s.scene.loop;
      const tick = loop.tick;
      loop.tick = (now) => {
        const start = performance.now();
        tick(now);
        cpu.push(performance.now() - start);
      };
      const t0 = performance.now();
      let prev = t0;
      const unsubscribe = s.scene.onRenderedFrame(() => {
        const now = performance.now();
        times.push(now - prev);
        prev = now;
      });
      await new Promise((res) => setTimeout(res, ms));
      unsubscribe();
      const elapsed = performance.now() - t0;
      loop.tick = tick;
      if (times.length < 2) throw new Error('No rendered frames');
      cpu.sort((a, b) => a - b);
      let meshes = 0;
      const skeletons = new Set();
      s.scene.root.traverseVisible((o) => {
        if (o.isMesh && o.material.visible !== false) meshes++;
        if (o.isSkinnedMesh && o.skeleton.boneTexture) skeletons.add(o.skeleton);
      });
      times.shift();
      times.sort((a, b) => a - b);
      const percentile = (p) => Math.round(times[Math.floor(times.length * p)] * 10) / 10;
      const three = s.scene.three;
      // Instrument one extra frame outside the timing window. renderer.info includes all passes.
      let shadowCalls = 0;
      const renderer = three.renderer;
      const direct = renderer.renderBufferDirect;
      renderer.renderBufferDirect = function (camera, scene, ...args) {
        if (!scene && args[1].isMeshDepthMaterial) shadowCalls++;
        return direct.call(this, camera, scene, ...args);
      };
      await new Promise((resolve) => {
        const off = s.scene.onRenderedFrame(() => {
          off();
          resolve();
        });
      });
      renderer.renderBufferDirect = direct;
      if (s.errors.length) throw Error(s.errors.join('; '));
      const glError = renderer.getContext().getError();
      if (glError) throw Error(`WebGL error ${glError}`);
      return {
        stage: s.map.def.id,
        shadowCalls,
        fps: ((times.length + 1) * 1000) / elapsed,
        p95: percentile(0.95),
        p99: percentile(0.99),
        cpuMs: Math.round(cpu[Math.floor(cpu.length / 2)] * 10) / 10,
        meshes,
        boneTextures: skeletons.size,
        calls: s.scene.stats.calls,
        triangles: s.scene.stats.triangles,
        dpr: three.size.pixelRatio,
        buffer: `${three.canvas.width}x${three.canvas.height}`,
      };
    }, MS);
    await page.evaluate(() => window.__s3d.dispose());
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
      stage: last.stage,
      shadowCalls: last.shadowCalls,
      dpr: DPR,
      uncapped: UNCAPPED,
      medianFps: Math.round(med * 10) / 10,
      maxFps: Math.round((fps.at(-1) ?? 0) * 10) / 10,
      minFps: Math.round((fps[0] ?? 0) * 10) / 10,
      medianP95Ms: ms.map((m) => m.p95).sort((a, b) => a - b)[Math.floor(ms.length / 2)],
      medianP99Ms: ms.map((m) => m.p99).sort((a, b) => a - b)[Math.floor(ms.length / 2)],
      medianTickMs: ms.map((m) => m.cpuMs).sort((a, b) => a - b)[Math.floor(ms.length / 2)],
      meshes: last.meshes,
      boneTextures: last.boneTextures,
      calls: last.calls,
      triangles: last.triangles,
      renderDpr: last.dpr,
      buffer: last.buffer,
    }),
  );
}
