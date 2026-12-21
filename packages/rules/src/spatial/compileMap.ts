/**
 * Компиляция карты (контракты §6): `MapDef` → `CompiledMap` (сетка 0,5 м, heightfield 2.5D, проходимость, блокеры).
 *
 * Соглашения (фиксирует A3):
 * - Клетка `i = row * cols + col`, `col = ⌊x / cell⌋` (ось X), `row = ⌊z / cell⌋` (ось Z). Центр клетки — `(col + ½)·cell`.
 * - Поверхности (`floor | platform | block | rubble | ramp | stairs`) берутся по **центру** клетки, побеждает самая высокая.
 *   Клетка без поверхностей — земля на `y = 0`.
 * - `ramp`/`stairs`: поверхность поднимается линейно от `min.y` до `max.y` в направлении `rotY` браша.
 *   `rotY` браша — в **градусах** (0 | 90 | 180 | 270, приводится по модулю 360; иное — ошибка данных):
 *   0 → +Z, 90 → +X, 180 → −Z, 270 → −X — та же ориентация, что у `facing` (контракты §2), но `facing`
 *   и `rotY` пропов — в **радианах** (0 → +Z, π/2 → +X).
 * - Препятствия (`wall | pillar`, пропы с `blocks`) закрывают каждую клетку, которую **пересекают** (даже тонкая стена).
 *   Препятствие, целиком утопленное под поверхностью клетки (опора под галереей), ходьбе не мешает.
 * - Блокеры LOS: все браши выше уровня земли (`max.y > 0,05`), кроме `ramp`/`stairs`, которые режутся на ступени
 *   по 0,5 м (верх ступени — поверхность у её нижнего края). У брашей `cover: 'full'` — степень решает геометрия лучей.
 *   Пропы: `blocks` — локальный бокс относительно `pos`, повёрнутый на `rotY` пропа (радианы); `cover` — **потолок**
 *   укрытия от этого блокера (бочка не даёт больше половинного). Открытая дверь/ворота и разрушенный проп — не блокеры.
 * - Детерминизм между JS-движками: только `+ − × ÷` и квадратный корень (IEEE-точные); hypot, sin, cos
 *   стандартом не зафиксированы до бита и могут различаться. Единственное исключение — поворот пропа на угол, не кратный 90° (см. `rightAngleSinCos`).
 */
import type { Vec3 } from '../types/core';
import type { CompiledMap, CoverLevel, MapBrush, MapDef, MapProp } from '../types/map';

const EPS = 1e-6;
/** Браши с верхом не выше этого уровня (пол на земле) лучи не перекрывают. */
const GROUND_BLOCKER_TOP = 0.05;
/** Лазание по приставной лестнице стоит ×2 (2024: каждый фут лазания — +1 фут), прыжок — ×1. */
export const CLIMB_COST_FACTOR: Readonly<Record<'ladder' | 'jump', number>> = { ladder: 2, jump: 1 };

const SURFACE_KINDS: ReadonlySet<MapBrush['kind']> = new Set([
  'floor',
  'platform',
  'block',
  'rubble',
  'ramp',
  'stairs',
]);
const OBSTACLE_KINDS: ReadonlySet<MapBrush['kind']> = new Set(['wall', 'pillar']);

/** Потолок укрытия у пропов по виду; прочие пропы с `blocks` — `full` (решает геометрия). */
const PROP_COVER: Readonly<Record<string, CoverLevel>> = {
  barrel: 'half',
  barrel_oil: 'half',
  crate: 'half',
  chest: 'half',
  debris: 'half',
  brazier: 'half',
  desk: 'half',
  throne: 'half',
  tree: 'half',
  bookshelf: 'threeQuarters',
  wagon: 'threeQuarters',
  boulder: 'threeQuarters',
  statue: 'threeQuarters',
};

