/**
 * Браши карты → модульные куски KayKit Dungeon (чистые функции, без three): список размещений `KitPlacement`
 * с целевым боксом в мире. Сборщик (`buildMap.ts`) вписывает бокс модели в целевой бокс после поворота.
 *
 * Правила (решения B4, подробно — в отчёте):
 * - пол: плитки `floor_tile_small` 2 × 2 м по сетке 2 м от угла браша; варианты (трещины, сорняки) по детерминированному
 *   хэшу, ближе к стенам с плющом — больше сорняков; за стенами (подход) — земляные плитки; плиты оссуария —
 *   плитки центром в браше `crypt_slabs` + решётка склепа; плитки под стенами и галереей не ставятся;
 * - стены: прогон по длинной оси режется на куски 4 м / 2 м / 1,07 м с общим масштабом в пределах ±10 %;
 *   толщина вписывается в браш (масштаб толщины свободный); выше 4,4 м — цоколь `floor_foundation_front` под стеной 4 м
 *   (без вертикального растяжения кладки); парапеты (≤ 1,2 м) — балюстрада `barrier`/`barrier_half`;
 * - опоры 1 × 1 м (стены-опоры арки и колонны) — `pillar`, вписанный в браш (колонна — штучный кусок, не модуль сетки);
 * - платформа (галерея): верх — плитки по сетке 2 м; видимые грани (снаружи ниже верха на ≥ 0,5 м) — стены 4 м,
 *   утопленные в пол так, что карниз совпадает с верхом; у щебня обвала — `wall_broken`;
 * - лестница: процедурные ступени (`proc:stairs`) — у KayKit только 45°-лестницы, а у карты 20°;
 * - щебень — `rubble_half`, рухнувший блок — `floor_foundation_allsides`.
 */
import type { CompiledMap, MapBrush, Vec3 } from '@luprodo/rules';
import { groundHeightAt } from '@luprodo/rules';
import type { MaterialKind } from './materials/palette';

export function spireBiome(id: string) {
  if (!id.startsWith('spire_')) return undefined;
  if (id.startsWith('spire_catwalks')) return 'spireCatwalks';
  if (id.startsWith('spire_crucible')) return 'spireCrucible';
  if (id.startsWith('spire_prism')) return 'spirePrism';
  if (id.startsWith('spire_pinnacle')) return 'spirePinnacle';
  return 'spireVault'; // spire_vault and unrecognised tower floors
}
export type SpireBiome = NonNullable<ReturnType<typeof spireBiome>>;

// Instance colours multiply the dungeon atlas. Keep the playing surface lighter
// and less saturated than the shafts and metalwork around it.
const spireTiles: Record<SpireBiome, readonly [string, string]> = {
  spireVault: ['#dac8b8', '#cebcb1'],
  spireCatwalks: ['#c5bfca', '#b6b2c1'],
  spireCrucible: ['#d6b3a5', '#c8a898'],
  spirePrism: ['#bdc9db', '#cbbde1'],
  spirePinnacle: ['#dbced4', '#d2bfd1'],
};

function tintSpire(p: KitPlacement, material: string, biome: SpireBiome) {
  const floor = p.kind === 'ground';
  if (material === 'brass') p.tint = floor ? '#deb97e' : '#c99158';
  else if (material === 'crystal') p.tint = floor ? '#bcbde4' : '#937ec4';
  else if (!floor) {
    if (material === 'basalt' || material === 'seal_basalt') p.tint = '#716779';
    else if (material === 'crucible_copper') p.tint = '#b37754';
    else if (material === 'prism_glass') p.tint = '#9286bb';
    else p.tint = '#8d8295';
  } else if (material === 'arcaneTile') p.tint = '#b3b0cb';
  else p.tint = spireTiles[biome][hash01(`${p.box.min.x}:${p.box.min.z}`) < 0.5 ? 0 : 1];
}

export interface Box3Like {
  min: Vec3;
  max: Vec3;
}

export interface KitPlacement {
  /** Ключ каталога (`kaykit-dungeon/wall_half`) или процедурный кусок `proc:<имя>`. */
  piece: string;
  /** Целевой бокс в мире: в него вписывается бокс модели после поворота. */
  box: Box3Like;
  /** Поворот модели вокруг Y до вписывания, рад (кратно π/2). */
  rotY: number;
  kind: MaterialKind;
  /** Множитель цвета (перекраска в палитру). */
  tint?: string;
  /** Модуль сетки: горизонтальный масштаб должен быть в пределах ±10 % (проверяется тестом). */
  modular?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Браш-источник. */
  brush?: string;
  /** Группа прозрачного выреза препятствий (occlusion cutaway): сегмент стены, колонна, плющ. */
  occluder?: string;
  /** Для процедурных кусков: параметры. */
  params?: Record<string, number>;
  /**
   * Свободная постановка (декор): низ-центр бокса модели — в точку `at`, равномерный масштаб `scale`
   * (вместо вписывания в `box`; `box` тогда — только оценка занимаемого места).
   */
  at?: Vec3;
  scale?: number;
}

