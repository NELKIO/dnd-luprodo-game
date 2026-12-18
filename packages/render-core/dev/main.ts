/**
 * Dev-страница render-core: карта `trialCourtyard` из MockSession простыми блоками (точный heightfield), существа —
 * цилиндры, пропы — боксы пикинга; камеры, пикинг и оверлеи — настоящие из `src/`. Визуальная проверка — B4.
 *
 * URL: `?cp=combat|aoe|…&style=painted|stylized|manhwa|pixel|tabletop&cam=orbit|tactical|iso30|iso35|tabletop`
 * `&hover=x,z` или `&hover=entity:<id>` — навести курсор (через настоящий `pickMap`); `&focus=x,z`; `&yaw=<град>`;
 * `&aoe=<форма>:x,z,размер[,dx,dz]` — подменить AoE в оверлее (проверка декали на рельефе);
 * `&pattern=hatch|halftone` — узор заливки AoE; `&blend=additive|multiply` — смешивание оверлеев.
 * Клавиши: Q/E, WASD, колесо, средняя кнопка — камера; O — тактический вид; P — следующий стиль оверлеев.
 */
import type { HoverInfoVM, InputSnapshot, OverlayState, PickResult } from '@luprodo/game';
import { CHECKPOINT_IDS, type CheckpointId, createMockSession } from '@luprodo/game';
import { groundHeightAt, type Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import {
  boundsFromMap,
  type CameraRig,
  createCameraController,
  createIsoFixedRig,
  createLoop,
  createOrbitRig,
  createOverlayLayer,
  createSurfaceGeometry,
  createTabletopRig,
  createTacticalRig,
  createThreeContext,
  mapHeightSamplers,
  mergeOverlayStyle,
  OVERLAY_STYLES,
  type OverlayHints,
  type OverlayPreset,
  type OverlayStyle,
  pickMap,
  propPickBoxes,
  worldToScreen,
} from '../src/index';

const q = new URLSearchParams(location.search);
const cpParam = q.get('cp') ?? 'combat';
const cp: CheckpointId = (CHECKPOINT_IDS as readonly string[]).includes(cpParam) ? (cpParam as CheckpointId) : 'combat';
const presets = Object.keys(OVERLAY_STYLES) as OverlayPreset[];
let preset: OverlayPreset = presets.includes(q.get('style') as OverlayPreset)
  ? (q.get('style') as OverlayPreset)
  : 'stylized';
const camKind = q.get('cam') ?? 'orbit';

const session = createMockSession(cp);
const map = session.map;
const container = document.getElementById('view') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;
const ctx = createThreeContext(container, { antialias: true });
ctx.scene.background = new THREE.Color('#1b1a17');

// ─── Свет ────────────────────────────────────────────────────────────────────
ctx.scene.add(new THREE.HemisphereLight('#fff1dc', '#3b3329', 1.6));
const sun = new THREE.DirectionalLight('#ffd7a3', 2.4);
const sd = map.def.lighting.sunDir ?? { x: -0.5, y: 0.8, z: -0.3 };
sun.position.set(16 + sd.x * 40, 12 + sd.y * 40, 16 + sd.z * 40);
sun.target.position.set(16, 0, 16);
ctx.scene.add(sun, sun.target);

// ─── Карта: верх клеток (та же поверхность, что у декалей) + столбцы под поднятыми клетками ──────────────
const C = {
  floor: new THREE.Color('#8f846c'),
  raised: new THREE.Color('#a99b7b'),
  ramp: new THREE.Color('#c4b28c'),
  wall: new THREE.Color('#6b6054'),
  blocked: new THREE.Color('#7d6d55'),
};
const terrain = createSurfaceGeometry(map);
const tpos = terrain.getAttribute('position') as THREE.BufferAttribute;
const tcol = new Float32Array(tpos.count * 3);
const cells = map.cols * map.rows;
const columns = new THREE.InstancedMesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ roughness: 0.95 }),
  cells,
);
let ncol = 0;
const m4 = new THREE.Matrix4();
for (let i = 0; i < cells; i++) {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  for (let k = 0; k < 4; k++) {
    const y = tpos.getY(i * 4 + k);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  const h = map.height[i] as number;
  const walk = map.walkable[i] === 1;
  const col = hi - lo > 1e-3 ? C.ramp : walk ? (h > 0.05 ? C.raised : C.floor) : h > 0.6 ? C.wall : C.blocked;
  for (let k = 0; k < 4; k++) col.toArray(tcol, (i * 4 + k) * 3);
  if (lo > 0.02) {
    const c = i % map.cols;
    const r = Math.floor(i / map.cols);
    // Верх столбца чуть ниже поверхности — без z-fighting с квадами верха.
    const top = lo - 0.02;
    m4.makeScale(0.5, top + 0.3, 0.5).setPosition((c + 0.5) * 0.5, (top - 0.3) / 2, (r + 0.5) * 0.5);
    columns.setMatrixAt(ncol, m4);
    columns.setColorAt(ncol, col.clone().multiplyScalar(0.8));
    ncol++;
  }
}
columns.count = ncol;
terrain.setAttribute('color', new THREE.BufferAttribute(tcol, 3));
terrain.computeVertexNormals();
ctx.scene.add(new THREE.Mesh(terrain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })), columns);

