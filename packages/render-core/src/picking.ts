/**
 * Пикинг: луч из камеры против 2.5D-карты (heightfield `CompiledMap`), коллайдеров существ и боксов пропов.
 *
 * Карта — столбцы клеток 0,5 м: плоский верх на `height[i]` (стены и колонны подняты до своего верха), у рамп и
 * лестниц — наклонный верх (`groundHeightAt` из `@luprodo/rules`), бока вертикальные и сплошные до −∞ (под галереей
 * не пройти). Луч идёт по клеткам 2D-DDA (Amanatides–Woo); в каждой клетке проверяется вход сбоку и пересечение верха.
 *
 * Попадание в бок столбца переводится в точку на поверхности (`groundPoint`): верхняя половина проходимого столбца —
 * его кромка сверху (край галереи), иначе — подножие в клетке, из которой пришёл луч (стена, колонна, низ уступа).
 */
import type { PickResult } from '@luprodo/game';
import type { CompiledMap, EntityId, MapProp, PropId, Vec3 } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import * as THREE from 'three';
import type { ViewHost } from './types';
import { screenToRay } from './worldToScreen';

const EPS = 1e-7;
/** Сдвиг возвращаемой точки внутрь клетки, чтобы `cellAt` однозначно попал в неё (1 мм). */
const NUDGE = 1e-3;
/** Сдвиг точки вычисления высоты внутрь клетки (рампа почти не смещается: ошибка ≈ наклон × 1e-9 м). */
const EVAL_NUDGE = 1e-9;

export interface HeightfieldHit {
  /** Расстояние вдоль единичного направления луча, м. */
  t: number;
  /** Точное пересечение: на верхе (`top`) или на вертикальном боку (`side`) столбца. */
  point: Vec3;
  /** Клетка попадания (`row * cols + col`). */
  cell: number;
  face: 'top' | 'side';
  /** Клетка, в которой луч был до попадания; −1 — вошёл в карту снаружи. */
  prevCell: number;
}

const maxHeightCache = new WeakMap<CompiledMap, number>();
function maxHeight(map: CompiledMap): number {
  let h = maxHeightCache.get(map);
  if (h === undefined) {
    h = 0;
    for (let i = 0; i < map.height.length; i++) h = Math.max(h, map.height[i] as number);
    maxHeightCache.set(map, h);
  }
  return h;
}
const minHeightCache = new WeakMap<CompiledMap, number>();
function minHeight(map: CompiledMap): number {
  let h = minHeightCache.get(map);
  if (h === undefined) {
    h = 0;
    for (let i = 0; i < map.height.length; i++) h = Math.min(h, map.height[i] as number);
    minHeightCache.set(map, h);
  }
  return h;
}

/** Высота поверхности клетки (c, r) в точке (x, z), прижатой внутрь клетки. */
export function surfaceInCell(map: CompiledMap, c: number, r: number, x: number, z: number): number {
  const cell = map.def.cell;
  const x0 = c * cell;
  const z0 = r * cell;
  return groundHeightAt(
    map,
    Math.min(Math.max(x, x0 + EVAL_NUDGE), x0 + cell - EVAL_NUDGE),
    Math.min(Math.max(z, z0 + EVAL_NUDGE), z0 + cell - EVAL_NUDGE),
  );
}

/**
 * Первое пересечение луча с heightfield или `null` (мимо карты, луч в небо). Начало внутри столбца (камера в
 * колонне или стене) — столбец пропускается, попадание ищется после выхода луча наружу; не вышел до края карты —
 * `null`. `dir` не обязан быть единичным; `t` в ответе — в метрах.
 */
