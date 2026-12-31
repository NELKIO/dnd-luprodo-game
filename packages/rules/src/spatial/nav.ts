/**
 * Навигация (контракты §6): A* по сетке 0,5 м (8 направлений, без срезания углов), сглаживание «натянутой нитью»
 * (string pulling) и стоимость пути в метрах вдоль поверхности (3D).
 *
 * - Соседи проходимы, если перепад высот ≤ `MAX_STEP_HEIGHT` (0,6 м) либо обе клетки — одна рампа/лестница.
 *   Больший перепад преодолевается только по `climbLinks` (лестница — в обе стороны и ×2, прыжок — в одну и ×1).
 * - `radius` — радиус существа: клетка закрыта, если диск радиуса `radius` с центром в её центре задевает
 *   непроходимую клетку, край карты или уступ выше `MAX_STEP_HEIGHT` (вне рамп; концы `climbLinks` от уступов
 *   освобождены — иначе к лестнице у стены галереи не подойти). Сглаживание проверяет отрезки точно: ни одна точка
 *   сглаженного отрезка не ближе `radius` к этим препятствиям (а сетка A* и так держит зазор по центрам клеток).
 * - `blockedBy` — точки, занятые другими существами: при пересечении по высоте и центры клеток,
 *   и сглаженные отрезки держатся от таких точек не ближе `OCCUPANT_RADIUS + radius`.
 * - Стартовая клетка не проверяется (существо может выйти из «тесной» точки); целевая обязана быть открытой.
 * - Высота точек пути берётся с карты (y из `from`/`to` игнорируется: карта 2.5D). После сглаживания в XZ
 *   восстанавливаем изломы профиля на границах клеток, а не в их центрах.
 */

import { absentFromMap } from '../combat/antimagic';
import { heldBy } from '../combat/grapple';
import { relationOf, SIZE_ORDER } from '../conditions/predicates';
import type { Vec3 } from '../types/core';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { type ClearanceData, cellAt, type LinkEdge, type MapMeta, mapMeta, surfaceY } from './compileMap';

/** Наибольший перепад высот между соседними клетками, который можно перешагнуть (м). */
export const MAX_STEP_HEIGHT = 0.6;
/** Радиус «тела» существа из `blockedBy` (м). */
export const OCCUPANT_RADIUS = 0.5;
/** Вертикальный зазор, как при проверке занятости в exploration и forced movement (м). */
const OCCUPANT_HEIGHT = 1.5;

const STEP_TOL = 1e-4;
const EPS = 1e-9;
const MAX_CLEARANCE_CACHE = 8;

export interface FindPathOptions {
  blockedBy?: Vec3[];
  /** Существа, сквозь которых можно проходить (союзники, бессознательные, ≥2 размеров), но нельзя финишировать внутри. */
  passableOccupants?: Vec3[];
  radius?: number;
}

/**
 * Разделяет существ на непроходимых (`blockedBy`: живые враги, разница размеров < 2) и проходимых насквозь
 * (`passableOccupants`: союзники, нейтральные, бессознательные, существа на 2+ размера больше/меньше).
 */
export function movementBlockers(
  state: GameState,
  mover: Creature,
  excludeIds?: ReadonlySet<string>,
): { blockedBy: Vec3[]; passableOccupants: Vec3[] } {
  const blockedBy: Vec3[] = [];
  const passableOccupants: Vec3[] = [];
  for (const o of Object.values(state.entities)) {
    if (o.id === mover.id || o.fled || o.life.state === 'dead' || absentFromMap(state, o)) continue;
    if (excludeIds?.has(o.id) || heldBy(o, mover.id)) continue;
    const sizeDiff = Math.abs(SIZE_ORDER.indexOf(mover.size) - SIZE_ORDER.indexOf(o.size));
    if (o.life.state === 'alive' && relationOf(mover, o) === 'enemy' && sizeDiff < 2) {
      blockedBy.push(o.pos);
    } else {
      passableOccupants.push(o.pos);
    }
  }
  return { blockedBy, passableOccupants };
}

export interface PathResult {
  points: Vec3[];
  /** Метры вдоль поверхности (= `pathCost(map, points, {})`). */
  length: number;
}

export interface PathCostMods {
  /** Труднопроходимая местность: метр пути стоит 2. */
  difficult?: (p: Vec3) => boolean;
  /** Произвольный множитель стоимости шага в точке (например, модификатор `movementCost`). */
  costFactor?: (p: Vec3) => number;
}