/** Направленное ребро `climbLinks` между клетками. */
export interface LinkEdge {
  /** Индекс в `MapMeta.links`. */
  index: number;
  fromCell: number;
  toCell: number;
  /** Точки входа и выхода (x, z из данных; y — поверхность). */
  p0: Vec3;
  p1: Vec3;
  /** Стоимость ребра для A* (центры клеток, 3D, с множителем лазания). */
  cost: number;
  factor: number;
}

/** Производные данные навигации (кэшируются на `CompiledMap`, наружу не сериализуются). */
export interface MapMeta {
  cell: number;
  /** Индекс браша `ramp`/`stairs` в `def.brushes`, задающего поверхность клетки, иначе −1. */
  rampOf: Int32Array;
  difficult: Uint8Array;
  links: LinkEdge[];
  /** Исходящие рёбра-связи по клетке (только для клеток с `hasLink`). */
  linksFrom: Map<number, LinkEdge[]>;
  hasLink: Uint8Array;
  /** 1 — клетка является концом `climbLinks` (на неё не действует правило уступа для радиуса). */
  linkEnd: Uint8Array;
  /** Данные зазора по радиусу существа (A3 `nav`), кэш. */
  clearance: Map<number, ClearanceData>;
}

/** Зазор для радиуса существа (заполняет `nav`). */
export interface ClearanceData {
  /** 1 — войти нельзя: диск радиуса с центром в центре клетки задевает препятствие. */
  blocked: Uint8Array;
  /** 1 — любая точка клетки дальше радиуса от препятствий (точную проверку отрезка можно пропустить). */
  safe: Uint8Array;
  /** Смещения (dc, dr) клеток, чей квадрат ближе радиуса к квадрату клетки, парами. */
  near: Int32Array;
}

const metaCache = new WeakMap<CompiledMap, MapMeta>();

export function isRampKind(kind: MapBrush['kind']): boolean {
  return kind === 'ramp' || kind === 'stairs';
}

/** Направление подъёма рампы/лестницы: `rotY` (градусы) по модулю 360; не кратный 90° — ошибка данных. */
export function rampDirection(b: MapBrush): 0 | 90 | 180 | 270 {
  const raw: number = b.rotY ?? 0;
  const deg = ((raw % 360) + 360) % 360;
  if (deg === 0 || deg === 90 || deg === 180 || deg === 270) return deg;
  throw new Error(`rules.error.rampRotY: ${b.id} ${raw}`);
}

/** Доля подъёма рампы в точке (0 — нижний край, 1 — верхний). */
function rampT(b: MapBrush, x: number, z: number): number {
  let t: number;
  switch (rampDirection(b)) {
    case 90:
      t = (x - b.min.x) / (b.max.x - b.min.x);
      break;
    case 180:
      t = (b.max.z - z) / (b.max.z - b.min.z);
      break;
    case 270:
      t = (b.max.x - x) / (b.max.x - b.min.x);
      break;
    default:
      t = (z - b.min.z) / (b.max.z - b.min.z);
  }
  if (!Number.isFinite(t)) return 1;
  return Math.min(Math.max(t, 0), 1);
}

/** Высота поверхности рампы/лестницы в точке. */
export function rampY(b: MapBrush, x: number, z: number): number {
  return b.min.y + (b.max.y - b.min.y) * rampT(b, x, z);
}

function isDifficultBrush(b: MapBrush): boolean {
  return b.kind === 'rubble' || (b.tags?.includes('difficult') ?? false);
}

/** Диапазон индексов клеток, чьи центры лежат в [lo, hi]. */
function centerRange(lo: number, hi: number, cell: number, count: number): [number, number] {
  const a = Math.max(0, Math.ceil(lo / cell - 0.5 - EPS));
  const b = Math.min(count - 1, Math.floor(hi / cell - 0.5 + EPS));
  return [a, b];
}

/** Диапазон индексов клеток, которые интервал (lo, hi) пересекает с ненулевой площадью. */
function overlapRange(lo: number, hi: number, cell: number, count: number): [number, number] {
  const a = Math.max(0, Math.floor((lo + EPS) / cell));
  const b = Math.min(count - 1, Math.ceil((hi - EPS) / cell) - 1);
  return [a, b];
}