export function raycastHeightfield(
  map: CompiledMap,
  origin: Vec3,
  dir: Vec3,
  maxT = Number.POSITIVE_INFINITY,
): HeightfieldHit | null {
  const len = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
  if (len < EPS) return null;
  const dx = dir.x / len;
  const dy = dir.y / len;
  const dz = dir.z / len;
  const { x: ox, y: oy, z: oz } = origin;
  const cell = map.def.cell;
  const cols = map.cols;
  const rows = map.rows;
  const W = cols * cell;
  const D = rows * cell;

  // Луч вверх выше самого высокого столбца ничего не заденет.
  const top = maxHeight(map);
  if (dy >= 0 && oy > top + EPS) return null;

  // Отсечение по высоте: ниже самого низкого столбца и выше самого высокого искать нечего (и вертикальный луч
  // получает конечный отрезок).
  let t0 = 0;
  let t1 = maxT;
  if (dy < -EPS) t1 = Math.min(t1, (oy - (minHeight(map) - 1)) / -dy);
  else if (dy > EPS) t1 = Math.min(t1, (top + 1 - oy) / dy);

  // Отсечение по прямоугольнику карты в плоскости XZ.
  if (Math.abs(dx) < EPS) {
    if (ox < 0 || ox > W) return null;
  } else {
    let ta = -ox / dx;
    let tb = (W - ox) / dx;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
  }
  if (Math.abs(dz) < EPS) {
    if (oz < 0 || oz > D) return null;
  } else {
    let ta = -oz / dz;
    let tb = (D - oz) / dz;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
  }
  if (t0 > t1) return null;
  const fromOutside = t0 > EPS;

  const sx = ox + dx * t0;
  const sz = oz + dz * t0;
  const clampC = (v: number) => Math.min(Math.max(v, 0), cols - 1);
  const clampR = (v: number) => Math.min(Math.max(v, 0), rows - 1);
  let c = clampC(dx < 0 ? Math.ceil(sx / cell) - 1 : Math.floor(sx / cell));
  let r = clampR(dz < 0 ? Math.ceil(sz / cell) - 1 : Math.floor(sz / cell));
  const stepC = dx > 0 ? 1 : -1;
  const stepR = dz > 0 ? 1 : -1;
  const tDeltaX = Math.abs(dx) < EPS ? Number.POSITIVE_INFINITY : cell / Math.abs(dx);
  const tDeltaZ = Math.abs(dz) < EPS ? Number.POSITIVE_INFINITY : cell / Math.abs(dz);
  let tMaxX = Math.abs(dx) < EPS ? Number.POSITIVE_INFINITY : ((dx > 0 ? (c + 1) * cell : c * cell) - ox) / dx;
  let tMaxZ = Math.abs(dz) < EPS ? Number.POSITIVE_INFINITY : ((dz > 0 ? (r + 1) * cell : r * cell) - oz) / dz;

  let tEnter = t0;
  let prev = -1;
  let first = true;
  /** Луч начался внутри столбца (камера в колонне или стене): идём, пока не выйдем наружу. */
  let inside = false;
  const f = (t: number) => oy + dy * t - surfaceInCell(map, c, r, ox + dx * t, oz + dz * t);

  for (let guard = 0; guard <= cols + rows + 2 && tEnter <= t1 + EPS; guard++) {
    const i = r * cols + c;
    const tExit = Math.min(tMaxX, tMaxZ, t1);
    const fa = f(tEnter);
    if (fa < -EPS) {
      // Ниже поверхности уже на входе в клетку: бок столбца — или начало внутри рельефа.
      if (first && !fromOutside) inside = true;
      if (!inside) {
        return {
          t: tEnter,
          point: { x: ox + dx * tEnter, y: oy + dy * tEnter, z: oz + dz * tEnter },
          cell: i,
          face: 'side',
          prevCell: prev,
        };
      }
      // Внутри: клетку пропускаем; вышли через верх — дальше обычный поиск со следующей клетки.
      if (f(tExit) >= -EPS) inside = false;
    } else {
      inside = false;
      const fb = f(tExit);
      if (fb <= EPS) {
        // Пересечение верха внутри клетки. Верх кусочно-линеен (рампа прижата к краям браша) — секущая + бисекция.
        let lo = tEnter;
        let hi = tExit;
        let flo = fa;
        let fhi = fb;
        let t = flo - fhi > EPS ? lo + ((hi - lo) * flo) / (flo - fhi) : hi;
        for (let k = 0; k < 40; k++) {
          const ft = f(t);
          if (Math.abs(ft) < 1e-7) break;
          if (ft > 0) {
            lo = t;
            flo = ft;
          } else {
            hi = t;
            fhi = ft;
          }
          t = (lo + hi) / 2;
        }
        const x = ox + dx * t;
        const z = oz + dz * t;
        return { t, point: { x, y: surfaceInCell(map, c, r, x, z), z }, cell: i, face: 'top', prevCell: prev };
      }
    }
    if (tExit >= t1) return null;
    prev = i;
    if (tMaxX < tMaxZ) {
      c += stepC;
      tEnter = tMaxX;
      tMaxX += tDeltaX;
    } else {
      r += stepR;
      tEnter = tMaxZ;
      tMaxZ += tDeltaZ;
    }
    if (c < 0 || c >= cols || r < 0 || r >= rows) return null;
    first = false;
  }
  return null;
}