interface Ctx {
  map: CompiledMap;
  meta: MapMeta;
  cols: number;
  rows: number;
  cell: number;
  height: Float32Array;
  rampOf: Int32Array;
  /** 1 — войти нельзя. */
  blocked: Uint8Array;
  radius: number;
  /** Точный зазор для сглаживания (null при `radius` = 0). */
  clearance: ClearanceData | null;
  /** Стартовая клетка пути: в ней зазор не проверяется. */
  startCell: number;
  occupants: Vec3[];
}

function stepOk(ctx: Ctx, a: number, b: number): boolean {
  const dh = (ctx.height[a] as number) - (ctx.height[b] as number);
  if (dh <= MAX_STEP_HEIGHT + STEP_TOL && dh >= -MAX_STEP_HEIGHT - STEP_TOL) return true;
  const r = ctx.rampOf[a] as number;
  return r >= 0 && r === ctx.rampOf[b];
}

/** Можно ли шагнуть из `a` в соседнюю `b` (без учёта диагоналей). */
function canEnter(ctx: Ctx, a: number, b: number): boolean {
  return ctx.blocked[b] === 0 && stepOk(ctx, a, b);
}

// ─── Препятствия и зазор ─────────────────────────────────────────────────────

/**
 * Препятствие ли клетка `j` для существа, стоящего в клетке `i`: непроходимая клетка или уступ выше
 * `MAX_STEP_HEIGHT` (кроме рамп/лестниц и концов `climbLinks`). Край карты проверяет вызывающий.
 */
function obstacleFor(map: CompiledMap, meta: MapMeta, i: number, j: number): boolean {
  if (map.walkable[j] === 0) return true;
  if (meta.linkEnd[i] === 1 || (meta.rampOf[i] as number) >= 0 || (meta.rampOf[j] as number) >= 0) return false;
  return (map.height[j] as number) - (map.height[i] as number) > MAX_STEP_HEIGHT + STEP_TOL;
}

/** Смещения клеток, у которых расстояние от центра клетки (0, 0) до их квадрата меньше `reach`. */
function discOffsets(reach: number, cell: number): [number, number][] {
  const out: [number, number][] = [];
  const span = Math.ceil(reach / cell) + 1;
  const half = cell / 2;
  for (let dr = -span; dr <= span; dr++) {
    for (let dc = -span; dc <= span; dc++) {
      if (dc === 0 && dr === 0) continue;
      const gx = Math.max(Math.abs(dc) * cell - half, 0);
      const gz = Math.max(Math.abs(dr) * cell - half, 0);
      if (Math.sqrt(gx * gx + gz * gz) < reach - EPS) out.push([dc, dr]);
    }
  }
  return out;
}

/** Смещения клеток, чей квадрат ближе `reach` к квадрату клетки (0, 0). */
function squareOffsets(reach: number, cell: number): Int32Array {
  const out: number[] = [];
  const span = Math.ceil(reach / cell) + 1;
  for (let dr = -span; dr <= span; dr++) {
    for (let dc = -span; dc <= span; dc++) {
      if (dc === 0 && dr === 0) continue;
      const gx = Math.max(Math.abs(dc) - 1, 0) * cell;
      const gz = Math.max(Math.abs(dr) - 1, 0) * cell;
      if (Math.sqrt(gx * gx + gz * gz) < reach - EPS) out.push(dc, dr);
    }
  }
  return Int32Array.from(out);
}

/** 1 — в диске `reach` вокруг центра клетки есть препятствие (или край карты). */
function discMask(map: CompiledMap, meta: MapMeta, reach: number): Uint8Array {
  const { cols, rows, walkable } = map;
  const n = cols * rows;
  const mask = new Uint8Array(n);
  const offsets = reach > 0 ? discOffsets(reach, meta.cell) : [];
  for (let i = 0; i < n; i++) {
    if (walkable[i] === 0) {
      mask[i] = 1;
      continue;
    }
    const c = i % cols;
    const r = (i - c) / cols;
    for (const [dc, dr] of offsets) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || obstacleFor(map, meta, i, nr * cols + nc)) {
        mask[i] = 1;
        break;
      }
    }
  }
  return mask;
}