/** Номинальные размеры кусков кита (по `catalog.json`, ось X — длина, Y — высота, Z — толщина/глубина). */
export const KIT_SIZE: Record<string, [number, number, number]> = {
  'kaykit-dungeon/floor_tile_small': [2, 0.15, 2],
  'kaykit-dungeon/floor_tile_small_broken_A': [2, 0.15, 2],
  'kaykit-dungeon/floor_tile_small_broken_B': [2, 0.15, 2],
  'kaykit-dungeon/floor_tile_small_weeds_A': [2, 0.295, 2],
  'kaykit-dungeon/floor_tile_small_weeds_B': [2, 0.295, 2],
  'kaykit-dungeon/floor_dirt_small_A': [2, 0.186, 2],
  'kaykit-dungeon/floor_dirt_small_B': [2, 0.189, 2],
  'kaykit-dungeon/floor_dirt_small_C': [2, 0.209, 2],
  'kaykit-dungeon/floor_dirt_small_weeds': [2, 0.295, 2],
  'kaykit-dungeon/floor_tile_grate': [4, 1.03, 2],
  'kaykit-dungeon/wall': [4, 4, 1],
  'kaykit-dungeon/wall_half': [2, 4, 1],
  'kaykit-dungeon/wall_cracked': [4, 4, 1.259],
  'kaykit-dungeon/wall_broken': [4, 4, 1],
  'kaykit-dungeon/wall_arched': [4, 4, 1],
  'kaykit-dungeon/wall_window_open': [4, 4, 1],
  'kaykit-dungeon/wall_archedwindow_open': [4, 4, 1],
  'kaykit-dungeon/wall_endcap': [1.067, 4, 1],
  'kaykit-dungeon/floor_foundation_front': [2, 2, 2.1],
  'kaykit-dungeon/floor_foundation_allsides': [2.2, 2, 2.2],
  'kaykit-dungeon/barrier': [4, 1.1, 0.5],
  'kaykit-dungeon/barrier_half': [2, 1.1, 0.5],
  'kaykit-dungeon/column': [0.7, 1.4, 0.7],
  'kaykit-dungeon/pillar': [1.5, 4, 1.5],
  'kaykit-dungeon/rubble_half': [4, 3.5, 3],
};

export const GRID = 2;
export const SCALE_TOLERANCE = 0.1;
const WALL_HEIGHT = 4;

// ─── Детерминированный хэш ───────────────────────────────────────────────────