/** Точка (x, z), прижатая внутрь клетки `i`. */
function insideCell(map: CompiledMap, i: number, x: number, z: number): { x: number; z: number; c: number; r: number } {
  const cell = map.def.cell;
  const c = i % map.cols;
  const r = Math.floor(i / map.cols);
  return {
    x: Math.min(Math.max(x, c * cell + NUDGE), (c + 1) * cell - NUDGE),
    z: Math.min(Math.max(z, r * cell + NUDGE), (r + 1) * cell - NUDGE),
    c,
    r,
  };
}

/**
 * Точка на поверхности для попадания в heightfield. Верх — как есть. Бок: верхняя половина проходимого столбца —
 * его кромка (край галереи, ступени сбоку), иначе — подножие в клетке, откуда пришёл луч.
 */
export function groundPoint(map: CompiledMap, hit: HeightfieldHit): Vec3 {
  if (hit.face === 'top') return { ...hit.point };
  const top = insideCell(map, hit.cell, hit.point.x, hit.point.z);
  const topY = surfaceInCell(map, top.c, top.r, top.x, top.z);
  if (hit.prevCell < 0) return { x: top.x, y: topY, z: top.z };
  const foot = insideCell(map, hit.prevCell, hit.point.x, hit.point.z);
  const footY = surfaceInCell(map, foot.c, foot.r, foot.x, foot.z);
  if (map.walkable[hit.cell] === 1 && hit.point.y >= (topY + footY) / 2) return { x: top.x, y: topY, z: top.z };
  return { x: foot.x, y: footY, z: foot.z };
}

// ─── Пропы ───────────────────────────────────────────────────────────────────

interface PropBox {
  id: PropId;
  min: Vec3;
  max: Vec3;
}

/** Локальные боксы пикинга для интерактивных пропов без `blocks` (относительно `pos`). */
const DEFAULT_PROP_BOX: Record<string, { min: Vec3; max: Vec3 }> = {
  ladder: { min: { x: -0.45, y: 0, z: -0.2 }, max: { x: 0.45, y: 3, z: 0.2 } },
  torch: { min: { x: -0.2, y: -0.45, z: -0.2 }, max: { x: 0.2, y: 0.45, z: 0.2 } },
};
const GENERIC_PROP_BOX = { min: { x: -0.4, y: 0, z: -0.4 }, max: { x: 0.4, y: 1, z: 0.4 } };

/** Мировой AABB локального бокса пропа (поворот `rotY` в радианах, как у `facing` и в `compileMap`). */
export function propWorldBox(p: MapProp, box: { min: Vec3; max: Vec3 }): { min: Vec3; max: Vec3 } {
  const c = Math.cos(p.rotY);
  const s = Math.sin(p.rotY);
  let x0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let z0 = Number.POSITIVE_INFINITY;
  let z1 = Number.NEGATIVE_INFINITY;
  for (const lx of [box.min.x, box.max.x]) {
    for (const lz of [box.min.z, box.max.z]) {
      const wx = lx * c + lz * s;
      const wz = -lx * s + lz * c;
      x0 = Math.min(x0, wx);
      x1 = Math.max(x1, wx);
      z0 = Math.min(z0, wz);
      z1 = Math.max(z1, wz);
    }
  }
  return {
    min: { x: p.pos.x + x0, y: p.pos.y + box.min.y, z: p.pos.z + z0 },
    max: { x: p.pos.x + x1, y: p.pos.y + box.max.y, z: p.pos.z + z1 },
  };
}

const propBoxCache = new WeakMap<CompiledMap, PropBox[]>();
/** Боксы пикинга пропов: `blocks` из данных (включая открытые ворота) или бокс по виду для интерактивных. */
export function propPickBoxes(map: CompiledMap): readonly PropBox[] {
  let boxes = propBoxCache.get(map);
  if (!boxes) {
    boxes = [];
    for (const p of map.def.props) {
      const local = p.blocks ?? (p.interact?.length ? (DEFAULT_PROP_BOX[p.kind] ?? GENERIC_PROP_BOX) : undefined);
      if (!local) continue;
      boxes.push({ id: p.id, ...propWorldBox(p, local) });
    }
    propBoxCache.set(map, boxes);
  }
  return boxes;
}

/** Вход луча в AABB (t ≥ 0) или `null`. `d` — единичный. */
export function rayAabb(o: Vec3, d: Vec3, min: Vec3, max: Vec3): number | null {
  let t0 = 0;
  let t1 = Number.POSITIVE_INFINITY;
  for (const k of ['x', 'y', 'z'] as const) {
    if (Math.abs(d[k]) < EPS) {
      if (o[k] < min[k] || o[k] > max[k]) return null;
      continue;
    }
    let ta = (min[k] - o[k]) / d[k];
    let tb = (max[k] - o[k]) / d[k];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return null;
  }
  return t0;
}

