/**
 * Dev-страница S2 «Стилизованное 3D» на MockSession: настоящий рендер скина (`createS2Renderer`), ввод →
 * `session.input`, подача событий → `renderer.present`, по желанию — `GameUI` в раскладке bg3 с темой скина.
 *
 * URL: `?cp=start|dialogue|roll|combat|aoe|inventory|end` · `&ui=1` — HUD (GameUI) · `&lang=en` · `&q=low`
 * `&cam=tactical` · `&focus=x,z` · `&yaw=<град>` · `&zoom=<шаги>` · `&hover=entity:<id>|x,z`
 * `&play=N` — проиграть N записанных шагов · `&follow=0` · `&clean=1` — без dev-HUD
 * `&off=ssao,fog,bloom,grade,grain,palette,shafts,particles` — выключить приёмы (сравнение «до/после»)
 * `&shadows=pcss|vsm|pcf`.
 * Клавиши: N — следующий шаг записи, O — тактика, Q/E, WASD, колесо, средняя кнопка — камера.
 */
import { CHECKPOINT_IDS, type CheckpointId, createMockSession, loadFixture } from '@luprodo/game';
import { groundHeightAt, type Vec3 } from '@luprodo/rules';
import { createS2Renderer, type S2Settings, type SoftShadowMode } from '../src/index';

const q = new URLSearchParams(location.search);
const cpParam = q.get('cp') ?? 'combat';
const cp: CheckpointId = (CHECKPOINT_IDS as readonly string[]).includes(cpParam) ? (cpParam as CheckpointId) : 'combat';
if (q.get('clean') === '1') document.body.classList.add('clean');
const withUi = q.get('ui') === '1';

const off = new Set((q.get('off') ?? '').split(',').filter(Boolean));
const patch: Partial<S2Settings> = {};
if (off.has('ssao')) patch.ssao = false;
if (off.has('fog')) patch.fog = false;
if (off.has('bloom')) patch.bloom = false;
if (off.has('grade')) patch.grade = false;
if (off.has('grain')) patch.grain = 0;
if (off.has('palette')) patch.palette = false;
if (off.has('shafts')) patch.shafts = false;
if (off.has('particles')) patch.particles = 0;
const tm = q.get('tm');
if (tm === 'agx' || tm === 'aces' || tm === 'neutral') patch.toneMapping = tm;
if (q.get('fogd')) patch.fogDensity = Number(q.get('fogd'));
const sh = q.get('shadows');
if (sh === 'pcss' || sh === 'vsm' || sh === 'pcf') patch.softShadows = sh as SoftShadowMode;

const session = createMockSession(cp);
const map = session.map;
const view = document.getElementById('view') as HTMLElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;
view.dataset.lpWorld = '';

const renderer = createS2Renderer(
  { container: view, session, assetsBase: '/assets', quality: q.get('q') === 'low' ? 'low' : 'high' },
  { settings: patch, followTurns: q.get('follow') !== '0' },
);
const errors: string[] = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));
const t0 = performance.now();
await renderer.init();
const initMs = performance.now() - t0;
session.presentation.attach(renderer);

// ─── Отладка буферов: `&debug=normals|ao` — нормали из глубины или буфер AO поверх кадра ─────────────
const dbg = q.get('debug');
if (dbg === 'normals' || dbg === 'ao') {
  const pp = await import('postprocessing');
  const post = renderer.post;
  const tex = dbg === 'normals' ? post?.normalPass?.texture : post?.ssao?.renderTarget.texture;
  if (tex && renderer.scene3d.composer) {
    const fx = new pp.TextureEffect({ texture: tex, blendFunction: pp.BlendFunction.SRC });
    renderer.scene3d.composer.addPass(new pp.EffectPass(renderer.scene3d.three.camera, fx));
  }
}

// ─── Тема и UI ───────────────────────────────────────────────────────────────
if (withUi) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../src/theme.css', import.meta.url).href;
  document.head.append(link);
  const [{ createElement }, { createRoot }, ui] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('@luprodo/ui'),
  ]);
  createRoot(uiRoot).render(
    createElement(ui.GameUI, {
      session,
      layout: 'bg3',
      worldToScreen: (p: Vec3) => renderer.worldToScreen(p),
      assetsBase: '/assets',
      settings: { lang: q.get('lang') === 'en' ? 'en' : 'ru' },
    }),
  );
}

