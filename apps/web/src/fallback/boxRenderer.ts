/**
 * Запасной рендер хаба: карта простыми блоками по точному heightfield (как dev-страница render-core), существа —
 * цилиндры (они же коллайдеры пикинга), пропы — боксы пикинга. Камеры, пикинг, оверлеи и цикл — настоящие из
 * `@luprodo/render-core`, поэтому срез полностью играется, пока скин в работе.
 *
 * Для каждого стиля свой «вид»: камера (изометрия 30° у S1, орбита у S2/S3, изометрия 35° со снапом у S4, стол у S5),
 * пресет оверлеев и палитра блоков. Рендер не меняет `GameState`: только `session.live`, `session.vm`, `session.getState`.
 */
import type { GameSession, HoverInfoVM, OverlayState } from '@luprodo/game';
import {
  boundsFromMap,
  type CameraController,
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
  OVERLAY_STYLES,
  type OverlayHints,
  type OverlayPreset,
  pickMap,
  propPickBoxes,
  type Renderer,
  type RendererContext,
  type RenderLoop,
  type SkinId,
  type SkinModule,
  type ThreeCtx,
  type UiLayoutId,
  worldToScreen,
} from '@luprodo/render-core';
import type { Creature, EntityId, GameEvent, GameState, Size, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';

export type BoxCamera = 'iso30' | 'iso35' | 'orbit' | 'tabletop';

/** Вид запасного рендера для стиля. Цвета — палитра блоков сцены (не UI). */
export interface BoxLook {
  camera: BoxCamera;
  overlay: OverlayPreset;
  background: string;
  floor: string;
  raised: string;
  ramp: string;
  wall: string;
  blocked: string;
  prop: string;
  faction: Record<Creature['faction'], string>;
  light: { sky: string; ground: string; hemi: number; sun: string; sunIntensity: number };
  /** Снап камеры к пикселям кадра такой высоты (пиксельный стиль). */
  snapPixels?: number;
}

export interface RendererStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
}

/** Запасной рендер: `Renderer` + доступ к Three.js и счётчики для dev-оверлея. */
export interface BoxRenderer extends Renderer {
  readonly three: ThreeCtx;
  readonly stats: RendererStats;
  readonly loop: RenderLoop | null;
  readonly fallback: true;
}

const RADIUS: Record<Size, number> = {
  tiny: 0.22,
  small: 0.3,
  medium: 0.36,
  large: 0.7,
  huge: 1.1,
  gargantuan: 1.6,
};
const HEIGHT: Record<Size, number> = {
  tiny: 0.6,
  small: 1.15,
  medium: 1.7,
  large: 1.9,
  huge: 3,
  gargantuan: 4.5,
};
/** Сколько ждать «удара» в пакете без движения, мс: числа урона успевают всплыть синхронно с подачей. */
const BEAT_MS = 320;

function hintsFrom(session: GameSession, h: HoverInfoVM | null): OverlayHints {
  if (!h) return {};
  const out: OverlayHints = {};
  if (h.path && !h.path.reachable && h.path.cost > 0)
    out.reachLength = ((h.path.cost + h.path.remaining) * h.path.length) / h.path.cost;
  const at = h.target.entity ? session.live.get(h.target.entity)?.pos : undefined;
  if (at && h.cover !== 'none') out.cover = { at, level: h.cover };
  if (at && h.highGround) out.highGround = { at };
  return out;
}

/** Кого держать в кадре: в бою — всех живых, иначе — отряд. */
function framePoint(state: GameState, session: GameSession): Vec3 | undefined {
  const ids = Object.values(state.entities)
    .filter((e) => (state.mode === 'combat' ? e.life.state !== 'dead' : e.faction === 'party'))
    .map((e) => e.id);
  const pts = ids.map((id) => session.live.get(id)?.pos).filter((p): p is Vec3 => !!p);
  if (pts.length === 0) return undefined;
  const sum = pts.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y, z: a.z + p.z }), { x: 0, y: 0, z: 0 });
  return { x: sum.x / pts.length, y: sum.y / pts.length, z: sum.z / pts.length };
}