/** Хэш строки в [0, 1) (FNV-1a + перемешивание): варианты кусков стабильны между запусками. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Детерминированный ГПСЧ (mulberry32) из строки. */
export function rngFrom(seed: string): () => number {
  let a = Math.floor(hash01(seed) * 4294967296) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Нарезка прогона ─────────────────────────────────────────────────────────

/**
 * Разбить длину `L` на куски номинальных размеров `units` (по убыванию) с общим масштабом в пределах `±tol`.
 * Сначала точный масштаб (единая сетка), затем минимум кусков. `null` — разбиения нет (тогда вызывающий растягивает один кусок).
 */
export function segmentRun(L: number, units: readonly number[], tol = SCALE_TOLERANCE): number[] | null {
  if (L <= 1e-6) return [];
  const u = [...units].sort((a, b) => b - a);
  let best: { counts: number[]; n: number; err: number } | null = null;
  const maxN = Math.ceil(L / (Math.min(...u) * (1 - tol))) + 1;
  const counts = new Array<number>(u.length).fill(0);
  const rec = (i: number, sum: number, n: number) => {
    if (n > maxN) return;
    if (i === u.length) {
      if (n === 0) return;
      const s = L / sum;
      if (Math.abs(s - 1) > tol + 1e-9) return;
      const err = Math.abs(s - 1);
      if (!best || err < best.err - 1e-9 || (Math.abs(err - best.err) < 1e-9 && n < best.n))
        best = { counts: [...counts], n, err };
      return;
    }
    const unit = u[i] as number;
    for (let k = 0; sum + k * unit <= L * (1 + tol) + unit && n + k <= maxN; k++) {
      counts[i] = k;
      rec(i + 1, sum + k * unit, n + k);
    }
    counts[i] = 0;
  };
  rec(0, 0, 0);
  if (!best) return null;
  const b = best as { counts: number[] };
  // Порядок: крупные куски, мелкие — между ними (симметричнее смотрится).
  const out: number[] = [];
  u.forEach((unit, i) => {
    for (let k = 0; k < (b.counts[i] as number); k++) out.push(unit);
  });
  return interleave(out);
}

function interleave(pieces: number[]): number[] {
  if (pieces.length < 3) return pieces;
  const big = pieces.filter((p) => p === pieces[0]);
  const small = pieces.filter((p) => p !== pieces[0]);
  const out: number[] = [];
  const step = big.length / (small.length + 1);
  let si = 0;
  for (let i = 0; i < big.length; i++) {
    out.push(big[i] as number);
    if (si < small.length && i + 1 >= Math.round(step * (si + 1))) out.push(small[si++] as number);
  }
  while (si < small.length) out.push(small[si++] as number);
  return out;
}

/** Нарезка с запасным вариантом: если ±tol не выходит — один кусок ближайшего размера. */
export function segmentOrStretch(L: number, units: readonly number[]): { len: number; nominal: number }[] {
  const seg = segmentRun(L, units);
  if (seg) {
    const sum = seg.reduce((a, b) => a + b, 0);
    return seg.map((n) => ({ nominal: n, len: (n * L) / sum }));
  }
  const nominal = [...units].sort((a, b) => Math.abs(a - L) - Math.abs(b - L))[0] as number;
  return [{ nominal, len: L }];
}

// ─── Пол ─────────────────────────────────────────────────────────────────────

const area = (b: Box3Like) => (b.max.x - b.min.x) * (b.max.z - b.min.z);
function overlapXZ(a: Box3Like, b: Box3Like): number {
  const w = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
  const d = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
  return w > 0 && d > 0 ? w * d : 0;
}
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Расстояние по горизонтали от точки до ближайшей стены (браш `wall`, не парапет). */
function distToWalls(brushes: readonly MapBrush[], x: number, z: number, tag?: string): number {
  let d = Number.POSITIVE_INFINITY;
  for (const b of brushes) {
    if (b.kind !== 'wall' || b.max.y - b.min.y < 1.2) continue;
    if (tag && !b.tags?.includes(tag)) continue;
    const dx = Math.max(b.min.x - x, 0, x - b.max.x);
    const dz = Math.max(b.min.z - z, 0, z - b.max.z);
    d = Math.min(d, Math.hypot(dx, dz));
  }
  return d;
}

/** Покрыт ли бокс плитки целиком высокими брашами (стены, галерея) — тогда плитку не видно. */
function hiddenUnder(brushes: readonly MapBrush[], tile: Box3Like, floorTop: number): boolean {
  let covered = 0;
  for (const b of brushes) {
    if (b.kind === 'floor' || b.max.y <= floorTop + 0.3) continue;
    if (b.min.y > floorTop + 0.3) continue;
    covered += overlapXZ(b, tile);
  }
  return covered >= area(tile) - 1e-6;
}

const FLOOR_VARIANTS = [
  'kaykit-dungeon/floor_tile_small',
  'kaykit-dungeon/floor_tile_small',
  'kaykit-dungeon/floor_tile_small',
  'kaykit-dungeon/floor_tile_small_broken_A',
  'kaykit-dungeon/floor_tile_small_broken_B',
] as const;
const WEED_VARIANTS = ['kaykit-dungeon/floor_tile_small_weeds_A', 'kaykit-dungeon/floor_tile_small_weeds_B'] as const;
const DIRT_VARIANTS = [
  'kaykit-dungeon/floor_dirt_small_A',
  'kaykit-dungeon/floor_dirt_small_B',
  'kaykit-dungeon/floor_dirt_small_C',
  'kaykit-dungeon/floor_dirt_small_weeds',
] as const;

/**
 * Все 4 земляные плитки KayKit имеют общую основу [-0.10..+0.02] (0.12 м) и разный верх (бугорок или трава).
 * Масштабируем по высоте с единым коэффициентом `0.72` от `top - 0.145`, чтобы:
 * - периметр всех 4 вариантов (включая `weeds`) состыковался строго на `top - 0.0586` без щелей и перепадов;
 * - мощёная дорога (`floor_tile_small`, верх `top = 0`, кромка `-0.030`) чётко возвышалась над лугом без Z-fighting;
 * - низ плиток (`-0.145`) лежал выше земляной подложки бэкдропа (`-0.17`).
 */
function dirtTileBox(piece: string, tile: Box3Like, top: number): Box3Like {
  const nominalH = KIT_SIZE[piece]?.[1] ?? 0.19;
  const minY = top - 0.145;
  return {
    min: v(tile.min.x, minY, tile.min.z),
    max: v(tile.max.x, minY + nominalH * 0.72, tile.max.z),
  };
}

/** Внутренность двора — внутри прямоугольника, ограниченного стенами (по брашам стен). */
function courtyardRect(brushes: readonly MapBrush[], w: number, d: number): Box3Like {
  let minZ = 0;
  for (const b of brushes) {
    // Южная стена — длинная по X, ближе к z = 0: двор начинается за ней.
    if (b.kind === 'wall' && b.material !== 'void' && b.max.x - b.min.x > w / 4 && b.min.z < d / 2)
      minZ = Math.max(minZ, b.max.z);
  }
  return { min: v(0, 0, minZ), max: v(w, 0, d) };
}

/** Тона плит двора: выгоревший известняк разной свежести (плиты не сливаются в одну плоскость). */
/** Тон плиты 2 × 2 м: разброс заметнее рисунка кита — сетка 2 м читается. */
const FLOOR_TONES = ['#f6e2bf', '#e6cb9f', '#d5bb93', '#efd5ab', '#dccab0', '#e1c494'];
const CARPET_TONES = ['#a8323e', '#982a36', '#b03844'];
const MEADOW_TONES = ['#7c8d5e', '#718254', '#889668', '#6d7d52'];
const RUNIC_TONES = ['#c7d4ee', '#b8c8e6', '#d4dff5'];

function floorTiles(map: CompiledMap, b: MapBrush, out: KitPlacement[], spire: boolean): void {
  const brushes = map.def.brushes;
  const crypt = brushes.find((o) => o !== b && o.kind === 'floor' && o.tags?.includes('ossuary'));
  if (b.tags?.includes('ossuary') || b.tags?.includes('carpet') || b.tags?.includes('road')) return;
  const carpets = brushes.filter((o) => o !== b && o.kind === 'floor' && o.tags?.includes('carpet'));
  const roads = brushes.filter((o) => o !== b && o.kind === 'floor' && o.tags?.includes('road'));
  const isIndoor =
    spire || b.tags?.includes('indoor') || map.def.lighting.mood?.includes('indoor') || b.material === 'astral_marble';
  const isMeadow = !spire && b.tags?.includes('meadow');
  const yard = courtyardRect(brushes, map.def.size.w, map.def.size.d);
  const w = b.max.x - b.min.x;
  const d = b.max.z - b.min.z;
  const xs = segmentOrStretch(w, [GRID]);
  const zs = segmentOrStretch(d, [GRID]);
  const top = b.max.y;
  // Решётка склепа: 4 × 2 м в середине плит оссуария, по сетке пола.
  let grate: Box3Like | null = null;
  if (crypt) {
    const cx = (crypt.min.x + crypt.max.x) / 2;
    const gx = b.min.x + Math.round((cx - 2 - b.min.x) / GRID) * GRID;
    const gz = b.min.z + Math.floor((crypt.min.z - b.min.z) / GRID) * GRID;
    grate = { min: v(gx, top - 1.03, gz), max: v(gx + 4, top, gz + 2) };
    out.push({
      piece: 'kaykit-dungeon/floor_tile_grate',
      box: grate,
      rotY: 0,
      kind: 'ground',
      tint: '#b9ab92',
      modular: true,
      brush: crypt.id,
      receiveShadow: true,
    });
  }
  let z0 = b.min.z;
  for (const zz of zs) {
    let x0 = b.min.x;
    for (const xx of xs) {
      const tile: Box3Like = { min: v(x0, top - 0.15, z0), max: v(x0 + xx.len, top, z0 + zz.len) };
      const cx = x0 + xx.len / 2;
      const cz = z0 + zz.len / 2;
      x0 += xx.len;
      if (hiddenUnder(brushes, tile, top)) continue;
      if (grate && overlapXZ(grate, tile) > 1e-6) continue;
      const occupied = brushes.some((o) => o.kind !== 'floor' && overlapXZ(o, tile) > 0);
      const key = `${b.id}:${cx.toFixed(2)}:${cz.toFixed(2)}`;
      const r = hash01(key);
      const dirt = DIRT_VARIANTS[Math.floor(r * (occupied ? 3 : 4))] as string;
      const rot = Math.floor(hash01(`${key}:r`) * 4) * (Math.PI / 2);
      if (!isIndoor && !isMeadow && cz < yard.min.z - 0.25) {
        out.push({
          piece: dirt,
          box: dirtTileBox(dirt, tile, top),
          rotY: rot,
          kind: 'ground',
          tint: '#c7a983',
          modular: true,
          brush: b.id,
          receiveShadow: true,
        });
        continue;
      }
      const inCarpet = carpets.some((c) => overlapXZ(c, tile) >= area(tile) * 0.5);
      if (inCarpet) {
        out.push({
          piece: 'kaykit-dungeon/floor_tile_small',
          box: { min: v(tile.min.x, top - 0.15, tile.min.z), max: v(tile.max.x, top, tile.max.z) },
          rotY: 0,
          kind: 'cloth',
          tint: CARPET_TONES[Math.floor(hash01(`${key}:t`) * CARPET_TONES.length)] as string,
          modular: true,
          brush: b.id,
          receiveShadow: true,
        });
        continue;
      }
      const inRoad = roads.some((rd) => overlapXZ(rd, tile) >= area(tile) * 0.5);
      if (isMeadow && !inRoad) {
        out.push({
          piece: dirt,
          box: dirtTileBox(dirt, tile, top),
          rotY: rot,
          kind: 'meadow',
          tint: MEADOW_TONES[Math.floor(hash01(`${key}:t`) * MEADOW_TONES.length)] as string,
          modular: true,
          brush: b.id,
          receiveShadow: true,
        });
        continue;
      }
      const inCrypt = crypt && overlapXZ(crypt, tile) >= area(tile) * 0.5;
      const ivyNear = isIndoor ? Number.POSITIVE_INFINITY : distToWalls(brushes, cx, cz, 'ivy');
      const weedChance = isIndoor ? 0 : ivyNear < 1.6 ? 0.55 : ivyNear < 3.5 ? 0.18 : 0.04;
      let piece: string;
      if (!occupied && !inCrypt && hash01(`${key}:w`) < weedChance)
        piece = WEED_VARIANTS[Math.floor(r * WEED_VARIANTS.length)] as string;
      else
        piece = isIndoor
          ? 'kaykit-dungeon/floor_tile_small'
          : (FLOOR_VARIANTS[Math.floor(r * FLOOR_VARIANTS.length)] as string);
      const weeds = piece.includes('weeds');
      out.push({
        piece,
        box: { min: v(tile.min.x, top - 0.15, tile.min.z), max: v(tile.max.x, weeds ? top + 0.145 : top, tile.max.z) },
        rotY: rot,
        kind: 'ground',
        tint: isIndoor
          ? map.def.id === 'throneHall'
            ? (x0 + z0) % 4
              ? '#bcb0bd'
              : '#dad2d2'
            : (x0 + z0) % 4
              ? '#b3c1dc'
              : '#cbd7ed'
          : inCrypt
            ? '#a79e8e'
            : (FLOOR_TONES[Math.floor(hash01(`${key}:t`) * FLOOR_TONES.length)] as string),
        modular: true,
        brush: inCrypt && crypt ? crypt.id : b.id,
        receiveShadow: true,
      });
    }
    z0 += zz.len;
  }
}

// ─── Стены и парапеты ────────────────────────────────────────────────────────

interface Run {
  /** Ось длины: 'x' или 'z'. */
  axis: 'x' | 'z';
  start: number;
  len: number;
  /** Поперечные границы (толщина). */
  across: [number, number];
  y0: number;
  y1: number;
}

/** Куски прогона стены по длине: (начало, длина, номинал). */
function runPieces(run: Run, units: readonly number[]) {
  const segs = segmentOrStretch(run.len, units);
  const out: { start: number; len: number; nominal: number }[] = [];
  let s = run.start;
  for (const g of segs) {
    out.push({ start: s, len: g.len, nominal: g.nominal });
    s += g.len;
  }
  return out;
}

function runBox(run: Run, start: number, len: number, y0: number, y1: number, across = run.across): Box3Like {
  return run.axis === 'x'
    ? { min: v(start, y0, across[0]), max: v(start + len, y1, across[1]) }
    : { min: v(across[0], y0, start), max: v(across[1], y1, start + len) };
}

const WALL_4 = ['kaykit-dungeon/wall', 'kaykit-dungeon/wall', 'kaykit-dungeon/wall_cracked'] as const;

function wallPieces(
  b: MapBrush,
  out: KitPlacement[],
  ctx: { mapD: number; brushes: MapBrush[]; indoor: boolean },
): void {
  const w = b.max.x - b.min.x;
  const d = b.max.z - b.min.z;
  const h = b.max.y - b.min.y;
  const axis: 'x' | 'z' = w >= d ? 'x' : 'z';
  const rotY = axis === 'x' ? 0 : Math.PI / 2;
  const run: Run = {
    axis,
    start: axis === 'x' ? b.min.x : b.min.z,
    len: axis === 'x' ? w : d,
    across: axis === 'x' ? [b.min.z, b.max.z] : [b.min.x, b.max.x],
    y0: b.min.y,
    y1: b.max.y,
  };
  // A north/south run owns its corner. Shorten the cross run, not the map collider.
  if (axis === 'x' && h > 1.2)
    for (const side of ctx.brushes) {
      if (side.kind !== 'wall' || side.max.z - side.min.z <= 1.6 || side.min.y !== b.min.y || overlapXZ(side, b) <= 0)
        continue;
      if (side.min.x <= b.min.x) {
        run.start = side.max.x;
        run.len = b.max.x - run.start;
      }
      if (side.max.x >= b.max.x) run.len = side.min.x - run.start;
    }
  if (h <= 1.2) {
    // Парапет / балюстрада; столбик 0,7 м добирает короткие пролёты (2,5 м = 2 + 0,7 при масштабе 0,93).
    // На уровне земли утапливаем основание в грунт на 8 см, чтобы вдоль кромки луга не было щели.
    const parapetMinY = b.min.y <= 0.01 ? b.min.y - 0.08 : b.min.y;
    for (const p of runPieces(run, [4, 2, 0.7])) {
      const post = p.nominal < 1;
      out.push({
        piece:
          p.nominal === 4 ? 'kaykit-dungeon/barrier' : post ? 'kaykit-dungeon/column' : 'kaykit-dungeon/barrier_half',
        box: runBox(run, p.start, p.len, parapetMinY, b.max.y),
        rotY,
        kind: 'stone',
        tint: '#f0d6a6',
        modular: true,
        brush: b.id,
        castShadow: true,
        receiveShadow: true,
      });
    }
    return;
  }
  // Северная стена над галереей: окна с аркой (видно небо и башни за стеной).
  const north = axis === 'x' && b.min.z > ctx.mapD * 0.75;
  const tallOccluder = h > 1.8;
  const segId = (start: number) => `${b.id}:s${Math.floor(Math.max(0, start - run.start) / 8)}`;
  let wallY0 = b.min.y;
  if (h > WALL_HEIGHT + 0.4) {
    wallY0 = b.max.y - WALL_HEIGHT;
    // Цоколь под стеной: 2 м кусками.
    for (const p of runPieces(run, [2])) {
      out.push({
        piece: 'kaykit-dungeon/floor_foundation_front',
        box: runBox(run, p.start, p.len, b.min.y, wallY0),
        rotY,
        kind: 'stone',
        tint: PAL_STONE_DARK,
        modular: true,
        brush: b.id,
        ...(tallOccluder ? { occluder: segId(p.start) } : {}),
        castShadow: true,
        receiveShadow: true,
      });
    }
  }
  const wallH = Math.min(WALL_HEIGHT, b.max.y - wallY0);
  for (const [i, p] of runPieces(run, [4, 2]).entries()) {
    const key = `${b.id}:${i}`;
    let piece: string;
    if (p.nominal === 2) piece = 'kaykit-dungeon/wall_half';
    else if (ctx.indoor) piece = 'kaykit-dungeon/wall';
    else if (north && i % 2 === 1) piece = 'kaykit-dungeon/wall_archedwindow_open';
    else if (!north && hash01(`${key}:win`) < 0.18) piece = 'kaykit-dungeon/wall_window_open';
    else piece = WALL_4[Math.floor(hash01(key) * WALL_4.length)] as string;
    out.push({
      piece,
      box: runBox(run, p.start, p.len, wallY0, wallY0 + wallH),
      rotY: rotY + (hash01(`${key}:flip`) < 0.5 ? 0 : Math.PI),
      kind: 'stone',
      tint: PAL_STONE,
      modular: true,
      brush: b.id,
      ...(tallOccluder ? { occluder: segId(p.start) } : {}),
      castShadow: true,
      receiveShadow: true,
    });
  }
}

const PAL_STONE = '#f3cf98';
const PAL_STONE_DARK = '#c9a675';

function pillarPiece(b: MapBrush, out: KitPlacement[]): void {
  const inset = b.material === 'imperial_column' ? 0.096 : 0;
  const trim = inset ? 0.71 : 0;
  out.push({
    piece: 'kaykit-dungeon/pillar',
    box: {
      min: v(b.min.x + inset, b.min.y + trim, b.min.z + inset),
      max: v(b.max.x - inset, b.max.y - trim, b.max.z - inset),
    },
    rotY: 0,
    kind: 'stone',
    tint: PAL_STONE,
    brush: b.id,
    ...(b.max.y - b.min.y > 1.8 ? { occluder: b.id } : {}),
    castShadow: true,
    receiveShadow: true,
    ...(b.tags?.includes('broken') ? { params: { broken: 1 } } : {}),
  });
}

// ─── Платформа (галерея) ─────────────────────────────────────────────────────

function platformPieces(map: CompiledMap, b: MapBrush, out: KitPlacement[], spire: boolean): void {
  const top = b.max.y;
  const brushes = map.def.brushes;
  const isRunic = b.tags?.includes('runic') || b.material === 'astral_tower';
  const isIndoor =
    map.def.lighting.mood?.includes('indoor') || brushes.some((o) => o.kind === 'floor' && o.tags?.includes('indoor'));
  const cleanTop = spire || isRunic || isIndoor || (b.tags?.includes('dais') ?? false);
  // Низкий подиум (≤ 1,2 м): каменное основание под плитами верха.
  // Tower daises have a continuous bronze-edged base in buildArena. The kit
  // normally omits a side facing out of the map (or a non-walkable void).
  if (!spire && top - b.min.y <= 1.2 && top - b.min.y >= 0.25) {
    out.push({
      piece: 'kaykit-dungeon/floor_foundation_allsides',
      box: { min: v(b.min.x, b.min.y, b.min.z), max: v(b.max.x, top - 0.15, b.max.z) },
      rotY: 0,
      kind: 'stone',
      tint: isRunic ? '#aebed9' : PAL_STONE_DARK,
      brush: b.id,
      castShadow: true,
      receiveShadow: true,
    });
  }
  // Верх — плитки по сетке 2 м от угла браша.
  const xs = segmentOrStretch(b.max.x - b.min.x, [GRID]);
  const zs = segmentOrStretch(b.max.z - b.min.z, [GRID]);
  let z0 = b.min.z;
  for (const zz of zs) {
    let x0 = b.min.x;
    for (const xx of xs) {
      const key = `${b.id}:${x0.toFixed(2)}:${z0.toFixed(2)}`;
      const r = hash01(key);
      const footprint = { min: v(x0, top - 0.15, z0), max: v(x0 + xx.len, top, z0 + zz.len) };
      if (hiddenUnder(brushes, footprint, top)) {
        x0 += xx.len;
        continue;
      }
      const hasWeed =
        !cleanTop && r < 0.12 && !brushes.some((o) => o !== b && o.max.y > top && overlapXZ(o, footprint) > 0);
      out.push({
        piece: hasWeed
          ? (WEED_VARIANTS[Math.floor(r * 16) % 2] as string)
          : cleanTop
            ? 'kaykit-dungeon/floor_tile_small'
            : (FLOOR_VARIANTS[Math.floor(r * 5)] as string),
        box: { min: v(x0, top - 0.15, z0), max: v(x0 + xx.len, hasWeed ? top + 0.145 : top, z0 + zz.len) },
        rotY: Math.floor(hash01(`${key}:r`) * 4) * (Math.PI / 2),
        kind: 'ground',
        tint: isRunic ? (RUNIC_TONES[Math.floor(r * RUNIC_TONES.length)] as string) : isIndoor ? '#cdbecc' : '#ecd3aa',
        modular: true,
        brush: b.id,
        receiveShadow: true,
      });
      x0 += xx.len;
    }
    z0 += zz.len;
  }
  if (spire) return;
  // Видимые грани: снаружи (0,25 м) поверхность ниже верха на ≥ 0,5 м и внутри карты.
  const W = map.def.size.w;
  const D = map.def.size.d;
  const faces: { axis: 'x' | 'z'; at: number; out: number; from: number; to: number; rot: number }[] = [
    { axis: 'x', at: b.min.z, out: -1, from: b.min.x, to: b.max.x, rot: 0 },
    { axis: 'x', at: b.max.z, out: 1, from: b.min.x, to: b.max.x, rot: Math.PI },
    { axis: 'z', at: b.min.x, out: -1, from: b.min.z, to: b.max.z, rot: Math.PI / 2 },
    { axis: 'z', at: b.max.x, out: 1, from: b.min.z, to: b.max.z, rot: -Math.PI / 2 },
  ];
  const step = map.def.cell;
  for (const f of faces) {
    // Прогоны видимых участков; признак «обвал» (рядом щебень) разрывает прогон.
    const runs: { from: number; to: number; broken: boolean }[] = [];
    for (let s = f.from; s < f.to - 1e-6; s += step) {
      const mid = s + step / 2;
      const ox = f.axis === 'x' ? mid : f.at + f.out * 0.25;
      const oz = f.axis === 'x' ? f.at + f.out * 0.25 : mid;
      if (ox < 0 || oz < 0 || ox > W || oz > D) continue;
      const g = groundHeightAt(map, ox, oz);
      if (!(g < top - 0.5)) continue;
      const broken = brushes.some(
        (r) =>
          r.kind === 'rubble' &&
          ox >= r.min.x - 0.01 &&
          ox <= r.max.x + 0.01 &&
          oz >= r.min.z - 0.01 &&
          oz <= r.max.z + 0.01,
      );
      const last = runs[runs.length - 1];
      if (last && Math.abs(last.to - s) < 1e-6 && last.broken === broken) last.to = s + step;
      else runs.push({ from: s, to: s + step, broken });
    }
    for (const r of runs) {
      // X fascias are emitted first and own the full corner square.
      if (f.axis === 'z')
        for (const p of out) {
          if (p.brush !== b.id || !p.piece.includes('/wall') || Math.abs(Math.sin(p.rotY)) > 0.5) continue;
          if (f.at < p.box.min.x - 1e-6 || f.at > p.box.max.x + 1e-6) continue;
          if (p.box.min.z <= r.from) r.from = Math.max(r.from, p.box.max.z);
          if (p.box.max.z >= r.to) r.to = Math.min(r.to, p.box.min.z);
        }
      if (r.to <= r.from) continue;
      const run: Run = {
        axis: f.axis,
        start: r.from,
        len: r.to - r.from,
        // Стена толщиной 1 м внутрь платформы; внешняя грань — на грани браша.
        across: f.out < 0 ? [f.at, f.at + 1] : [f.at - 1, f.at],
        y0: top - WALL_HEIGHT,
        y1: top,
      };
      for (const [i, p] of runPieces(run, [4, 2]).entries()) {
        const piece = r.broken
          ? 'kaykit-dungeon/wall_broken'
          : p.nominal === 2
            ? 'kaykit-dungeon/wall_half'
            : i % 2 === 0
              ? 'kaykit-dungeon/wall_arched'
              : 'kaykit-dungeon/wall';
        // Утапливаем основание подпорной стены ниже грунта (до подложки) и заводим верх внутрь толщины верхних плит,
        // чтобы по стыкам уступов (`ridge_n`/`ridge_s`, `gallery`) никогда не проглядывала щель неба или фона.
        const wallBottom = b.min.y <= 0.01 ? b.min.y - 0.25 : b.min.y - 0.08;
        const wallTop = top - 0.08;
        out.push({
          piece,
          box: runBox(run, p.start, p.len, wallBottom, wallTop),
          rotY: f.rot,
          kind: 'stone',
          tint: PAL_STONE,
          modular: Math.abs(p.len / p.nominal - 1) <= SCALE_TOLERANCE + 1e-6,
          brush: b.id,
          castShadow: true,
          receiveShadow: true,
        });
      }
    }
  }
}

// ─── Главная функция ─────────────────────────────────────────────────────────

/** Все размещения кита для карты. */
export function mapKit(map: CompiledMap): KitPlacement[] {
  const out: KitPlacement[] = [];
  const spire = spireBiome(map.def.id);
  const ctx = {
    mapD: map.def.size.d,
    brushes: spire ? map.def.brushes.filter((b) => b.material !== 'void') : map.def.brushes,
    indoor: !!spire || !!map.def.lighting.mood?.startsWith('indoor'),
  };
  for (const b of map.def.brushes) {
    if (b.material === 'void') continue;
    const first = out.length;
    const w = b.max.x - b.min.x;
    const d = b.max.z - b.min.z;
    switch (b.kind) {
      case 'floor':
        floorTiles(map, b, out, !!spire);
        break;
      case 'wall':
        if (w <= 1.6 && d <= 1.6) pillarPiece(b, out);
        else wallPieces(b, out, ctx);
        break;
      case 'pillar':
        pillarPiece(b, out);
        break;
      case 'platform':
        platformPieces(map, b, out, !!spire);
        break;
      case 'stairs':
      case 'ramp':
        out.push({
          piece:
            b.kind === 'ramp' || (map.def.id === 'throneHall' && (b.id === 'stairs_center' || b.id === 'stairs_throne'))
              ? 'proc:ramp'
              : 'proc:stairs',
          box: { min: b.min, max: b.max },
          rotY: ((b.rotY ?? 0) * Math.PI) / 180,
          kind: 'stone',
          tint: PAL_STONE,
          brush: b.id,
          castShadow: true,
          receiveShadow: true,
        });
        break;
      case 'rubble': {
        const along = w >= d ? 0 : Math.PI / 2;
        out.push({
          piece: 'kaykit-dungeon/rubble_half',
          box: {
            min: b.min,
            max: b.max,
          },
          rotY: along + (hash01(b.id) < 0.5 ? 0 : Math.PI),
          kind: 'stone',
          tint: '#f2d5a5',
          brush: b.id,
          castShadow: true,
          receiveShadow: true,
        });
        break;
      }
      case 'block':
        out.push({
          piece: 'kaykit-dungeon/floor_foundation_allsides',
          box: { min: b.min, max: b.max },
          rotY: 0,
          kind: 'stone',
          tint: PAL_STONE,
          brush: b.id,
          castShadow: true,
          receiveShadow: true,
        });
        break;
    }
    if (spire) for (let i = first; i < out.length; i++) tintSpire(out[i] as KitPlacement, b.material, spire);
  }
  if (spire) return out;
  if (map.def.id === 'astralBridge' || map.def.id === 'skyOrrery') {
    for (const p of out) {
      if (p.kind === 'stone') p.tint = '#b7c8ee';
      if (p.kind === 'ground')
        p.tint = RUNIC_TONES[Math.floor(hash01(`${p.box.min.x}:${p.box.min.z}`) * RUNIC_TONES.length)] as string;
    }
  }
  if (ctx.indoor)
    for (const p of out)
      if (p.kind === 'stone')
        p.tint = p.tint === PAL_STONE_DARK ? '#716886' : map.def.id === 'academyHall' ? '#bccbe3' : '#c2afbd';
  if (map.def.id === 'eclipseForge' || map.def.id === 'floodedArchive') {
    const forge = map.def.id === 'eclipseForge';
    const tones = forge ? ['#a78e94', '#998490', '#ae9292'] : ['#a5c7ce', '#bfced4', '#94baca'];
    for (const p of out) {
      if (p.kind === 'stone') p.tint = forge ? '#73596a' : '#829eb5';
      if (p.kind === 'ground')
        p.tint = tones[Math.floor(hash01(`${p.box.min.x}:${p.box.min.z}`) * tones.length)] as string;
    }
  }
  return out;
}

/** Масштаб куска по горизонтали (длина, глубина) после поворота — для проверки ±10 %. */
export function horizontalScale(p: KitPlacement): [number, number] | null {
  const size = KIT_SIZE[p.piece];
  if (!size) return null;
  const quarter = Math.round(p.rotY / (Math.PI / 2));
  const swap = Math.abs(quarter) % 2 === 1;
  const wx = p.box.max.x - p.box.min.x;
  const wz = p.box.max.z - p.box.min.z;
  return swap ? [wz / size[0], wx / size[2]] : [wx / size[0], wz / size[2]];
}