// ─── Пропы (боксы пикинга) и существа (цилиндры = коллайдеры) ────────────────
const propMat = new THREE.MeshStandardMaterial({ color: '#7a4f2a', roughness: 0.8 });
for (const b of propPickBoxes(map)) {
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), propMat);
  box.scale.set(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
  box.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
  ctx.scene.add(box);
}
const FACTION = { party: '#4c8dff', hostile: '#d9483b', neutral: '#e0b43c' } as const;
const colliders = new Map<string, THREE.Object3D>();
const body = new THREE.CylinderGeometry(0.32, 0.36, 1.7, 16);
const nose = new THREE.BoxGeometry(0.14, 0.14, 0.35);
for (const e of Object.values(session.getState().entities)) {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: FACTION[e.faction], roughness: 0.6 });
  const b = new THREE.Mesh(body, mat);
  b.position.y = 0.85;
  const n = new THREE.Mesh(nose, mat);
  n.position.set(0, 1.4, 0.4);
  root.add(b, n);
  root.name = `entity:${e.id}`;
  ctx.scene.add(root);
  colliders.set(e.id, root);
}

// ─── Камеры ──────────────────────────────────────────────────────────────────
const bounds = boundsFromMap(map, 2);
const { heightAt, terrainAt } = mapHeightSamplers(map);
const yaw = Number(q.get('yaw') ?? 0) * (Math.PI / 180);
let free: CameraRig;
if (camKind === 'iso30' || camKind === 'iso35')
  free = createIsoFixedRig(ctx, {
    angleDeg: camKind === 'iso30' ? 30 : 35.264,
    zoomRange: [5, 18],
    initialZoom: 9,
    bounds,
    yaw: Math.PI / 4 + yaw,
  });
else if (camKind === 'tabletop') free = createTabletopRig(ctx, { bounds, yaw, initialDist: 48 });
else
  free = createOrbitRig(ctx, {
    minDist: 5,
    maxDist: 32,
    minPolar: 0.5,
    maxPolar: 1.2,
    initialDist: 17,
    yaw,
    bounds,
    heightAt,
    terrainAt,
  });
const tactical = createTacticalRig(ctx, { bounds, heightAt, terrainAt });
const ctl = createCameraController(ctx, {
  free,
  tactical,
  resolveEntity: (id) => session.live.get(id)?.pos,
});
const parseXZ = (s: string | null): Vec3 | undefined => {
  const m = s?.split(',').map(Number);
  return m && m.length === 2 && m.every(Number.isFinite)
    ? { x: m[0] as number, y: groundHeightAt(map, m[0] as number, m[1] as number), z: m[1] as number }
    : undefined;
};
const actor = session.input.actor;
const focus = parseXZ(q.get('focus')) ?? (actor ? session.live.get(actor)?.pos : undefined) ?? { x: 16, y: 0, z: 16 };
ctl.focus({ point: focus }, { instant: true });
if (camKind === 'tactical') ctl.setMode('tactical');
ctl.attach(ctx.canvas);

// ─── Оверлей ─────────────────────────────────────────────────────────────────
const pattern = q.get('pattern');
const blend = q.get('blend');
/** Пресет с правками из URL (`pattern`, `blend`). */
const styleOf = (p: OverlayPreset): OverlayStyle =>
  mergeOverlayStyle(OVERLAY_STYLES[p], {
    ...(pattern === 'hatch' || pattern === 'halftone'
      ? { aoe: { pattern: { kind: pattern }, fillOpacity: 0.55 } }
      : {}),
    ...(blend === 'additive' || blend === 'multiply' ? { blending: blend } : {}),
  });
