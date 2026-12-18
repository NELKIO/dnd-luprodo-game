/**
 * След существа на карте и дистанция «от края до края» (досягаемость, «в пределах 5 фт», чувства).
 *
 * След — круг радиуса `footprintRadius(size)` вокруг `pos` в плоскости XZ (Medium = `OCCUPANT_RADIUS` навигации).
 * Дистанция между существами — √(max(0, d_xz − r_a − r_b)² + dy²): по горизонтали считается зазор между краями
 * следов (перекрытие — 0), высота не уменьшается. Существо — точка: вычитается только радиус существа.
 * Только `Math.sqrt` суммы квадратов, без hypot (одинаковый результат на разных JS-движках).
 */
import type { Size, Vec3 } from '../types/core';

/** Радиус следа по размеру, м: Tiny 0,25 · Small/Medium 0,5 · Large 1 · Huge 1,5 · Gargantuan 2. */
export const FOOTPRINT_RADIUS: Readonly<Record<Size, number>> = {
  tiny: 0.25,
  small: 0.5,
  medium: 0.5,
  large: 1,
  huge: 1.5,
  gargantuan: 2,
};

export function footprintRadius(size: Size): number {
  return FOOTPRINT_RADIUS[size];
}

/** Что нужно от существа для дистанции. */
export interface Body {
  pos: Vec3;
  size: Size;
}

/** Горизонтальное расстояние между центрами (плоскость XZ). */
export function flatDistance(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

function withHeight(gap: number, dy: number): number {
  return Math.sqrt(gap * gap + dy * dy);
}

/** Дистанция между существами от края до края следов, м. */
export function creatureDistance(a: Body, b: Body): number {
  const gap = Math.max(0, flatDistance(a.pos, b.pos) - footprintRadius(a.size) - footprintRadius(b.size));
  return withHeight(gap, a.pos.y - b.pos.y);
}

/** Дистанция от края следа существа до точки, м. */
export function distanceToPoint(c: Body, p: Vec3): number {
  const gap = Math.max(0, flatDistance(c.pos, p) - footprintRadius(c.size));
  return withHeight(gap, c.pos.y - p.y);
}