function clearanceData(map: CompiledMap, meta: MapMeta, radius: number): ClearanceData {
  const key = radius > 0 ? Math.round(radius * 1e6) / 1e6 : 0;
  const cached = meta.clearance.get(key);
  if (cached) return cached;
  const halfDiag = (meta.cell * Math.SQRT2) / 2;
  const data: ClearanceData = {
    blocked: discMask(map, meta, key),
    safe: key > 0 ? discMask(map, meta, key + halfDiag).map((b) => 1 - b) : new Uint8Array(0),
    near: key > 0 ? squareOffsets(key, meta.cell) : new Int32Array(0),
  };
  if (meta.clearance.size >= MAX_CLEARANCE_CACHE) meta.clearance.clear();
  meta.clearance.set(key, data);
  return data;
}

function blockedMask(map: CompiledMap, meta: MapMeta, base: Uint8Array, radius: number, occupants: Vec3[]) {
  if (occupants.length === 0) return base;
  const mask = base.slice();
  const cell = meta.cell;
  const reach = OCCUPANT_RADIUS + radius;
  for (const { x: px, y: py, z: pz } of occupants) {
    const c0 = Math.max(0, Math.floor((px - reach) / cell));
    const c1 = Math.min(map.cols - 1, Math.floor((px + reach) / cell));
    const r0 = Math.max(0, Math.floor((pz - reach) / cell));
    const r1 = Math.min(map.rows - 1, Math.floor((pz + reach) / cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * map.cols + c;
        if (Math.abs(py - (map.height[i] as number)) >= OCCUPANT_HEIGHT) continue;
        const dx = (c + 0.5) * cell - px;
        const dz = (r + 0.5) * cell - pz;
        if (dx * dx + dz * dz < (reach - EPS) ** 2) mask[i] = 1;
      }
    }
  }
  return mask;
}

/** Квадрат расстояния от точки до прямоугольника. */
function pointRectDist2(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const dx = px < x0 ? x0 - px : px > x1 ? px - x1 : 0;
  const dz = pz < z0 ? z0 - pz : pz > z1 ? pz - z1 : 0;
  return dx * dx + dz * dz;
}

/** Квадрат расстояния от точки до отрезка. */
function pointSegDist2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.min(Math.max(t, 0), 1);
  const ex = ax + dx * t - px;
  const ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

/**
 * Квадрат расстояния от отрезка до прямоугольника, если они не пересекаются внутренностями
 * (отрезок лежит в своей клетке, прямоугольник — другая клетка): минимум по концам отрезка и углам прямоугольника.
 */
function segRectDist2(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number) {
  return Math.min(
    pointRectDist2(ax, az, x0, z0, x1, z1),
    pointRectDist2(bx, bz, x0, z0, x1, z1),
    pointSegDist2(x0, z0, ax, az, bx, bz),
    pointSegDist2(x1, z0, ax, az, bx, bz),
    pointSegDist2(x0, z1, ax, az, bx, bz),
    pointSegDist2(x1, z1, ax, az, bx, bz),
  );
}

/** Часть отрезка внутри клетки `i` не ближе `radius` к препятствиям для этой клетки (и к краю карты). */
export function canLand(map: CompiledMap, p: Vec3, radius: number): boolean {
  if (![p.x, p.y, p.z].every(Number.isFinite)) return false;
  const i = cellAt(map, p.x, p.z);
  if (i < 0 || !map.walkable[i]) return false;
  const meta = mapMeta(map);
  if (Math.abs(surfaceY(map, meta, i, p.x, p.z) - p.y) > 0.1) return false;
  return portionClear(
    { map, meta, cols: map.cols, rows: map.rows, cell: meta.cell, radius, clearance: clearanceData(map, meta, radius) },
    i,
    p.x,
    p.z,
    p.x,
    p.z,
  );
}

function portionClear(
  ctx: Pick<Ctx, 'map' | 'meta' | 'cols' | 'rows' | 'cell' | 'radius' | 'clearance'>,
  i: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): boolean {
  const clear = ctx.clearance as ClearanceData;
  const { cols, rows, cell } = ctx;
  const c = i % cols;
  const r = (i - c) / cols;
  const min2 = (ctx.radius - EPS) * (ctx.radius - EPS);
  const near = clear.near;
  for (let k = 0; k < near.length; k += 2) {
    const nc = c + (near[k] as number);
    const nr = r + (near[k + 1] as number);
    const outside = nc < 0 || nr < 0 || nc >= cols || nr >= rows;
    if (!outside && !obstacleFor(ctx.map, ctx.meta, i, nr * cols + nc)) continue;
    if (segRectDist2(ax, az, bx, bz, nc * cell, nr * cell, (nc + 1) * cell, (nr + 1) * cell) < min2) return false;
  }
  return true;
}

