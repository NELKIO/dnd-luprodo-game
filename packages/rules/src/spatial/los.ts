/**
 * Линия видимости (контракты §6) и лучи силуэта цели: отрезки в 3D против боксов `CompiledMap.blockers`.
 *
 * Силуэт цели — пять точек: центр (`to.y + 0,9 м`) и четыре угла прямоугольника поперёк линии взгляда
 * (ширина 2 × `COVER_HALF_WIDTH`, высота ± `COVER_HALF_HEIGHT` от центра); лучи идут от глаз (`from.y + 1,5 м`).
 * Угол силуэта, оказавшийся внутри блокера (цель прижата к стене вдоль линии огня), подтягивается к оси цели.
 *
 * `hasLineOfSight` истинна, если хотя бы один из пяти лучей не перекрыт блокером с `cover: 'full'` — ровно
 * `coverBetween(...) !== 'full'` (2024: нельзя выбрать целью только того, кто за полным укрытием). Частичные блокеры
 * (бочка — `half`) обзор не закрывают, лишь дают укрытие.
 */
import type { Vec3 } from '../types/core';
import type { CompiledMap, CoverLevel } from '../types/map';

/** Высота глаз над опорой существа (м). */
export const EYE_HEIGHT = 1.5;
/** Высота центра цели над опорой (м). */
export const TARGET_CENTER_HEIGHT = 0.9;
/** Полуширина силуэта цели (м). */
export const COVER_HALF_WIDTH = 0.4;
/** Полувысота силуэта цели от её центра (м): углы на 0,2 и 1,6 м над опорой. */
export const COVER_HALF_HEIGHT = 0.7;
/** Шаги подтягивания угла силуэта к оси цели, если он оказался внутри блокера. */
const CORNER_PULL = [1, 0.75, 0.5, 0.25, 0] as const;

export interface SightOptions {
  /** Подъём начала луча над `from.y` (по умолчанию `EYE_HEIGHT`; 0 — точка происхождения AoE). */
  fromHeight?: number;
  /** Подъём конца луча над `to.y` (по умолчанию `TARGET_CENTER_HEIGHT`). */
  toHeight?: number;
}

/** 0 — ничего, 1 — half, 2 — threeQuarters, 3 — full. */
export type CoverRank = 0 | 1 | 2 | 3;
const RANK: Readonly<Record<CoverLevel, CoverRank>> = { half: 1, threeQuarters: 2, full: 3 };

interface BlockerSet {
  count: number;
  /** minX, minY, minZ, maxX, maxY, maxZ подряд. */
  box: Float64Array;
  rank: Uint8Array;
}

const setCache = new WeakMap<CompiledMap['blockers'], BlockerSet>();

export function blockerSet(map: CompiledMap): BlockerSet {
  const list = map.blockers;
  let set = setCache.get(list);
  if (!set) {
    const box = new Float64Array(list.length * 6);
    const rank = new Uint8Array(list.length);
    list.forEach((b, k) => {
      box.set([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z], k * 6);
      rank[k] = RANK[b.cover];
    });
    set = { count: list.length, box, rank };
    setCache.set(list, set);
  }
  return set;
}

const AXIS_EPS = 1e-12;
const OVERLAP_EPS = 1e-9;

/** Точка строго внутри какого-либо блокера. */
export function pointInsideBlocker(set: BlockerSet, x: number, y: number, z: number): boolean {
  const { box } = set;
  for (let o = 0; o < set.count * 6; o += 6) {
    if (
      x > (box[o] as number) &&
      x < (box[o + 3] as number) &&
      y > (box[o + 1] as number) &&
      y < (box[o + 4] as number) &&
      z > (box[o + 2] as number) &&
      z < (box[o + 5] as number)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Наибольший ранг укрытия среди блокеров, которые отрезок p→q пересекает на ненулевой длине
 * (касание грани или ребра не считается). Останавливается, как только достигнут `stopAt`.
 */
export function segmentCoverRank(
  set: BlockerSet,
  px: number,
  py: number,
  pz: number,
  qx: number,
  qy: number,
  qz: number,
  stopAt: CoverRank = 3,
): CoverRank {
  const dx = qx - px;
  const dy = qy - py;
  const dz = qz - pz;
  const ix = Math.abs(dx) > AXIS_EPS ? 1 / dx : 0;
  const iy = Math.abs(dy) > AXIS_EPS ? 1 / dy : 0;
  const iz = Math.abs(dz) > AXIS_EPS ? 1 / dz : 0;
  const { box, rank } = set;
  let best: CoverRank = 0;
  for (let k = 0; k < set.count; k++) {
    const r = rank[k] as CoverRank;
    if (r <= best) continue;
    const o = k * 6;
    let t0 = 0;
    let t1 = 1;
    // X
    const minX = box[o] as number;
    const maxX = box[o + 3] as number;
    if (ix === 0) {
      if (px <= minX || px >= maxX) continue;
    } else {
      let a = (minX - px) * ix;
      let b = (maxX - px) * ix;
      if (a > b) {
        const tmp = a;
        a = b;
        b = tmp;
      }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t1 - t0 <= OVERLAP_EPS) continue;
    }
    // Y
    const minY = box[o + 1] as number;
    const maxY = box[o + 4] as number;
    if (iy === 0) {
      if (py <= minY || py >= maxY) continue;
    } else {
      let a = (minY - py) * iy;
      let b = (maxY - py) * iy;
      if (a > b) {
        const tmp = a;
        a = b;
        b = tmp;
      }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t1 - t0 <= OVERLAP_EPS) continue;
    }
    // Z
    const minZ = box[o + 2] as number;
    const maxZ = box[o + 5] as number;
    if (iz === 0) {
      if (pz <= minZ || pz >= maxZ) continue;
    } else {
      let a = (minZ - pz) * iz;
      let b = (maxZ - pz) * iz;
      if (a > b) {
        const tmp = a;
        a = b;
        b = tmp;
      }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t1 - t0 <= OVERLAP_EPS) continue;
    }
    best = r;
    if (best >= stopAt) return best;
  }
  return best;
}

