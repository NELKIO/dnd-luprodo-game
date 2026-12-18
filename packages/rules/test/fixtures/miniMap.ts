import type { CompiledMap, MapBrush, MapDef, Vec3 } from '../../src';

/**
 * Мини-карта 12×12 м (сетка 0,5 м → 24×24 клетки).
 *
 * ```
 *  z ↑ 12 ┌──────────────────────────┐
 *         │                          │
 *  10..10,5│   ███████ стена (3..9)   │
 *         │                          │
 *   6..7  │   ▓(A)        ▓(B)       │   колонны 1×1×3 м: A x 2..3, B x 6..7
 *         │                   ┌──────┤
 *   1..3  │         ╱лестница╱│ плат-│   лестница x 5..8, z 1..3, подъём к +X (rotY 90)
 *         │                   │ форма│   платформа x 8..12, z 0..6, высота 3 м
 *       0 └───────────────────┴──────┘→ x
 * ```
 */
export const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export function brush(
  id: string,
  kind: MapBrush['kind'],
  min: Vec3,
  max: Vec3,
  extra: Partial<MapBrush> = {},
): MapBrush {
  return { id, kind, min, max, material: 'stone', ...extra };
}

export const FLOOR = brush('floor', 'floor', v(0, -0.2, 0), v(12, 0, 12));
export const PLATFORM = brush('platform', 'platform', v(8, 0, 0), v(12, 3, 6));
export const STAIRS = brush('stairs', 'stairs', v(5, 0, 1), v(8, 3, 3), { rotY: 90, material: 'wood' });
export const PILLAR_A = brush('pillarA', 'pillar', v(2, 0, 6), v(3, 3, 7));
export const PILLAR_B = brush('pillarB', 'pillar', v(6, 0, 6), v(7, 3, 7));
export const WALL = brush('wall', 'wall', v(3, 0, 10), v(9, 3, 10.5));

export function makeMapDef(overrides: Partial<MapDef> = {}): MapDef {
  return {
    id: 'test-mini',
    name: 'test.map.mini.name',
    size: { w: 12, d: 12 },
    cell: 0.5,
    brushes: [FLOOR, PLATFORM, STAIRS, PILLAR_A, PILLAR_B, WALL],
    props: [],
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day' },
    ...overrides,
  };
}

export const miniMapDef: MapDef = makeMapDef();

/** Та же карта без лестницы: на платформу не попасть. */
export const noStairsDef: MapDef = makeMapDef({ brushes: [FLOOR, PLATFORM, PILLAR_A, PILLAR_B, WALL] });

/** Без лестницы, но с приставной лестницей (`climbLinks`) у северного края платформы. */
export const ladderDef: MapDef = makeMapDef({
  brushes: [FLOOR, PLATFORM, PILLAR_A, PILLAR_B, WALL],
  climbLinks: [{ from: v(7.75, 0, 5.25), to: v(8.25, 3, 5.25), kind: 'ladder' }],
});

/** Точки ломаной через каждые `step` метров (для проверок «путь не заходит в…»). */
export function samplePolyline(points: Vec3[], step = 0.05): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i] as Vec3;
    const b = points[i + 1] as Vec3;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      out.push(v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t));
    }
  }
  return out;
}

export function polylineLength2d(points: Vec3[]): number {
  let s = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i] as Vec3;
    const b = points[i + 1] as Vec3;
    s += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return s;
}

/** Точное расстояние от отрезка a→b до прямоугольника [x0, x1] × [z0, z1] в плоскости XZ. */
export function segmentRectDistance(a: Vec3, b: Vec3, x0: number, z0: number, x1: number, z1: number): number {
  const toRect = (px: number, pz: number) => Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(z0 - pz, 0, pz - z1));
  const toSeg = (px: number, pz: number) => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((px - a.x) * dx + (pz - a.z) * dz) / l2)) : 0;
    return Math.hypot(a.x + dx * t - px, a.z + dz * t - pz);
  };
  // пересечение отрезка с прямоугольником (отсечение по слоям) → расстояние 0
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, x0, x1],
    [a.z, b.z - a.z, z0, z1],
  ] as const) {
    if (d === 0) {
      if (p < lo || p > hi) t1 = -1;
    } else {
      const ta = (lo - p) / d;
      const tb = (hi - p) / d;
      t0 = Math.max(t0, Math.min(ta, tb));
      t1 = Math.min(t1, Math.max(ta, tb));
    }
  }
  if (t0 <= t1) return 0;
  return Math.min(toRect(a.x, a.z), toRect(b.x, b.z), toSeg(x0, z0), toSeg(x1, z0), toSeg(x0, z1), toSeg(x1, z1));
}

/** Наименьший зазор ломаной до непроходимых клеток и края карты (точно, по отрезкам). */
export function exactClearance(map: CompiledMap, points: Vec3[]): number {
  const cell = map.def.cell;
  const w = map.cols * cell;
  const d = map.rows * cell;
  const rects: [number, number, number, number][] = [
    [-1e3, -1e3, 0, 1e3],
    [w, -1e3, w + 1e3, 1e3],
    [-1e3, -1e3, 1e3, 0],
    [-1e3, d, 1e3, d + 1e3],
  ];
  for (let i = 0; i < map.cols * map.rows; i++) {
    if (map.walkable[i] === 1) continue;
    const c = i % map.cols;
    const r = Math.floor(i / map.cols);
    rects.push([c * cell, r * cell, (c + 1) * cell, (r + 1) * cell]);
  }
  const segs = points.length === 1 ? [[points[0], points[0]]] : points.slice(1).map((p, k) => [points[k], p]);
  let best = Number.POSITIVE_INFINITY;
  for (const [a, b] of segs) {
    for (const [x0, z0, x1, z1] of rects) {
      best = Math.min(best, segmentRectDistance(a as Vec3, b as Vec3, x0, z0, x1, z1));
    }
  }
  return best;
}