const layer = createOverlayLayer(ctx, map, styleOf(preset), {
  resolveEntity: (id) => {
    const p = session.live.get(id);
    return p ? { pos: p.pos, radius: 0.38 } : undefined;
  },
});
function hintsFrom(h: HoverInfoVM | null): OverlayHints {
  if (!h) return {};
  const out: OverlayHints = {};
  if (h.path && !h.path.reachable && h.path.cost > 0)
    out.reachLength = ((h.path.cost + h.path.remaining) * h.path.length) / h.path.cost;
  const at = h.target.entity ? session.live.get(h.target.entity)?.pos : undefined;
  if (at && h.cover !== 'none') out.cover = { at, level: h.cover };
  if (at && h.highGround) out.highGround = { at };
  return out;
}
function aoeFromParam(): OverlayState['aoe'] {
  const m = /^(\w+):([\d.,-]+)$/.exec(q.get('aoe') ?? '');
  if (!m) return undefined;
  const [x, z, size, dx, dz] = (m[2] as string).split(',').map(Number) as number[];
  const origin = { x: x as number, y: groundHeightAt(map, x as number, z as number), z: z as number };
  return {
    shape: m[1] as NonNullable<OverlayState['aoe']>['shape'],
    origin,
    ...(dx !== undefined ? { dir: { x: dx, y: 0, z: dz ?? 0 } } : {}),
    size: size as number,
    valid: true,
    affected: [],
  };
}
const forcedAoe = aoeFromParam();
const applyInput = (s: InputSnapshot) => {
  layer.set(forcedAoe ? { ...s.overlay, aoe: forcedAoe } : s.overlay, hintsFrom(session.vm.hoverInfo()));
};
session.input.subscribe(applyInput);
applyInput(session.input.snapshot());

// ─── Ввод ────────────────────────────────────────────────────────────────────
const pickAt = (x: number, y: number): PickResult => pickMap(ctx, map, x, y, colliders);
const local = (e: MouseEvent) => {
  const r = ctx.canvas.getBoundingClientRect();
  return pickAt(e.clientX - r.left, e.clientY - r.top);
};
ctx.canvas.addEventListener('pointermove', (e) => session.input.pointerMove(local(e)));
ctx.canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.button !== 2) return;
  session.input.pointerDown(local(e), e.button === 0 ? 'left' : 'right', { shift: e.shiftKey, ctrl: e.ctrlKey });
});
ctx.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyP') {
    preset = presets[(presets.indexOf(preset) + 1) % presets.length] as OverlayPreset;
    layer.setStyle(styleOf(preset));
  } else if (e.code === 'Escape') session.input.key('Escape');
});

/** Навести курсор на мировую точку через настоящую цепочку worldToScreen → pickMap → input. */
function hoverWorld(p: Vec3): PickResult {
  const s = worldToScreen(ctx.camera, ctx.size, p);
  const pick = pickAt(s.x, s.y);
  session.input.pointerMove(pick);
  return pick;
}

// ─── Цикл ────────────────────────────────────────────────────────────────────
let frames = 0;
const loop = createLoop({
  frame(dt) {
    session.live.tick();
    for (const [id, obj] of colliders) {
      const p = session.live.get(id);
      if (!p) continue;
      obj.position.set(p.pos.x, p.pos.y, p.pos.z);
      obj.rotation.y = p.facing;
    }
    ctl.update(dt);
    layer.update(dt);
    ctx.render();
    frames++;
    if (frames === 3) {
      const hv = q.get('hover');
      if (hv?.startsWith('entity:')) {
        const pos = session.live.get(hv.slice(7))?.pos;
        if (pos) hoverWorld({ x: pos.x, y: pos.y + 1, z: pos.z });
      } else {
        const p = parseXZ(hv);
        if (p) hoverWorld(p);
      }
    }
    if (frames % 15 === 0) {
      const info = ctx.renderer.info.render;
      hud.textContent =
        `cp ${cp} · overlay ${preset} · cam ${ctl.rig.kind} (${ctl.mode})\n` +
        `fps ${loop.stats.fps.toFixed(0)} · calls ${info.calls} · tris ${info.triangles}\n` +
        'Q/E MMB wheel WASD · O tactical · P style';
    }
  },
});
loop.start();

Object.assign(window, { __rc: { ctx, ctl, session, layer, loop, map, pickAt, hoverWorld, frames: () => frames } });