/**
 * Диапазон клеток для пропов с порогом перекрытия (`0,2 × cell`), чтобы касание края на пару сантиметров
 * не раздувало мебель/повозки на целую клетку 0,5 м. Непустой проп всегда закрывает хотя бы клетку центра.
 */
function propOverlapRange(lo: number, hi: number, cell: number, count: number): [number, number] {
  const inset = 0.2 * cell;
  const a = Math.max(0, Math.floor((lo + inset) / cell));
  const b = Math.min(count - 1, Math.ceil((hi - inset) / cell) - 1);
  if (a <= b) return [a, b];
  if (hi - lo <= EPS) return [1, 0];
  const mid = Math.floor(((lo + hi) * 0.5) / cell);
  if (mid < 0 || mid >= count) return [1, 0];
  return [mid, mid];
}

function propIsPassable(p: MapProp): boolean {
  if (p.state?.destroyed) return true;
  return p.state?.open === true && /door|gate/.test(p.kind);
}

const HALF_PI = Math.PI / 2;
/** cos/sin для углов, кратных 90° (с допуском 1e-9 рад). */
const RIGHT_ANGLES: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * cos и sin угла `rad`: для кратных 90° — точные 0/±1 (одинаково на всех движках, без хвостов вроде 6e-17).
 * Для прочих углов — cos/sin из `Math`: их результат не стандартизован до бита, поэтому пропы, повёрнутые
 * не на кратный 90° угол, могут давать различия в последних битах на разных движках.
 */
function rightAngleSinCos(rad: number): readonly [number, number] {
  const k = Math.round(rad / HALF_PI);
  if (Math.abs(rad - k * HALF_PI) < 1e-9) return RIGHT_ANGLES[((k % 4) + 4) % 4] as readonly [number, number];
  return [Math.cos(rad), Math.sin(rad)];
}

/** Мировой AABB локального бокса пропа (поворот `rotY` пропа в радианах, как `facing`). */
function propBox(p: MapProp, box: { min: Vec3; max: Vec3 }): { min: Vec3; max: Vec3 } {
  const [c, s] = rightAngleSinCos(p.rotY);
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

interface Raster {
  cols: number;
  rows: number;
  height: Float32Array;
  walkable: Uint8Array;
  rampOf: Int32Array;
  difficult: Uint8Array;
}

function validate(def: MapDef): void {
  const cell: number = def.cell;
  if (!Number.isFinite(cell) || cell <= 0) throw new Error(`rules.error.mapCell: ${def.id} ${cell}`);
  const { w, d } = def.size;
  if (!Number.isFinite(w) || !Number.isFinite(d) || w <= 0 || d <= 0) {
    throw new Error(`rules.error.mapSize: ${def.id} ${w}×${d}`);
  }
  for (const b of def.brushes) if (isRampKind(b.kind)) rampDirection(b);
}

function rasterize(def: MapDef): Raster {
  validate(def);
  const cell = def.cell;
  const cols = Math.max(1, Math.round(def.size.w / cell));
  const rows = Math.max(1, Math.round(def.size.d / cell));
  const n = cols * rows;
  const surf = new Float64Array(n).fill(Number.NEGATIVE_INFINITY);
  const rampOf = new Int32Array(n).fill(-1);
  const difficult = new Uint8Array(n);
  const walkable = new Uint8Array(n).fill(1);

  def.brushes.forEach((b, bi) => {
    if (!SURFACE_KINDS.has(b.kind)) return;
    const ramp = isRampKind(b.kind);
    const diff = isDifficultBrush(b);
    const [c0, c1] = centerRange(b.min.x, b.max.x, cell, cols);
    const [r0, r1] = centerRange(b.min.z, b.max.z, cell, rows);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * cols + c;
        const y = ramp ? rampY(b, (c + 0.5) * cell, (r + 0.5) * cell) : b.max.y;
        const cur = surf[i] as number;
        if (y > cur + EPS) {
          surf[i] = y;
          rampOf[i] = ramp ? bi : -1;
          difficult[i] = diff ? 1 : 0;
        } else if (y >= cur - EPS && diff) {
          difficult[i] = 1;
        }
      }
    }
  });

  const height = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = surf[i] as number;
    height[i] = s === Number.NEGATIVE_INFINITY ? 0 : s;
  }

  const block = (min: Vec3, max: Vec3, raiseHeight: boolean, isProp = false) => {
    const rangeFn = isProp ? propOverlapRange : overlapRange;
    const [c0, c1] = rangeFn(min.x, max.x, cell, cols);
    const [r0, r1] = rangeFn(min.z, max.z, cell, rows);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * cols + c;
        const top = height[i] as number;
        if (max.y <= top + EPS) continue; // утоплено под поверхностью
        walkable[i] = 0;
        if (raiseHeight) height[i] = max.y;
      }
    }
  };
  for (const b of def.brushes) if (OBSTACLE_KINDS.has(b.kind)) block(b.min, b.max, true);
  for (const p of def.props) {
    if (!p.blocks || propIsPassable(p)) continue;
    const box = propBox(p, p.blocks);
    block(box.min, box.max, false, true);
  }

  return { cols, rows, height, walkable, rampOf, difficult };
}