/** На участке внутри одной клетки высота постоянна либо меняется линейно (рампа). */
function occupantsClear(ctx: Ctx, i: number, ax: number, az: number, bx: number, bz: number): boolean {
  const reach = OCCUPANT_RADIUS + ctx.radius - EPS;
  const ay = surfaceY(ctx.map, ctx.meta, i, ax, az);
  const by = surfaceY(ctx.map, ctx.meta, i, bx, bz);
  for (const p of ctx.occupants) {
    if (p.y <= Math.min(ay, by) - OCCUPANT_HEIGHT || p.y >= Math.max(ay, by) + OCCUPANT_HEIGHT) continue;
    if (pointSegDist2(p.x, p.z, ax, az, bx, bz) >= reach * reach) continue;
    if (ay === by) return false;
    // На склоне проверяем расстояние только до части отрезка, пересекающей тело по высоте.
    const t0 = (p.y - OCCUPANT_HEIGHT - ay) / (by - ay);
    const t1 = (p.y + OCCUPANT_HEIGHT - ay) / (by - ay);
    const start = Math.max(0, Math.min(t0, t1));
    const end = Math.min(1, Math.max(t0, t1));
    const dx = bx - ax;
    const dz = bz - az;
    if (pointSegDist2(p.x, p.z, ax + dx * start, az + dz * start, ax + dx * end, az + dz * end) < reach * reach) {
      return false;
    }
  }
  return true;
}

// ─── A* ──────────────────────────────────────────────────────────────────────

/** Рабочие массивы A* переиспользуются между вызовами (поколения вместо очистки); наружу не видны. */
interface Scratch {
  n: number;
  gen: number;
  seen: Uint32Array;
  closed: Uint32Array;
  g: Float64Array;
  f: Float64Array;
  parent: Int32Array;
  via: Int32Array;
  heap: Int32Array;
  pos: Int32Array;
}

let scratch: Scratch | undefined;

function takeScratch(n: number): Scratch {
  if (!scratch || scratch.n !== n) {
    scratch = {
      n,
      gen: 0,
      seen: new Uint32Array(n),
      closed: new Uint32Array(n),
      g: new Float64Array(n),
      f: new Float64Array(n),
      parent: new Int32Array(n),
      via: new Int32Array(n),
      heap: new Int32Array(n),
      pos: new Int32Array(n),
    };
  }
  scratch.gen++;
  if (scratch.gen >= 0xffffffff) {
    scratch.seen.fill(0);
    scratch.closed.fill(0);
    scratch.gen = 1;
  }
  return scratch;
}

/** Двоичная куча индексов клеток по f (при равенстве — больший g, т. е. ближе к цели). */
class OpenHeap {
  size = 0;
  constructor(private readonly s: Scratch) {}

  private less(a: number, b: number): boolean {
    const fa = this.s.f[a] as number;
    const fb = this.s.f[b] as number;
    return fa < fb || (fa === fb && (this.s.g[a] as number) > (this.s.g[b] as number));
  }

  push(i: number): void {
    this.s.heap[this.size] = i;
    this.s.pos[i] = this.size;
    this.size++;
    this.up(this.size - 1);
  }

  pop(): number {
    const { heap, pos } = this.s;
    const top = heap[0] as number;
    this.size--;
    if (this.size > 0) {
      const last = heap[this.size] as number;
      heap[0] = last;
      pos[last] = 0;
      this.down(0);
    }
    pos[top] = -1;
    return top;
  }

  decrease(i: number): void {
    this.up(this.s.pos[i] as number);
  }

  private up(k: number): void {
    const { heap, pos } = this.s;
    const item = heap[k] as number;
    while (k > 0) {
      const p = (k - 1) >> 1;
      const pi = heap[p] as number;
      if (!this.less(item, pi)) break;
      heap[k] = pi;
      pos[pi] = k;
      k = p;
    }
    heap[k] = item;
    pos[item] = k;
  }

