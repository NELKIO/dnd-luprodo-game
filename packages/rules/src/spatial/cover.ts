/**
 * Укрытие (2024): half +2, threeQuarters +5 к КД и спасброскам Ловкости, full — нельзя выбрать целью напрямую.
 *
 * Пять лучей силуэта цели (см. `los.ts`). Перекрыто 1–2 → half, 3–4 → threeQuarters, 5 → full.
 * Блокер не даёт больше своего потолка `cover`: лучи, перекрытые только бочкой (`half`), дадут максимум half.
 * `coverBetween(...) !== 'full'` ⇔ `hasLineOfSight(...)`.
 * Укрытие от других существ (half) добавляет вызывающий: здесь только карта.
 */
import type { Vec3 } from '../types/core';
import type { CompiledMap, CoverLevel } from '../types/map';
import { hasDirectLineOfSight, prepareSight, SIGHT_RAYS, type SightOptions, sightRayRank } from './los';

export { COVER_HALF_HEIGHT, COVER_HALF_WIDTH } from './los';

export type CoverDegree = 'none' | CoverLevel;

export function coverBetween(map: CompiledMap, from: Vec3, to: Vec3, opts: SightOptions = {}): CoverDegree {
  const s = prepareSight(map, from, to, opts);
  let any = 0;
  let threeQuarters = 0;
  let full = 0;
  for (let k = 0; k < SIGHT_RAYS; k++) {
    const rank = sightRayRank(s, k);
    if (rank >= 1) any++;
    if (rank >= 2) threeQuarters++;
    if (rank >= 3) full++;
  }
  if (full === SIGHT_RAYS) {
    if (opts.fromHeight === undefined && opts.toHeight === undefined && hasDirectLineOfSight(map, to, from, opts)) {
      return 'threeQuarters';
    }
    return 'full';
  }
  if (threeQuarters >= 3) return 'threeQuarters';
  if (any >= 1) return 'half';
  return 'none';
}