/** Подготовленные лучи силуэта (`sightRayRank`). */
export interface Sight {
  set: BlockerSet;
  ex: number;
  ey: number;
  ez: number;
  cx: number;
  cy: number;
  cz: number;
  /** Нижняя граница лучей силуэта по Y (`to.y + 0,05`), чтобы лучи не уходили в пол под целью. */
  minY: number;
  /** Полуширина силуэта вдоль горизонтали поперёк линии взгляда. */
  rx: number;
  rz: number;
}

export function prepareSight(map: CompiledMap, from: Vec3, to: Vec3, opts: SightOptions = {}): Sight {
  const ex = from.x;
  const ez = from.z;
  const hx = to.x - ex;
  const hz = to.z - ez;
  const hl = Math.sqrt(hx * hx + hz * hz);
  return {
    set: blockerSet(map),
    ex,
    ey: from.y + (opts.fromHeight ?? EYE_HEIGHT),
    ez,
    cx: to.x,
    cy: to.y + (opts.toHeight ?? TARGET_CENTER_HEIGHT),
    cz: to.z,
    minY: to.y + 0.05,
    rx: hl > 1e-9 ? (hz / hl) * COVER_HALF_WIDTH : COVER_HALF_WIDTH,
    rz: hl > 1e-9 ? (-hx / hl) * COVER_HALF_WIDTH : 0,
  };
}

/** Ранг укрытия луча `k` силуэта: 0 — к центру, 1–2 — нижние углы, 3–4 — верхние. */
export function sightRayRank(s: Sight, k: number): CoverRank {
  let tx = s.cx;
  let ty = s.cy;
  let tz = s.cz;
  if (k > 0) {
    const side = k % 2 === 1 ? -1 : 1;
    ty = k <= 2 ? Math.max(s.minY, s.cy - COVER_HALF_HEIGHT) : s.cy + COVER_HALF_HEIGHT;
    // Угол силуэта внутри стены/колонны рядом с целью — не часть тела: подтягиваем его к оси цели.
    for (const pull of CORNER_PULL) {
      tx = s.cx + side * s.rx * pull;
      tz = s.cz + side * s.rz * pull;
      if (!pointInsideBlocker(s.set, tx, ty, tz)) break;
    }
  }
  return segmentCoverRank(s.set, s.ex, s.ey, s.ez, tx, ty, tz, 3);
}

/** Число лучей силуэта. */
export const SIGHT_RAYS = 5;

/** Односторонняя проверка линии видимости (от `from` к силуэту в `to`). */
export function hasDirectLineOfSight(map: CompiledMap, from: Vec3, to: Vec3, opts: SightOptions = {}): boolean {
  const s = prepareSight(map, from, to, opts);
  for (let k = 0; k < SIGHT_RAYS; k++) if (sightRayRank(s, k) < 3) return true;
  return false;
}

/**
 * Видит ли существо в `from` существо в `to` (y — опора): хотя бы один луч силуэта не перекрыт полным блокером.
 * Для проверки «существо → существо» (без явных высот AoE/точки) учитывает симметричное выглядывание из-за укрытия
 * (`from → to || to → from`), устраняя одностороннюю асимметрию «глаз за колонной vs 0,8 м силуэт».
 * Равносильно `coverBetween(map, from, to, opts) !== 'full'`.
 */
export function hasLineOfSight(map: CompiledMap, from: Vec3, to: Vec3, opts: SightOptions = {}): boolean {
  if (hasDirectLineOfSight(map, from, to, opts)) return true;
  if (opts.fromHeight === undefined && opts.toHeight === undefined) {
    return hasDirectLineOfSight(map, to, from, opts);
  }
  return false;
}