  private down(k: number): void {
    const { heap, pos } = this.s;
    const item = heap[k] as number;
    for (;;) {
      const l = 2 * k + 1;
      if (l >= this.size) break;
      const r = l + 1;
      let m = l;
      if (r < this.size && this.less(heap[r] as number, heap[l] as number)) m = r;
      const mi = heap[m] as number;
      if (!this.less(mi, item)) break;
      heap[k] = mi;
      pos[mi] = k;
      k = m;
    }
    heap[k] = item;
    pos[item] = k;
  }
}

const DC = [1, -1, 0, 0, 1, 1, -1, -1];
const DR = [0, 0, 1, -1, 1, -1, 1, -1];

interface CellPath {
  cells: number[];
  /** Ребро `climbLinks`, по которому пришли в клетку (или undefined). */
  via: (LinkEdge | undefined)[];
}

function search(ctx: Ctx, start: number, goal: number): CellPath | null {
  const { cols, cell, height, blocked, meta } = ctx;
  const s = takeScratch(cols * ctx.rows);
  const { seen, closed, g, f, parent, via } = s;
  const gen = s.gen;
  const goalC = goal % cols;
  const goalR = (goal - goalC) / cols;
  const diagStep = cell * Math.SQRT2;
  const heuristic = (i: number) => {
    const c = i % cols;
    const dx = Math.abs(c - goalC);
    const dz = Math.abs((i - c) / cols - goalR);
    return cell * (dx > dz ? dx + (Math.SQRT2 - 1) * dz : dz + (Math.SQRT2 - 1) * dx);
  };
  const open = new OpenHeap(s);
  const relax = (ni: number, ng: number, from: number, link: number) => {
    if (seen[ni] !== gen) {
      seen[ni] = gen;
      g[ni] = ng;
      f[ni] = ng + heuristic(ni);
      parent[ni] = from;
      via[ni] = link;
      open.push(ni);
    } else if (ng < (g[ni] as number) - EPS) {
      f[ni] = (f[ni] as number) - (g[ni] as number) + ng;
      g[ni] = ng;
      parent[ni] = from;
      via[ni] = link;
      open.decrease(ni);
    }
  };

  seen[start] = gen;
  g[start] = 0;
  f[start] = heuristic(start);
  parent[start] = -1;
  via[start] = -1;
  open.push(start);

  while (open.size > 0) {
    const cur = open.pop();
    if (cur === goal) break;
    closed[cur] = gen;
    const cc = cur % cols;
    const cr = (cur - cc) / cols;
    const hc = height[cur] as number;
    const gc = g[cur] as number;
    for (let d = 0; d < 8; d++) {
      const nc = cc + (DC[d] as number);
      const nr = cr + (DR[d] as number);
      if (nc < 0 || nr < 0 || nc >= cols || nr >= ctx.rows) continue;
      const ni = nr * cols + nc;
      if (blocked[ni] === 1 || closed[ni] === gen || !stepOk(ctx, cur, ni)) continue;
      let planar = cell;
      if (d >= 4) {
        if (!canEnter(ctx, cur, cr * cols + nc) || !canEnter(ctx, cur, nr * cols + cc)) continue;
        planar = diagStep;
      }
      const dh = (height[ni] as number) - hc;
      relax(ni, gc + Math.sqrt(planar * planar + dh * dh), cur, -1);
    }
    if (meta.hasLink[cur] === 1) {
      for (const e of meta.linksFrom.get(cur) ?? []) {
        if (blocked[e.toCell] === 1 || closed[e.toCell] === gen) continue;
        relax(e.toCell, gc + e.cost, cur, e.index);
      }
    }
  }
  if (seen[goal] !== gen) return null;

  const cells: number[] = [];
  const links: (LinkEdge | undefined)[] = [];
  for (let i = goal; i !== -1; i = parent[i] as number) {
    cells.push(i);
    const l = via[i] as number;
    links.push(l >= 0 ? meta.links[l] : undefined);
  }
  cells.reverse();
  links.reverse();
  return { cells, via: links };
}

// ─── Сглаживание ─────────────────────────────────────────────────────────────

interface P2 {
  x: number;
  z: number;
}

/**
 * Можно ли пройти по прямой a→b: обход клеток вдоль отрезка (DDA). В каждую новую клетку должно быть можно войти
 * (маска и перепад высот); при проходе точно через угол клеток проверяются обе боковые (как запрет срезания углов
 * в A*). При `radius` > 0 каждая часть отрезка проверяется точно на зазор (кроме стартовой клетки пути).
 */