// ─── Пикинг ──────────────────────────────────────────────────────────────────

export interface PickOptions {
  /** Optional cheap hit volume. Keep the root as the anchor for the returned ground point. */
  entityProxy?: (id: EntityId) => THREE.Object3D | undefined;
  /** Коллайдеры пропов скина; без них — боксы из данных карты (`propPickBoxes`). */
  propColliders?: Map<PropId, THREE.Object3D>;
  /** Optional per-ID proxy layer hidden from the main camera when batching props. */
  propProxyLayer?: number;
  /** Существо считается под курсором, если луч задел его не дальше этого за точкой на земле (ноги в полу), м. */
  groundTolerance?: number;
}

const raycaster = new THREE.Raycaster();
const hits: THREE.Intersection[] = [];
const rayO = new THREE.Vector3();
const rayD = new THREE.Vector3();
const worldPos = new THREE.Vector3();

function nearestHit(obj: THREE.Object3D, far: number): number {
  hits.length = 0;
  raycaster.far = far;
  raycaster.intersectObject(obj, true, hits);
  const d = hits.length ? (hits[0] as THREE.Intersection).distance : Number.POSITIVE_INFINITY;
  hits.length = 0;
  return d;
}

/**
 * Пикинг по лучу. Ближайшее из: существо (`entityColliders`, корень объекта — в ногах существа), проп, земля.
 * Существо и проп за рельефом не выбираются. `point` — всегда точка на поверхности: под курсором, у существа —
 * его позиция (мировая позиция корня коллайдера), у пропа — земля под `pos`.
 */
export function pickRay(
  map: CompiledMap,
  origin: Vec3,
  dir: Vec3,
  entityColliders: ReadonlyMap<EntityId, THREE.Object3D>,
  opts: PickOptions = {},
): PickResult {
  rayD.set(dir.x, dir.y, dir.z).normalize();
  rayO.set(origin.x, origin.y, origin.z);
  const ground = raycastHeightfield(map, origin, rayD);
  const tol = opts.groundTolerance ?? 0.05;
  let bestT = ground ? ground.t + tol : Number.POSITIVE_INFINITY;
  let entity: EntityId | undefined;
  let prop: PropId | undefined;

  raycaster.ray.origin.copy(rayO);
  raycaster.ray.direction.copy(rayD);
  raycaster.near = 0;
  raycaster.layers.set(0);
  for (const [id, obj] of entityColliders) {
    const t = nearestHit(opts.entityProxy?.(id) ?? obj, bestT);
    if (t < bestT) {
      bestT = t;
      entity = id;
    }
  }
  if (opts.propColliders) {
    if (opts.propProxyLayer !== undefined) raycaster.layers.enable(opts.propProxyLayer);
    for (const [id, obj] of opts.propColliders) {
      const t = nearestHit(obj, bestT);
      if (t < bestT) {
        bestT = t;
        prop = id;
        entity = undefined;
      }
    }
  } else {
    for (const b of propPickBoxes(map)) {
      const t = rayAabb(origin, rayD, b.min, b.max);
      if (t !== null && t < bestT) {
        bestT = t;
        prop = b.id;
        entity = undefined;
      }
    }
  }

  if (entity !== undefined) {
    (entityColliders.get(entity) as THREE.Object3D).getWorldPosition(worldPos);
    return { entity, point: { x: worldPos.x, y: worldPos.y, z: worldPos.z } };
  }
  if (prop !== undefined) {
    const p = map.def.props.find((q) => q.id === prop);
    if (p) return { prop, point: { x: p.pos.x, y: groundHeightAt(map, p.pos.x, p.pos.z), z: p.pos.z } };
    return { prop };
  }
  return ground ? { point: groundPoint(map, ground) } : {};
}

/** Пикинг по экранной точке (CSS-пиксели относительно области рендера) активной камерой `ctx`. */
export function pickMap(
  ctx: ViewHost,
  map: CompiledMap,
  x: number,
  y: number,
  entityColliders: ReadonlyMap<EntityId, THREE.Object3D>,
  opts?: PickOptions,
): PickResult {
  screenToRay(ctx.camera, ctx.size, x, y, rayO, rayD);
  return pickRay(map, { x: rayO.x, y: rayO.y, z: rayO.z }, { x: rayD.x, y: rayD.y, z: rayD.z }, entityColliders, opts);
}
