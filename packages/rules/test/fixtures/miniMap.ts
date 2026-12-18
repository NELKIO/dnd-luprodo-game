import type { MapBrush, MapDef, Vec3 } from '../../src';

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