function segmentClear(ctx: Ctx, a: P2, b: P2): boolean {
  const { cell, cols, rows, clearance } = ctx;
  let cx = Math.floor(a.x / cell);
  let cz = Math.floor(a.z / cell);
  const ex = Math.floor(b.x / cell);
  const ez = Math.floor(b.z / cell);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? cell / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const tDeltaZ = stepZ !== 0 ? cell / Math.abs(dz) : Number.POSITIVE_INFINITY;
  let tMaxX = stepX > 0 ? ((cx + 1) * cell - a.x) / dx : stepX < 0 ? (cx * cell - a.x) / dx : Number.POSITIVE_INFINITY;
  let tMaxZ = stepZ > 0 ? ((cz + 1) * cell - a.z) / dz : stepZ < 0 ? (cz * cell - a.z) / dz : Number.POSITIVE_INFINITY;
  const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows;
  let budget = Math.abs(ex - cx) + Math.abs(ez - cz);
  let cur = inside(cx, cz) ? cz * cols + cx : -1;
  let tIn = 0;
  for (;;) {
    const done = cx === ex && cz === ez;
    const tOut = done ? 1 : Math.min(tMaxX, tMaxZ, 1);
    const checkWalls = clearance && cur !== ctx.startCell && clearance.safe[cur] === 0;
    if (cur >= 0 && (checkWalls || ctx.occupants.length > 0)) {
      const x0 = a.x + dx * tIn;
      const z0 = a.z + dz * tIn;
      const x1 = a.x + dx * tOut;
      const z1 = a.z + dz * tOut;
      if (checkWalls && !portionClear(ctx, cur, x0, z0, x1, z1)) return false;
      if (ctx.occupants.length > 0 && !occupantsClear(ctx, cur, x0, z0, x1, z1)) return false;
    }
    if (done) return true;
    if (budget-- <= 0 || cur < 0) return false;
    let nx = cx;
    let nz = cz;
    if (Math.abs(tMaxX - tMaxZ) < 1e-9) {
      nx += stepX;
      nz += stepZ;
      if (!inside(nx, cz) || !inside(cx, nz) || !inside(nx, nz)) return false;
      if (!canEnter(ctx, cur, cz * cols + nx) || !canEnter(ctx, cur, nz * cols + cx)) return false;
      budget--;
      tMaxX += tDeltaX;
      tMaxZ += tDeltaZ;
    } else if (tMaxX < tMaxZ) {
      nx += stepX;
      tMaxX += tDeltaX;
    } else {
      nz += stepZ;
      tMaxZ += tDeltaZ;
    }
    if (!inside(nx, nz)) return false;
    const next = nz * cols + nx;
    if (!canEnter(ctx, cur, next)) return false;
    cx = nx;
    cz = nz;
    cur = next;
    tIn = tOut;
  }
}

function samePoint(a: P2, b: P2): boolean {
  return Math.abs(a.x - b.x) < EPS && Math.abs(a.z - b.z) < EPS;
}

/** Натянутая нить в XZ. Прямая в проекции ещё не прямая в 3D: профиль строим в walkSurface. */
function pull(ctx: Ctx, raw: P2[]): P2[] {
  const pts: P2[] = [];
  for (const p of raw) if (pts.length === 0 || !samePoint(pts[pts.length - 1] as P2, p)) pts.push(p);
  if (pts.length <= 2) return pts.length === 1 ? [pts[0] as P2, pts[0] as P2] : pts;
  const out: P2[] = [pts[0] as P2];
  let anchor = 0;
  for (let i = 2; i < pts.length; i++) {
    if (!segmentClear(ctx, pts[anchor] as P2, pts[i] as P2)) {
      anchor = i - 1;
      out.push(pts[anchor] as P2);
    }
  }
  out.push(pts[pts.length - 1] as P2);
  return out;
}

// ─── Публичный API ───────────────────────────────────────────────────────────

