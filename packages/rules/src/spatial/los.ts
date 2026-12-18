/**
 * Линия видимости (контракты §6): отрезок в 3D против боксов `CompiledMap.blockers`.
 * Обзор закрывают только блокеры с `cover: 'full'`; частичные (бочка — `half`) лишь дают укрытие (см. `cover.ts`).
 */
import type { Vec3 } from '../types/core';
import type { CompiledMap, CoverLevel } from '../types/map';

/** Высота глаз над опорой существа (м). */
export const EYE_HEIGHT = 1.5;
/** Высота центра цели над опорой (м). */
export const TARGET_CENTER_HEIGHT = 0.9;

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

/** Видит ли существо в `from` центр существа в `to` (y — опора; луч от глаз к центру цели). */
export function hasLineOfSight(map: CompiledMap, from: Vec3, to: Vec3, opts: SightOptions = {}): boolean {
  const fy = from.y + (opts.fromHeight ?? EYE_HEIGHT);
  const ty = to.y + (opts.toHeight ?? TARGET_CENTER_HEIGHT);
  return segmentCoverRank(blockerSet(map), from.x, fy, from.z, to.x, ty, to.z, 3) < 3;
}