function rampSlices(b: MapBrush, cell: number): { min: Vec3; max: Vec3 }[] {
  const rot = rampDirection(b);
  const alongX = rot === 90 || rot === 270;
  const len = alongX ? b.max.x - b.min.x : b.max.z - b.min.z;
  const rise = b.max.y - b.min.y;
  if (len <= EPS || rise <= EPS) return [];
  const out: { min: Vec3; max: Vec3 }[] = [];
  const count = Math.ceil(len / cell - EPS);
  for (let k = 1; k < count; k++) {
    const tLow = (k * cell) / len;
    const tHigh = Math.min(((k + 1) * cell) / len, 1);
    const top = b.min.y + rise * tLow;
    if (top <= GROUND_BLOCKER_TOP) continue;
    let lo: number;
    let hi: number;
    if (rot === 0 || rot === 90) {
      const base = alongX ? b.min.x : b.min.z;
      lo = base + tLow * len;
      hi = base + tHigh * len;
    } else {
      const base = alongX ? b.max.x : b.max.z;
      lo = base - tHigh * len;
      hi = base - tLow * len;
    }
    out.push(
      alongX
        ? { min: { x: lo, y: b.min.y, z: b.min.z }, max: { x: hi, y: top, z: b.max.z } }
        : { min: { x: b.min.x, y: b.min.y, z: lo }, max: { x: b.max.x, y: top, z: hi } },
    );
  }
  return out;
}

function compileBlockers(def: MapDef): CompiledMap['blockers'] {
  const out: CompiledMap['blockers'] = [];
  for (const b of def.brushes) {
    if (isRampKind(b.kind)) {
      for (const s of rampSlices(b, def.cell)) out.push({ ...s, cover: 'full' });
      continue;
    }
    if (b.max.y <= GROUND_BLOCKER_TOP) continue;
    out.push({ min: { ...b.min }, max: { ...b.max }, cover: 'full' });
  }
  for (const p of def.props) {
    if (!p.blocks || propIsPassable(p)) continue;
    out.push({ ...propBox(p, p.blocks), cover: PROP_COVER[p.kind] ?? 'full', propId: p.id });
  }
  return out;
}

/** Индекс клетки под точкой или −1 вне карты. */
export function cellAt(map: CompiledMap, x: number, z: number): number {
  const cell = map.def.cell;
  const c = Math.floor(x / cell);
  const r = Math.floor(z / cell);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return -1;
  return r * map.cols + c;
}

/** Высота поверхности в точке внутри клетки `i` (рампа — точная, иначе высота клетки). */
export function surfaceY(map: CompiledMap, meta: MapMeta, i: number, x: number, z: number): number {
  if (i < 0) return 0;
  const r = meta.rampOf[i] as number;
  if (r >= 0) return rampY(map.def.brushes[r] as MapBrush, x, z);
  return map.height[i] as number;
}