export function findPath(map: CompiledMap, from: Vec3, to: Vec3, opts: FindPathOptions = {}): PathResult | null {
  const start = cellAt(map, from.x, from.z);
  const goal = cellAt(map, to.x, to.z);
  if (start < 0 || goal < 0) return null;
  const meta = mapMeta(map);
  const radius = Math.max(0, opts.radius ?? 0);
  const reach = OCCUPANT_RADIUS + radius;
  const toY = surfaceY(map, meta, goal, to.x, to.z);
  const endOverlaps = (p: Vec3) => {
    if (Math.abs(p.y - toY) >= OCCUPANT_HEIGHT) return false;
    const dx = p.x - to.x;
    const dz = p.z - to.z;
    return dx * dx + dz * dz < (reach - EPS) * (reach - EPS);
  };
  if ((opts.blockedBy ?? []).some(endOverlaps) || (opts.passableOccupants ?? []).some(endOverlaps)) {
    return null;
  }
  // Существа, с которыми старт уже перекрывается, не запирают выход из стартовой точки (можно выйти наружу).
  const fromY = surfaceY(map, meta, start, from.x, from.z);
  const occupants = (opts.blockedBy ?? []).filter((p) => {
    if (Math.abs(p.y - fromY) >= OCCUPANT_HEIGHT) return true;
    const dx = p.x - from.x;
    const dz = p.z - from.z;
    return dx * dx + dz * dz >= reach * reach;
  });
  const clearance = clearanceData(map, meta, radius);
  const blocked = blockedMask(map, meta, clearance.blocked, radius, occupants);
  if (blocked[goal] === 1) return null;
  const ctx: Ctx = {
    map,
    meta,
    cols: map.cols,
    rows: map.rows,
    cell: meta.cell,
    height: map.height,
    rampOf: meta.rampOf,
    blocked,
    radius,
    clearance: radius > 0 ? clearance : null,
    startCell: start,
    occupants,
  };
  const found = search(ctx, start, goal);
  if (!found) return null;

  const cell = meta.cell;
  const center = (i: number): P2 => ({ x: ((i % map.cols) + 0.5) * cell, z: (Math.floor(i / map.cols) + 0.5) * cell });
  const sections: P2[][] = [];
  let section: P2[] = [{ x: from.x, z: from.z }];
  found.cells.forEach((c, k) => {
    const link = found.via[k];
    if (link) {
      section.push({ x: link.p0.x, z: link.p0.z });
      sections.push(section);
      section = [{ x: link.p1.x, z: link.p1.z }];
    }
    section.push(center(c));
  });
  section.push({ x: to.x, z: to.z });
  sections.push(section);

  const points: Vec3[] = [];
  for (const s of sections) {
    for (const p of pull(ctx, s)) {
      points.push({ x: p.x, y: surfaceY(map, meta, cellAt(map, p.x, p.z), p.x, p.z), z: p.z });
    }
  }
  const lifted: Vec3[] = [];
  const length = measurePath(map, points, {}, lifted);
  return { points: lifted, length };
}

function matchLink(meta: MapMeta, a: Vec3, b: Vec3): LinkEdge | undefined {
  for (const e of meta.links) {
    if (samePoint(e.p0, a) && samePoint(e.p1, b)) return e;
  }
  return undefined;
}

/** Низкий одиночный block перешагиваем, а не поднимаемся на него, в отличие от площадки. */
function isStepBlock(map: CompiledMap, i: number): boolean {
  const x = ((i % map.cols) + 0.5) * map.def.cell;
  const z = (Math.floor(i / map.cols) + 0.5) * map.def.cell;
  return map.def.brushes.some(
    (b) =>
      b.kind === 'block' &&
      b.min.x <= x &&
      x <= b.max.x &&
      b.min.z <= z &&
      z <= b.max.z &&
      Math.abs(b.max.y - (map.height[i] as number)) <= STEP_TOL &&
      b.max.y - b.min.y <= MAX_STEP_HEIGHT + STEP_TOL,
  );
}

