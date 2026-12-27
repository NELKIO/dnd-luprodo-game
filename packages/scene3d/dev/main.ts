/**
 * Dev-страница scene3d: настоящая `createScene3D` на MockSession (контрольные точки B0).
 *
 * URL: `?cp=start|dialogue|roll|combat|aoe|inventory|end&mode=pbr|toon|flat`
 * `&decor=<плотность>` · `&quality=high|low` · `&cam=orbit|tactical` · `&focus=x,z` · `&yaw=<град>` · `&zoom=<шаги>`
 * `&hover=x,z|entity:<id>` — навести курсор через `pick` · `&play=<n>` — проиграть n шагов записи (`send` → подача)
 * `&clean=1` — без HUD · `&post=0` — без постобработки · `&hl=0` — без контуров подсветки · `&msaa=<n>`
 * `&adaptive=0|<dpr>` — адаптивное разрешение выкл./закрепить DPR · `&ih=<px>` — внутренняя высота (пиксельный стиль)
 * `&rig=iso` — ортографическая изометрия (`createIsoFixedRig`, шаги 90°, снап к пикселям при `ih`).
 * `&s4=1&stage=spire:7` or `&stage=floodedArchive` — fixed combat roster. `&splitSkins=1` for the unbatched control.
 */
import {
  CHECKPOINT_IDS,
  type CheckpointId,
  createMockSession,
  createSession,
  generateSpireMap,
  loadFixture,
} from '@luprodo/game';
import { createIsoFixedRig, createTacticalRig } from '@luprodo/render-core';
import { compileMap, groundHeightAt, type Vec3 } from '@luprodo/rules';
import { atlasAverages, createScene3D, type Scene3DOptions } from '../src/index';

const q = new URLSearchParams(location.search);
const cpParam = q.get('cp') ?? 'combat';
const cp: CheckpointId = (CHECKPOINT_IDS as readonly string[]).includes(cpParam) ? (cpParam as CheckpointId) : 'combat';
const mode = (['pbr', 'toon', 'flat'].includes(q.get('mode') ?? '') ? q.get('mode') : 'pbr') as 'pbr' | 'toon' | 'flat';
if (q.get('clean') === '1') document.body.classList.add('clean');

// Benchmark different sets with exactly the same mock combat roster and camera.
const session = createMockSession(cp);
const stage = q.get('stage');
if (stage) {
  const base = createSession({ checkpoint: 'combat', autoAi: false });
  const def = stage.startsWith('spire:')
    ? generateSpireMap('1', Number(stage.slice(6)), base.content)
    : base.content.maps[stage];
  base.dispose();
  if (!def) throw new Error(`Unknown stage: ${stage}`);
  Object.assign(session, { map: compileMap(def), content: base.content });
  const state = { ...structuredClone(session.getState()), mapId: def.id };
  if (state.combat && def.field)
    state.combat.field = {
      weather: stage === 'eclipseForge' ? 'eclipse' : stage === 'skyOrrery' ? 'storm' : 'rain',
      warnings: [],
      usedRound: {},
      last20: 0,
    };
  session.getState = () => state;
}
const map = session.map;
const container = document.getElementById('view') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;
const ih = Number(q.get('ih') ?? 0);
const opts: Scene3DOptions = {
  materialMode: mode,
  decorDensity: Number(q.get('decor') ?? 1),
  postprocess: q.get('post') !== '0',
  followTurns: q.get('follow') !== '0',
  highlightOutline: q.get('hl') !== '0',
};
if (q.get('msaa') !== null) opts.multisampling = Number(q.get('msaa'));
if (q.get('adaptive') === '0') opts.adaptiveResolution = false;
if (ih > 0) opts.internalHeight = ih;
if (q.get('rig') === 'iso')
  opts.cameraRigs = (ctx, env) => ({
    free: createIsoFixedRig(ctx, {
      angleDeg: 30,
      zoomRange: [5, 16],
      initialZoom: 9,
      rotateStepDeg: 90,
      ...(ih > 0 ? { snapPixels: ih } : {}),
      bounds: env.bounds,
      heightAt: env.heightAt,
    }),
    tactical: createTacticalRig(ctx, { bounds: env.bounds, heightAt: env.heightAt, terrainAt: env.terrainAt }),
  });
const context = {
  container,
  session,
  assetsBase: '/assets',
  quality: q.get('quality') === 'low' ? ('low' as const) : ('high' as const),
};
// Dev-only runtime import: S4 depends on scene3d, never the other way round.
const skinPath: string = '/s4-dev';
const skin = q.has('s4') ? (await import(/* @vite-ignore */ skinPath)).createS4Renderer(context) : null;
const scene: ReturnType<typeof createScene3D> = skin?.scene3d ?? createScene3D(context, opts);
const pin = Number(q.get('adaptive'));
if (pin > 0) scene.resolution?.pin(pin);
const errors: string[] = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));
const t0 = performance.now();
await (skin ?? scene).init();
if (q.has('splitSkins')) {
  const { setSkinBatch } = await import('../src/characters/skinBatch');
  for (const id of Object.keys(session.getState().entities)) {
    const view = scene.entity(id);
    if (view) setSkinBatch(view.model, false);
  }
}
const initMs = performance.now() - t0;
session.presentation.attach(scene);

