/**
 * Укрытие (2024): half +2, threeQuarters +5 к КД и спасброскам Ловкости, full — нельзя выбрать целью напрямую.
 *
 * Пять лучей от глаз атакующего: к центру цели и к четырём углам её силуэта (прямоугольник поперёк линии взгляда,
 * ширина 2 × `COVER_HALF_WIDTH`, высота от центра ± `COVER_HALF_HEIGHT`). Перекрыто 1–2 → half, 3–4 → threeQuarters,
 * 5 → full. Блокер не даёт больше своего потолка `cover`: лучи, перекрытые только бочкой (`half`), дадут максимум half.
 * Угол силуэта, оказавшийся внутри блокера (цель прижата к стене вдоль линии огня), подтягивается к оси цели —
 * иначе стена сбоку давала бы ложное укрытие.
 * Укрытие от других существ (half) добавляет вызывающий: здесь только карта.
 */
import type { Vec3 } from '../types/core';
import type { CompiledMap, CoverLevel } from '../types/map';
import {
  blockerSet,
  EYE_HEIGHT,
  pointInsideBlocker,
  type SightOptions,
  segmentCoverRank,
  TARGET_CENTER_HEIGHT,
} from './los';

/** Полуширина силуэта цели (м). */
export const COVER_HALF_WIDTH = 0.4;
/** Полувысота силуэта цели от её центра (м): углы на 0,2 и 1,6 м над опорой. */
export const COVER_HALF_HEIGHT = 0.7;
/** Шаги подтягивания угла силуэта к оси цели, если он оказался внутри блокера. */
const CORNER_PULL = [1, 0.75, 0.5, 0.25, 0] as const;

export type CoverDegree = 'none' | CoverLevel;

export function coverBetween(map: CompiledMap, from: Vec3, to: Vec3, opts: SightOptions = {}): CoverDegree {
  const set = blockerSet(map);
  const ex = from.x;
  const ey = from.y + (opts.fromHeight ?? EYE_HEIGHT);
  const ez = from.z;
  const cx = to.x;
  const cy = to.y + (opts.toHeight ?? TARGET_CENTER_HEIGHT);
  const cz = to.z;
  const hx = cx - ex;
  const hz = cz - ez;
  const hl = Math.hypot(hx, hz);
  // горизонтальный вектор «вправо» поперёк линии взгляда
  const rx = hl > 1e-9 ? (hz / hl) * COVER_HALF_WIDTH : COVER_HALF_WIDTH;
  const rz = hl > 1e-9 ? (-hx / hl) * COVER_HALF_WIDTH : 0;
  let any = 0;
  let threeQuarters = 0;
  let full = 0;
  for (let k = 0; k < 5; k++) {
    let tx = cx;
    let ty = cy;
    let tz = cz;
    if (k > 0) {
      const side = k % 2 === 1 ? -1 : 1;
      ty = cy + (k <= 2 ? -COVER_HALF_HEIGHT : COVER_HALF_HEIGHT);
      // Угол силуэта внутри стены/колонны рядом с целью — не часть тела: подтягиваем его к оси цели.
      for (const s of CORNER_PULL) {
        tx = cx + side * rx * s;
        tz = cz + side * rz * s;
        if (!pointInsideBlocker(set, tx, ty, tz)) break;
      }
    }
    const rank = segmentCoverRank(set, ex, ey, ez, tx, ty, tz, 3);
    if (rank >= 1) any++;
    if (rank >= 2) threeQuarters++;
    if (rank >= 3) full++;
  }
  if (full === 5) return 'full';
  if (threeQuarters >= 3) return 'threeQuarters';
  if (any >= 1) return 'half';
  return 'none';
}