export function createBoxRenderer(rctx: RendererContext, look: BoxLook): BoxRenderer {
  const { session, container } = rctx;
  const map = session.map;
  const ctx = createThreeContext(container, {
    antialias: true,
    maxPixelRatio: rctx.quality === 'high' ? 2 : 1,
  });
  ctx.scene.background = new THREE.Color(look.background);
  if (look.snapPixels) ctx.canvas.style.imageRendering = 'pixelated';

  // ─── Свет ──────────────────────────────────────────────────────────────────
  ctx.scene.add(new THREE.HemisphereLight(look.light.sky, look.light.ground, look.light.hemi));
  const sun = new THREE.DirectionalLight(look.light.sun, look.light.sunIntensity);
  const sd = map.def.lighting.sunDir ?? { x: -0.5, y: 0.8, z: -0.3 };
  const mid = { x: map.def.size.w / 2, z: map.def.size.d / 2 };
  sun.position.set(mid.x + sd.x * 40, 12 + sd.y * 40, mid.z + sd.z * 40);
  sun.target.position.set(mid.x, 0, mid.z);
  ctx.scene.add(sun, sun.target);

  // ─── Карта: верх клеток (та же поверхность, что у декалей) + столбцы под поднятыми клетками ──────────────
  const C = {
    floor: new THREE.Color(look.floor),
    raised: new THREE.Color(look.raised),
    ramp: new THREE.Color(look.ramp),
    wall: new THREE.Color(look.wall),
    blocked: new THREE.Color(look.blocked),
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
  ctx.scene.add(
    new THREE.Mesh(terrain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
    columns,
  );

  // Пропы — боксы пикинга; открытые ворота и двери и разрушенные пропы не рисуются (по состоянию или `MapDef`).
  const propMat = new THREE.MeshStandardMaterial({ color: look.prop, roughness: 0.8 });
  const propBox = new THREE.BoxGeometry(1, 1, 1);
  const propMeshes = new Map<string, { mesh: THREE.Mesh; def: (typeof map.def.props)[number] | undefined }>();
  for (const b of propPickBoxes(map)) {
    const box = new THREE.Mesh(propBox, propMat);
    box.scale.set(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
    box.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
    ctx.scene.add(box);
    propMeshes.set(b.id, { mesh: box, def: map.def.props.find((p) => p.id === b.id) });
  }
  const PASSABLE = new Set(['gate', 'door']);
  function reconcileProps(state: GameState) {
    for (const [id, { mesh, def }] of propMeshes) {
      const st = state.props[id] ?? def?.state;
      mesh.visible = !st?.destroyed && !(st?.open && PASSABLE.has(def?.kind ?? ''));
    }
  }

  // ─── Существа: цилиндр + «нос» по направлению взгляда; корень стоит в ногах (коллайдер пикинга) ──────────
  const colliders = new Map<EntityId, THREE.Object3D>();
  const bodies = new Map<EntityId, { mat: THREE.MeshStandardMaterial; dead: boolean }>();
  const nose = new THREE.BoxGeometry(0.14, 0.14, 0.35);
  const bodyGeo = new Map<Size, THREE.CylinderGeometry>();
  const geoFor = (s: Size) => {
    let g = bodyGeo.get(s);
    if (!g) {
      g = new THREE.CylinderGeometry(RADIUS[s] * 0.9, RADIUS[s], HEIGHT[s], 16);
      bodyGeo.set(s, g);
    }
    return g;
  };
  const entityRoot = new THREE.Group();
  entityRoot.name = 'entities';
  ctx.scene.add(entityRoot);

  function addEntity(e: Creature) {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: look.faction[e.faction], roughness: 0.6 });
    const body = new THREE.Mesh(geoFor(e.size), mat);
    body.position.y = HEIGHT[e.size] / 2;
    const n = new THREE.Mesh(nose, mat);
    n.position.set(0, HEIGHT[e.size] * 0.82, RADIUS[e.size] + 0.05);
    root.add(body, n);
    root.name = `entity:${e.id}`;
    entityRoot.add(root);
    colliders.set(e.id, root);
    bodies.set(e.id, { mat, dead: false });
  }

  function reconcile(state: GameState) {
    reconcileProps(state);
    for (const [id, obj] of colliders) {
      if (state.entities[id]) continue;
      entityRoot.remove(obj);
      bodies.get(id)?.mat.dispose();
      colliders.delete(id);
      bodies.delete(id);
    }
    for (const e of Object.values(state.entities)) {
      if (!colliders.has(e.id)) addEntity(e);
      const b = bodies.get(e.id);
      const down = e.life.state !== 'alive';
      if (b && b.dead !== down) {
        b.dead = down;
        b.mat.color.set(look.faction[e.faction]);
        if (down) b.mat.color.multiplyScalar(0.45);
      }
    }
  }

  // ─── Камеры ────────────────────────────────────────────────────────────────
  const bounds = boundsFromMap(map, 2);
  const { heightAt, terrainAt } = mapHeightSamplers(map);
  let free: CameraRig;
  if (look.camera === 'iso30' || look.camera === 'iso35')
    free = createIsoFixedRig(ctx, {
      angleDeg: look.camera === 'iso30' ? 30 : 35.264,
      zoomRange: [5, 18],
      initialZoom: 9.5,
      bounds,
      heightAt,
      ...(look.snapPixels ? { snapPixels: look.snapPixels } : {}),
    });
  else if (look.camera === 'tabletop') free = createTabletopRig(ctx, { bounds, initialDist: 46, terrainAt });
  else
    free = createOrbitRig(ctx, {
      minDist: 5,
      maxDist: 32,
      minPolar: 0.5,
      maxPolar: 1.2,
      initialDist: 19,
      bounds,
      heightAt,
      terrainAt,
    });
  const tactical = createTacticalRig(ctx, { bounds, heightAt, terrainAt });
  const ctl: CameraController = createCameraController(ctx, {
    free,
    tactical,
    resolveEntity: (id) => session.live.get(id)?.pos,
  });

  // ─── Оверлеи ───────────────────────────────────────────────────────────────
  const layer = createOverlayLayer(ctx, map, OVERLAY_STYLES[look.overlay], {
    resolveEntity: (id) => {
      const p = session.live.get(id);
      const e = session.getState().entities[id];
      return p ? { pos: p.pos, radius: e ? RADIUS[e.size] + 0.02 : 0.38 } : undefined;
    },
  });

  // ─── Состояние рендера ─────────────────────────────────────────────────────
  const stats: RendererStats = { fps: 0, frameMs: 0, calls: 0, triangles: 0 };
  let loop: RenderLoop | null = null;
  let unsub: (() => void) | null = null;
  let detach: (() => void) | null = null;
  let turnActor: EntityId | undefined;
  let disposed = false;
  const beats = new Map<ReturnType<typeof setTimeout>, () => void>();
  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        beats.delete(timer);
        resolve();
      }, ms);
      beats.set(timer, resolve);
    });

  const frameAll = (instant: boolean) => {
    const p = framePoint(session.getState(), session);
    if (p) ctl.focus({ point: p }, { instant });
  };

  const renderer: BoxRenderer = {
    fallback: true,
    three: ctx,
    stats,
    get loop() {
      return loop;
    },
    async init() {
      if (disposed || rctx.signal?.aborted) return;
      reconcile(session.getState());
      turnActor = session.getState().combat?.turn.actorId;
      detach = ctl.attach(ctx.canvas);
      unsub = session.subscribe((s) => {
        reconcile(s);
        const next = s.combat?.turn.actorId;
        if (next && next !== turnActor) ctl.focus({ entity: next });
        turnActor = next;
      });
      frameAll(true);
      loop = createLoop({
        frame(dt) {
          session.live.tick();
          for (const [id, obj] of colliders) {
            const p = session.live.get(id);
            if (!p) continue;
            obj.position.set(p.pos.x, p.pos.y, p.pos.z);
            obj.rotation.y = p.facing;
            obj.rotation.z = bodies.get(id)?.dead ? Math.PI / 2 : 0;
          }
          ctl.update(dt);
          layer.update(dt);
          ctx.render();
          const info = ctx.renderer.info.render;
          stats.calls = info.calls;
          stats.triangles = info.triangles;
          if (loop) {
            stats.fps = loop.stats.fps;
            stats.frameMs = loop.stats.frameMs;
          }
        },
      });
      loop.start();
    },
    sync(state) {
      reconcile(state);
      turnActor = state.combat?.turn.actorId;
      frameAll(true);
    },
    async present(events: GameEvent[]) {
      if (disposed) return;
      const movers = [...new Set(events.flatMap((e) => (e.t === 'moved' ? [e.actor] : [])))];
      const hit = events.some((e) => e.t === 'damage' || e.t === 'healed' || e.t === 'roll');
      await Promise.all([...movers.map((id) => session.live.arrival(id)), sleep(hit ? BEAT_MS : 0)]);
    },
    setOverlay(o: OverlayState) {
      layer.set(o, hintsFrom(session, session.vm.hoverInfo()));
    },
    pick(x, y) {
      return pickMap(ctx, map, x, y, colliders);
    },
    worldToScreen(p) {
      return worldToScreen(ctx.camera, ctx.size, p);
    },
    camera: ctl,
    resize(w, h) {
      ctx.resize(w, h);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      loop?.stop();
      for (const [timer, resolve] of beats) {
        clearTimeout(timer);
        resolve();
      }
      beats.clear();
      unsub?.();
      detach?.();
      ctl.dispose();
      layer.dispose();
      // Shared geometry can outlive its last mesh. Detach first so the scene traversal won't dispose it twice.
      for (const { mesh } of propMeshes.values()) mesh.removeFromParent();
      propMeshes.clear();
      propBox.dispose();
      propMat.dispose();
      entityRoot.removeFromParent();
      entityRoot.clear();
      colliders.clear();
      for (const { mat } of bodies.values()) mat.dispose();
      bodies.clear();
      nose.dispose();
      for (const geo of bodyGeo.values()) geo.dispose();
      bodyGeo.clear();
      ctx.dispose();
    },
  };
  return renderer;
}

/** Запасной модуль скина: id, раскладка UI стиля и рендер блоками. */
export function createFallbackSkin<TUi>(id: SkinId, title: string, layout: UiLayoutId, look: BoxLook): SkinModule<TUi> {
  return {
    id,
    title,
    theme: { cssUrl: '', layout },
    createRenderer: (ctx) => createBoxRenderer(ctx, look),
  };
}