const parseXZ = (s: string | null): Vec3 | undefined => {
  const m = s?.split(',').map(Number);
  return m && m.length === 2 && m.every(Number.isFinite)
    ? { x: m[0] as number, y: groundHeightAt(map, m[0] as number, m[1] as number), z: m[1] as number }
    : undefined;
};

// ─── Камера из URL ───────────────────────────────────────────────────────────
const ctl = scene.controller;
if (ctl) {
  if (q.get('cam') === 'tactical') ctl.setMode('tactical');
  const focus = parseXZ(q.get('focus'));
  const yaw = q.get('yaw');
  if (focus || yaw) {
    const view = ctl.rig.getView();
    ctl.rig.setView(
      { target: focus ?? view.target, yaw: yaw !== null ? (Number(yaw) * Math.PI) / 180 : view.yaw },
      { instant: true },
    );
  }
  const zoom = Number(q.get('zoom') ?? 0);
  if (zoom) ctl.zoom(zoom);
}

// ─── Ввод ────────────────────────────────────────────────────────────────────
const local = (e: MouseEvent) => {
  const r = scene.three.canvas.getBoundingClientRect();
  return scene.pick(e.clientX - r.left, e.clientY - r.top);
};
scene.three.canvas.addEventListener('pointermove', (e) => session.input.pointerMove(local(e)));
scene.three.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.button !== 2) return;
  session.input.pointerDown(local(e), e.button === 0 ? 'left' : 'right', { shift: e.shiftKey, ctrl: e.ctrlKey });
});
scene.three.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
session.input.subscribe((s) => scene.setOverlay(s.overlay));
scene.setOverlay(session.input.snapshot().overlay);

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
  else if (e.code === 'Escape' || e.code === 'Space' || e.code.startsWith('Digit')) session.input.key(e.code);
});

let frames = 0;
let playing = false;
async function playAll(n = script.length) {
  playing = true;
  for (let i = 0; i < n; i++) if (!(await step())) break;
  playing = false;
}

// ─── HUD и автоматизация ─────────────────────────────────────────────────────
const fpsSamples: number[] = [];
let lastT = performance.now();
function tick() {
  frames++;
  const now = performance.now();
  fpsSamples.push(now - lastT);
  if (fpsSamples.length > 600) fpsSamples.shift();
  lastT = now;
  if (frames === 4) {
    const hv = q.get('hover');
    if (hv?.startsWith('entity:')) {
      const p = session.live.get(hv.slice(7))?.pos;
      if (p) {
        const s = scene.worldToScreen({ x: p.x, y: p.y + 1, z: p.z });
        session.input.pointerMove(scene.pick(s.x, s.y));
      }
    } else {
      const p = parseXZ(hv);
      if (p) {
        const s = scene.worldToScreen(p);
        session.input.pointerMove(scene.pick(s.x, s.y));
      }
    }
    const n = Number(q.get('play') ?? 0);
    if (n > 0) void playAll(n);
  }
  if (frames % 20 === 0) {
    const st = scene.stats;
    hud.textContent =
      `cp ${cp} · mode ${mode} · init ${initMs.toFixed(0)} ms\n` +
      `fps ${st.fps.toFixed(0)} · ${st.frameMs.toFixed(1)} ms · calls ${st.calls} · tris ${(st.triangles / 1000).toFixed(0)}k · particles ${st.particles} · dpr ${scene.three.size.pixelRatio.toFixed(3)}\n` +
      `step ${cursor}/${script.length}${playing ? ' ▶' : ''} · N — next step · O — tactical`;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/** Средний FPS по последним `n` кадрам (по интервалам rAF). */
function avgFps(n = 300): number {
  const s = fpsSamples.slice(-n);
  return s.length ? 1000 / (s.reduce((a, b) => a + b, 0) / s.length) : 0;
}

Object.assign(window, {
  __s3d: {
    scene,
    dispose: () => (skin ?? scene).dispose(),
    session,
    map,
    errors,
    initMs,
    frames: () => frames,
    step,
    playAll,
    playing: () => playing,
    avgFps,
    info: () => ({
      ...scene.stats,
      programs: scene.three.renderer.info.programs?.length ?? 0,
      geometries: scene.three.renderer.info.memory.geometries,
      textures: scene.three.renderer.info.memory.textures,
    }),
  },
});

// Отладка атласов: средние цвета ячеек по модели (`__s3d.atlas('kaykit-adventurers/characters/Rogue')`).
Object.assign((window as unknown as { __s3d: Record<string, unknown> }).__s3d, {
  atlas(key: string) {
    const m = scene.assets?.get(key);
    let tex: import('three').Texture | null = null;
    m?.scene.traverse((o) => {
      const mm = (o as import('three').Mesh).material as import('three').MeshStandardMaterial | undefined;
      if (!tex && mm?.map) tex = mm.map;
    });
    return tex ? atlasAverages(tex) : null;
  },
});
