/**
 * Скриншоты и замер FPS скина S5 через системный Chrome (GPU, `channel: 'chrome'`, ANGLE Metal).
 *
 * Сначала поднять dev-страницу:  pnpm exec vite --config packages/skins/s5-tabletop/dev/vite.config.mjs
 * Затем:  node packages/skins/s5-tabletop/dev/shot.mjs            — все кадры (JPEG) в docs/stage0/screens/s5-tabletop/
 *         node packages/skins/s5-tabletop/dev/shot.mjs --fps      — FPS и renderer.info по 7 точкам, 1920×1080
 *         … --only=roll,combat   — часть кадров;  HEADED=1 — с окном;  S5_URL=http://localhost:5205
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../../../docs/stage0/screens/s5-tabletop');
const BASE = process.env.S5_URL ?? 'http://localhost:5205';
const args = process.argv.slice(2);
const only = args
  .find((a) => a.startsWith('--only='))
  ?.slice(7)
  .split(',');
const W = 1920;
const H = 1080;

/** Ждать N новых «все кости легли» (переход settled false → true). */
const waitThrows = (page, n, timeout = 15000) =>
  page.evaluate(
    async ({ n, timeout }) => {
      const t0 = performance.now();
      let prev = window.__s5.stats().dice.settled;
      let c = 0;
      while (c < n && performance.now() - t0 < timeout) {
        await new Promise((r) => setTimeout(r, 25));
        const s = window.__s5.stats().dice.settled;
        if (s && !prev) c++;
        prev = s;
      }
      return c;
    },
    { n, timeout },
  );
const play = (page) => page.evaluate(() => window.__s5.playStep());
const idle = (page) => page.evaluate(() => window.__s5.session.presentation.idle());

const AOE_VIEW = 'yaw=-150&tilt=0.7&dist=40&focus=19.5,15';

/** Кадры: 7 контрольных точек (с HUD `GameUI` tabletop) + дополнительные. */
const SHOTS = [
  { name: 'start', q: 'cp=start&ui=1&hover=16.3,11' },
  { name: 'dialogue', q: 'cp=dialogue&ui=1' },
  {
    name: 'roll',
    q: 'cp=roll&ui=1',
    // Вдохновение → проверка d20 в лотке; кадр — кости легли, подпись результата видна.
    act: async (p) => {
      await play(p);
      await waitThrows(p, 1);
      await p.waitForTimeout(250);
    },
  },
  {
    name: 'combat',
    q: 'cp=combat&ui=1',
    // Пим подходит, затем Огненный снаряд: d20 атаки, потом d10 урона; кадр — урон лёг, цель вздрагивает.
    act: async (p) => {
      await play(p);
      await idle(p);
      await play(p);
      await waitThrows(p, 2);
      await p.waitForTimeout(260);
    },
  },
  { name: 'aoe', q: `cp=aoe&ui=1&hover=21.5,16.9&${AOE_VIEW}` },
  { name: 'inventory', q: 'cp=inventory&ui=1' },
  { name: 'end', q: 'cp=end&ui=1' },
  // ── дополнительные ──
  { name: 'combat-hover', q: 'cp=combat&ui=1&hover=entity:bandit2' },
  { name: 'combat-tactical', q: 'cp=combat&cam=tactical&hover=entity:bandit2' },
  {
    name: 'aoe-resolve',
    q: `cp=aoe&ui=1&${AOE_VIEW}`,
    // Огненные ладони: спасбросок бандита (d20), затем 3d6 огня в лотке.
    act: async (p) => {
      await play(p);
      await p.evaluate(() => {
        window.__s5.session.input.key('Escape');
        window.__s5.session.input.pointerMove({});
      });
      await waitThrows(p, 2);
      await p.waitForTimeout(250);
    },
  },
  {
    name: 'aoe-death',
    q: `cp=aoe&ui=1&${AOE_VIEW}`,
    // …спасбросок волка (1 — провал), бандит и волк падают плашмя от заклинателя.
    act: async (p) => {
      await play(p);
      await p.evaluate(() => {
        window.__s5.session.input.key('Escape');
        window.__s5.session.input.pointerMove({});
      });
      await waitThrows(p, 3);
      await p.waitForTimeout(1200);
    },
  },
  {
    name: 'dice-closeup',
    q: 'cp=combat',
    dsf: 2,
    // Все виды костей с заданными значениями («докатка» до результата ядра), крупно — только врезка лотка.
    act: async (p) => {
      await p.evaluate(() => {
        void window.__s5.rollTest({ d20: 17, d4: 3, d6: 5, d8: 7, d10: 10, d12: 11 }, true);
      });
      await waitThrows(p, 1);
      await p.waitForTimeout(200);
    },
    clip: () => {
      const iw = Math.round(Math.min(420, Math.max(240, W * 0.2)));
      const ih = Math.round(iw * 0.66);
      return {
        x: Math.round(W - iw - Math.max(12, W * 0.01)) - 8,
        y: Math.round(Math.max(128, H * 0.125)) - 8,
        width: iw + 16,
        height: ih + 70,
      };
    },
  },
  { name: 'standee-backs', q: 'cp=combat&yaw=180' },
  { name: 'overview', q: 'cp=start&dist=118&tilt=0.95' },
];