/** Один обход для цены и профиля уже выбранного отрезка (включая короткие рёбра, не проверяемые pull). */
function walkSurface(map: CompiledMap, meta: MapMeta, a: Vec3, b: Vec3, mods: PathCostMods, profile?: Vec3[]): number {
  const cell = meta.cell;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const planar = Math.sqrt(dx * dx + dz * dz);
  if (planar < EPS) return 0;
  let cx = Math.floor(a.x / cell);
  let cz = Math.floor(a.z / cell);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
  const tDeltaX = stepX !== 0 ? cell / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const tDeltaZ = stepZ !== 0 ? cell / Math.abs(dz) : Number.POSITIVE_INFINITY;
  let tMaxX = stepX > 0 ? ((cx + 1) * cell - a.x) / dx : stepX < 0 ? (cx * cell - a.x) / dx : Number.POSITIVE_INFINITY;
  let tMaxZ = stepZ > 0 ? ((cz + 1) * cell - a.z) / dz : stepZ < 0 ? (cz * cell - a.z) / dz : Number.POSITIVE_INFINITY;
  const idx = (c: number, r: number) => (c >= 0 && r >= 0 && c < map.cols && r < map.rows ? r * map.cols + c : -1);
  // На ровном участке не накапливаем погрешность разбиения по клеткам:
  // к длине проекции добавляем только надбавки за уклон и местность.
  let total = planar;
  let t = 0;
  let previous = -1;
  let previousT = 0;
  let previousY = a.y;
  for (;;) {
    const tNext = Math.min(tMaxX, tMaxZ, 1);
    if (tNext > t) {
      const i = idx(cx, cz);
      const x0 = a.x + dx * t;
      const z0 = a.z + dz * t;
      const x1 = a.x + dx * tNext;
      const z1 = a.z + dz * tNext;
      const y0 = surfaceY(map, meta, i, x0, z0);
      const y1 = surfaceY(map, meta, i, x1, z1);
      // На одной рампе surfaceY линейна, на площадке постоянна. На стыке сохраняем точку
      // даже при одинаковой высоте концов всего пути (лестница → помост → лестница).
      if (profile && previous >= 0 && t > EPS && t < 1 - EPS) {
        const up = y0 > previousY;
        if (Math.abs(y0 - previousY) > STEP_TOL && !isStepBlock(map, up ? i : previous)) {
          // Уступ без рампы: верхняя кромка и полшага с низкой стороны. Не растягиваем
          // подъём/спуск на весь путь до следующей площадки.
          const low = up ? previous : i;
          const mid = (t + (up ? previousT : tNext)) / 2;
          const x = a.x + dx * mid;
          const z = a.z + dz * mid;
          const foot = { x, y: surfaceY(map, meta, low, x, z), z };
          if (up && !samePoint(profile[profile.length - 1] as Vec3, foot)) profile.push(foot);
          profile.push({ x: x0, y: Math.max(previousY, y0), z: z0 });
          if (!up) profile.push(foot);
        } else if (meta.rampOf[previous] !== meta.rampOf[i]) {
          profile.push({ x: x0, y: y0, z: z0 });
        }
      }
      previous = i;
      previousT = t;
      previousY = y1;
      const run = planar * (tNext - t);
      const rise = y1 - y0;
      const ds = Math.sqrt(run * run + rise * rise);
      let k = 1;
      if (mods.difficult || mods.costFactor) {
        const mx = (x0 + x1) / 2;
        const mz = (z0 + z1) / 2;
        const mp = { x: mx, y: surfaceY(map, meta, i, mx, mz), z: mz };
        if (mods.difficult?.(mp)) k = 2;
        if (mods.costFactor) k = Math.max(k, mods.costFactor(mp));
      }
      total += ds * k - run;
    }
    if (tNext >= 1) break;
    if (Math.abs(tMaxX - tMaxZ) < 1e-12) {
      cx += stepX;
      cz += stepZ;
      tMaxX += tDeltaX;
      tMaxZ += tDeltaZ;
    } else if (tMaxX < tMaxZ) {
      cx += stepX;
      tMaxX += tDeltaX;
    } else {
      cz += stepZ;
      tMaxZ += tDeltaZ;
    }
    t = tNext;
  }
  return total;
}

/**
 * Стоимость перемещения по точкам пути (м): длина вдоль поверхности (3D), труднопроходимая местность ×2,
 * отрезок по `climbLinks` — 3D-длина × множитель лазания (лестница ×2).
 */
export function pathCost(map: CompiledMap, points: Vec3[], mods: PathCostMods = {}): number {
  return measurePath(map, points, mods);
}

function measurePath(map: CompiledMap, points: Vec3[], mods: PathCostMods, profile?: Vec3[]): number {
  if (points.length < 2) return 0;
  const meta = mapMeta(map);
  profile?.push(points[0] as Vec3);
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i] as Vec3;
    const b = points[i + 1] as Vec3;
    const link = meta.links.length > 0 ? matchLink(meta, a, b) : undefined;
    if (link) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      total += link.factor * Math.sqrt(dx * dx + dy * dy + dz * dz);
    } else total += walkSurface(map, meta, a, b, mods, profile);
    profile?.push(b);
  }
  return total;
}