const parseXZ = (s: string | null): Vec3 | undefined => {
  const m = s?.split(',').map(Number);
  return m && m.length === 2 && m.every(Number.isFinite)
    ? { x: m[0] as number, y: groundHeightAt(map, m[0] as number, m[1] as number), z: m[1] as number }
    : undefined;
};

// ─── Камера из URL ───────────────────────────────────────────────────────────
const ctl = renderer.scene3d.controller;
if (ctl) {
  if (q.get('cam') === 'tactical') ctl.setMode('tactical');
  const focus = parseXZ(q.get('focus'));
  const yaw = q.get('yaw');
  if (focus || yaw) {
    const v = ctl.rig.getView();
    ctl.rig.setView(
      { target: focus ?? v.target, yaw: yaw !== null ? (Number(yaw) * Math.PI) / 180 : v.yaw },
      { instant: true },
    );
  }
  const zoom = Number(q.get('zoom') ?? 0);
  if (zoom) ctl.zoom(zoom);
}

// ─── Ввод ────────────────────────────────────────────────────────────────────
const canvas = renderer.scene3d.three.canvas;
const local = (e: MouseEvent) => {
  const r = canvas.getBoundingClientRect();
  return renderer.pick(e.clientX - r.left, e.clientY - r.top);
};
canvas.addEventListener('pointermove', (e) => session.input.pointerMove(local(e)));
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.button !== 2) return;
  session.input.pointerDown(local(e), e.button === 0 ? 'left' : 'right', { shift: e.shiftKey, ctrl: e.ctrlKey });
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
session.input.subscribe((s) => renderer.setOverlay(s.overlay));
renderer.setOverlay(session.input.snapshot().overlay);

// ─── Запись контрольной точки ────────────────────────────────────────────────
const script = loadFixture(cp).script;
let cursor = 0;
async function step(): Promise<boolean> {
  const s = script[cursor];
  if (!s) return false;
  cursor++;
  const r = session.send(s.cmd);
  if (!r.ok) errors.push(`send failed: ${JSON.stringify(r.reasons)}`);
  await session.presentation.idle();
  return true;
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyN') void step();
  else if (!withUi && (e.code === 'Escape' || e.code === 'Space' || e.code.startsWith('Digit')))
    session.input.key(e.code);
});
let playing = false;
async function playAll(n = script.length) {
  playing = true;
  for (let i = 0; i < n; i++) if (!(await step())) break;
  playing = false;
}

// ─── HUD и автоматизация ─────────────────────────────────────────────────────
const fpsSamples: number[] = [];
let lastT = performance.now();
let frames = 0;
function tick() {
  frames++;
  const now = performance.now();
  fpsSamples.push(now - lastT);
  if (fpsSamples.length > 600) fpsSamples.shift();
  lastT = now;
  if (frames === 4) {
    const hv = q.get('hover');
    const p = hv?.startsWith('entity:') ? session.live.get(hv.slice(7))?.pos : parseXZ(hv);
    if (p) {
      const s = renderer.worldToScreen({ x: p.x, y: p.y + (hv?.startsWith('entity:') ? 1 : 0), z: p.z });
      session.input.pointerMove(renderer.pick(s.x, s.y));
    }
    const n = Number(q.get('play') ?? 0);
    if (n > 0) void playAll(n);
  }
  if (frames % 20 === 0) {
    const st = renderer.scene3d.stats;
    hud.textContent =
      `S2 stylized · cp ${cp} · init ${initMs.toFixed(0)} ms · ${renderer.settings.softShadows}\n` +
      `fps ${st.fps.toFixed(0)} · ${st.frameMs.toFixed(1)} ms · calls ${st.calls} · tris ${(st.triangles / 1000).toFixed(0)}k · particles ${st.particles}\n` +
      `step ${cursor}/${script.length}${playing ? ' ▶' : ''} · N — next step · O — tactical`;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/** Средний FPS по последним `n` кадрам (интервалы rAF). */
function avgFps(n = 300): number {
  const s = fpsSamples.slice(-n);
  return s.length ? 1000 / (s.reduce((a, b) => a + b, 0) / s.length) : 0;
}

Object.assign(window, {
  __s2: {
    renderer,
    session,
    map,
    errors,
    initMs,
    frames: () => frames,
    step,
    playAll,
    playing: () => playing,
    avgFps,
    info: () => {
      const r = renderer.scene3d.three.renderer;
      return {
        ...renderer.scene3d.stats,
        programs: r.info.programs?.length ?? 0,
        geometries: r.info.memory.geometries,
        textures: r.info.memory.textures,
        pixelRatio: r.getPixelRatio(),
      };
    },
  },
});
