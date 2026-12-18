/**
 * Шаблоны областей 2024 (глоссарий SRD 5.2.1, «Area of Effect»): проверка «точка `p` в области», в 3D, границы включительно.
 *
 * - `sphere` / `emanation`: шар радиуса `size` с центром в `origin` (для эманации вызывающий прибавляет к `size`
 *   полуразмер источника — расстояние считается от края его пространства).
 * - `cone`: вершина в `origin`, ось `dir`, длина `size` по оси (плоский торец), ширина в любой точке = расстоянию
 *   от вершины → полуугол atan(½) ≈ 26,57°.
 * - `line`: от `origin` вдоль `dir` на `size`, сечение `width` × `width` (по умолчанию 1,5 м = 5 фт).
 * - `cube`: ребро `size`. С `dir` — `origin` в центре грани, куб тянется вдоль горизонтальной проекции `dir`;
 *   без `dir` — центр куба в `origin`.
 * - `cylinder`: радиус `size`, высота `width` вверх от `origin` (центр нижнего круга); без `width` — без предела по высоте.
 *
 * Исключать ли саму точку происхождения/заклинателя, и перекрыта ли точка полным укрытием от `origin`, решает вызывающий
 * (`hasLineOfSight` с `fromHeight: 0`).
 */

import type { AoeShape } from '../types/content';
import type { Vec3 } from '../types/core';

const EPS = 1e-9;
/** tg полуугла конуса 2024: ширина = длине → полуширина = ½ расстояния. */
const CONE_SLOPE = 0.5;
const DEFAULT_LINE_WIDTH = 1.5;

function unit(v: Vec3 | undefined): Vec3 | undefined {
  if (!v) return undefined;
  const l = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  return l > EPS ? { x: v.x / l, y: v.y / l, z: v.z / l } : undefined;
}

export function inArea(
  shape: AoeShape,
  origin: Vec3,
  dir: Vec3 | undefined,
  size: number,
  width: number | undefined,
  p: Vec3,
): boolean {
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  const dz = p.z - origin.z;
  switch (shape) {
    case 'sphere':
    case 'emanation':
      return Math.sqrt(dx * dx + dy * dy + dz * dz) <= size + EPS;

    case 'cylinder':
      return Math.sqrt(dx * dx + dz * dz) <= size + EPS && dy >= -EPS && (width === undefined || dy <= width + EPS);

    case 'cone': {
      const f = unit(dir);
      if (!f) return false;
      const t = dx * f.x + dy * f.y + dz * f.z;
      if (t < -EPS || t > size + EPS) return false;
      const perp2 = dx * dx + dy * dy + dz * dz - t * t;
      return Math.sqrt(Math.max(perp2, 0)) <= CONE_SLOPE * Math.max(t, 0) + EPS;
    }

    case 'line': {
      const f = unit(dir);
      if (!f) return false;
      const half = (width ?? DEFAULT_LINE_WIDTH) / 2;
      const t = dx * f.x + dy * f.y + dz * f.z;
      if (t < -EPS || t > size + EPS) return false;
      // базис сечения: r — горизонталь поперёк, u = f × r
      const hl = Math.sqrt(f.x * f.x + f.z * f.z);
      const rx = hl > EPS ? f.z / hl : 1;
      const rz = hl > EPS ? -f.x / hl : 0;
      const ux = f.y * rz;
      const uy = f.z * rx - f.x * rz;
      const uz = -f.y * rx;
      const side = dx * rx + dz * rz;
      const up = dx * ux + dy * uy + dz * uz;
      return Math.abs(side) <= half + EPS && Math.abs(up) <= half + EPS;
    }

    case 'cube': {
      const half = size / 2;
      const hl = dir ? Math.sqrt(dir.x * dir.x + dir.z * dir.z) : 0;
      if (!dir || hl <= EPS) {
        return Math.abs(dx) <= half + EPS && Math.abs(dy) <= half + EPS && Math.abs(dz) <= half + EPS;
      }
      const fx = dir.x / hl;
      const fz = dir.z / hl;
      const t = dx * fx + dz * fz;
      const side = dx * fz - dz * fx;
      return t >= -EPS && t <= size + EPS && Math.abs(side) <= half + EPS && Math.abs(dy) <= half + EPS;
    }
  }
}