const browser = await chromium.launch({
  channel: 'chrome',
  headless: !process.env.HEADED,
  args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'],
});
const errors = [];

/** Открыть страницу; ошибки консоли пишутся в `sink` (у неудачной попытки — выбрасываются). */
async function open(q, dsf = 1, sink = errors) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dsf });
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') sink.push(`[${q}] ${m.text()}`);
  });
  page.on('pageerror', (e) => sink.push(`[${q}] pageerror ${e.message}`));
  // Перезагрузка dev-сервером (HMR от правок соседних пакетов) — признак неудачной попытки.
  let loads = 0;
  page.on('load', () => loads++);
  page.reloaded = () => loads > 1;
  await page.goto(`${BASE}/?${q}&shot=1`);
  await page.waitForFunction(() => window.__s5?.ready?.(), null, { timeout: 60000 });
  return { ctx, page };
}

/** До трёх попыток: dev-сервер может перезагрузить страницу посреди кадра. */
async function attempt(label, fn) {
  for (let k = 1; ; k++) {
    const sink = [];
    try {
      const out = await fn(sink);
      errors.push(...sink);
      return out;
    } catch (e) {
      if (k >= 3) throw e;
      console.warn(`  ${label}: попытка ${k} не удалась (${String(e.message ?? e).split('\n')[0]}), повтор`);
    }
  }
}

if (args.includes('--fps')) {
  const rows = [];
  // --dpr=2 — как на Retina (рендерер ограничивает pixelRatio до 1,5 при quality=high).
  const dpr = Number(args.find((a) => a.startsWith('--dpr='))?.slice(6) ?? 1);
  for (const cp of ['start', 'dialogue', 'roll', 'combat', 'aoe', 'inventory', 'end']) {
    const r = await attempt(cp, async (sink) => {
      const { ctx, page } = await open(`cp=${cp}&ui=1`, dpr, sink);
      try {
        await page.waitForTimeout(1500);
        const res = await page.evaluate(async () => {
          const s5 = window.__s5;
          const gpu = (() => {
            const gl = s5.renderer.three.renderer.getContext();
            const ext = gl.getExtension('WEBGL_debug_renderer_info');
            return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'n/a';
          })();
          // 4 с: кадры по rAF (честная частота), плюс замер во время броска костей.
          const measure = (ms) =>
            new Promise((res) => {
              const t = [];
              const step = (now) => {
                t.push(now);
                if (now - t[0] < ms) requestAnimationFrame(step);
                else {
                  const d = t.slice(1).map((v, i) => v - t[i]);
                  d.sort((a, b) => a - b);
                  res({ fps: (d.length * 1000) / (t[t.length - 1] - t[0]), p95: d[Math.floor(d.length * 0.95)] });
                }
              };
              requestAnimationFrame(step);
            });
          const idle = await measure(4000);
          void s5.rollTest();
          const dice = await measure(2500);
          const i = s5.renderer.three.renderer.info;
          const st = s5.stats();
          return {
            gpu,
            size: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
            idleFps: +idle.fps.toFixed(1),
            idleP95ms: +idle.p95.toFixed(1),
            diceFps: +dice.fps.toFixed(1),
            diceP95ms: +dice.p95.toFixed(1),
            calls: st.calls,
            triangles: st.triangles,
            geometries: i.memory.geometries,
            textures: i.memory.textures,
            programs: i.programs.length,
          };
        });
        if (page.reloaded()) throw new Error('page reloaded');
        return res;
      } finally {
        await ctx.close();
      }
    });
    rows.push({ cp, ...r });
    console.log(JSON.stringify({ cp, ...r }));
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, dpr === 1 ? 'fps.json' : `fps-dpr${dpr}.json`), `${JSON.stringify(rows, null, 2)}\n`);
} else {
  mkdirSync(OUT, { recursive: true });
  for (const s of SHOTS) {
    if (only && !only.includes(s.name)) continue;
    await attempt(s.name, async (sink) => {
      const { ctx, page } = await open(s.q, s.dsf ?? 1, sink);
      try {
        await page.waitForTimeout(s.act ? 600 : 1800);
        if (s.act) await s.act(page);
        const st = await page.evaluate(() => window.__s5.stats());
        if (page.reloaded()) throw new Error('page reloaded');
        await page.screenshot({
          path: resolve(OUT, `${s.name}.jpg`),
          type: 'jpeg',
          quality: s.clip ? 92 : 86,
          ...(s.clip ? { clip: s.clip() } : {}),
        });
        console.log(`${s.name}.jpg  fps ${st.fps.toFixed(0)} · calls ${st.calls} · tris ${st.triangles}`);
      } finally {
        await ctx.close();
      }
    });
  }
}
await browser.close();
if (errors.length) {
  console.error(`console errors (${errors.length}):\n${errors.slice(0, 20).join('\n')}`);
  process.exitCode = 1;
}