function buildLinks(map: CompiledMap, meta: Pick<MapMeta, 'rampOf' | 'cell'>): LinkEdge[] {
  const links: LinkEdge[] = [];
  const cell = meta.cell;
  const center = (i: number) => ({ x: ((i % map.cols) + 0.5) * cell, z: (Math.floor(i / map.cols) + 0.5) * cell });
  for (const l of map.def.climbLinks ?? []) {
    const a = cellAt(map, l.from.x, l.from.z);
    const b = cellAt(map, l.to.x, l.to.z);
    if (a < 0 || b < 0 || a === b) continue;
    const ca = center(a);
    const cb = center(b);
    const factor = CLIMB_COST_FACTOR[l.kind];
    const ha = map.height[a] as number;
    const hb = map.height[b] as number;
    // не меньше октильного расстояния между клетками — эвристика A* остаётся допустимой
    const ddx = Math.abs(ca.x - cb.x);
    const ddz = Math.abs(ca.z - cb.z);
    const octile = Math.max(ddx, ddz) + (Math.SQRT2 - 1) * Math.min(ddx, ddz);
    const dh = ha - hb;
    const cost = Math.max(factor * Math.sqrt(ddx * ddx + ddz * ddz + dh * dh), octile);
    const yOf = (i: number, x: number, z: number) => {
      const r = meta.rampOf[i] as number;
      return r >= 0 ? rampY(map.def.brushes[r] as MapBrush, x, z) : (map.height[i] as number);
    };
    const pa = { x: l.from.x, y: yOf(a, l.from.x, l.from.z), z: l.from.z };
    const pb = { x: l.to.x, y: yOf(b, l.to.x, l.to.z), z: l.to.z };
    links.push({ index: links.length, fromCell: a, toCell: b, p0: pa, p1: pb, cost, factor });
    if (l.kind === 'ladder') links.push({ index: links.length, fromCell: b, toCell: a, p0: pb, p1: pa, cost, factor });
  }
  return links;
}

function makeMeta(map: CompiledMap, rampOf: Int32Array, difficult: Uint8Array): MapMeta {
  const base = { cell: map.def.cell, rampOf };
  const links = buildLinks(map, base);
  const linksFrom = new Map<number, LinkEdge[]>();
  const hasLink = new Uint8Array(map.cols * map.rows);
  const linkEnd = new Uint8Array(map.cols * map.rows);
  for (const e of links) {
    const list = linksFrom.get(e.fromCell);
    if (list) list.push(e);
    else linksFrom.set(e.fromCell, [e]);
    hasLink[e.fromCell] = 1;
    linkEnd[e.fromCell] = 1;
    linkEnd[e.toCell] = 1;
  }
  return { ...base, difficult, links, linksFrom, hasLink, linkEnd, clearance: new Map() };
}

/** Производные данные карты; для карт, собранных не через `compileMap` (или копий `{ ...map }`), считаются лениво. */
export function mapMeta(map: CompiledMap): MapMeta {
  let meta = metaCache.get(map);
  if (!meta) {
    const r = rasterize(map.def);
    meta = makeMeta(map, r.rampOf, r.difficult);
    metaCache.set(map, meta);
  }
  return meta;
}

export function compileMap(def: MapDef): CompiledMap {
  const r = rasterize(def);
  const map: CompiledMap = {
    def,
    height: r.height,
    walkable: r.walkable,
    cols: r.cols,
    rows: r.rows,
    blockers: compileBlockers(def),
  };
  metaCache.set(map, makeMeta(map, r.rampOf, r.difficult));
  return map;
}

/** Труднопроходимая местность из данных карты (`rubble` или метка `difficult` у верхней поверхности клетки). */
export function isDifficultTerrain(map: CompiledMap, p: Vec3): boolean {
  const i = cellAt(map, p.x, p.z);
  return i >= 0 && mapMeta(map).difficult[i] === 1;
}
