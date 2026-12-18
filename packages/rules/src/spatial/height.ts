/**
 * Высота: перепад между существами (домашнее правило `highGroundAdvantage`) и поверхность карты в точке.
 */
import type { Vec3 } from '../types/core';
import type { CompiledMap } from '../types/map';
import { cellAt, mapMeta, surfaceY } from './compileMap';

/** Порог «высоты» для `houseRules.highGroundAdvantage`: атакующий выше цели минимум на 2,5 м. */
export const HIGH_GROUND_MIN_DELTA = 2.5;

/** Насколько `a` выше `b` (м); отрицательно, если ниже. Сравнивать с `HIGH_GROUND_MIN_DELTA`. */
export function heightDelta(a: Vec3, b: Vec3): number {
  return a.y - b.y;
}

/** Высота поверхности под точкой (x, z): на рампах/лестницах — точная, иначе высота клетки; вне карты — 0. */
export function groundHeightAt(map: CompiledMap, x: number, z: number): number {
  return surfaceY(map, mapMeta(map), cellAt(map, x, z), x, z);
}
