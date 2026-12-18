import { describe, expect, it } from 'vitest';
import type { CompiledMap, Vec3 } from '../../src';
import { compileMap, findPath, pathCost } from '../../src';
import {
  brush,
  FLOOR,
  ladderDef,
  makeMapDef,
  miniMapDef,
  noStairsDef,
  polylineLength2d,
  samplePolyline,
  v,
} from '../fixtures/miniMap';

const map = compileMap(miniMapDef);

function cellOf(m: CompiledMap, p: Vec3): number {
  return Math.floor(p.z / 0.5) * m.cols + Math.floor(p.x / 0.5);
}

function inBox(p: Vec3, x0: number, z0: number, x1: number, z1: number): boolean {
  return p.x > x0 && p.x < x1 && p.z > z0 && p.z < z1;
}

/** Стена поперёк карты по z 6..6,5 с проёмом x 5..6 (1 м). */
const corridorDef = makeMapDef({
  brushes: [FLOOR, brush('wL', 'wall', v(0, 0, 6), v(5, 3, 6.5)), brush('wR', 'wall', v(6, 0, 6), v(12, 3, 6.5))],
});

describe('findPath', () => {
  it('обходит колонну: путь длиннее прямой, но существует и не заходит в колонну', () => {
    const from = v(2.4, 0, 4.4);
    const to = v(2.6, 0, 8.6);
    const path = findPath(map, from, to);
    expect(path).not.toBeNull();
    if (!path) return;
    const straight = Math.hypot(to.x - from.x, to.z - from.z);
    expect(path.length).toBeGreaterThan(straight + 0.1);
    expect(path.length).toBeLessThan(straight + 2);
    expect(path.points[0]).toEqual(from);
    expect(path.points.at(-1)).toEqual(to);
    for (const p of samplePolyline(path.points)) {
      expect(inBox(p, 2, 6, 3, 7)).toBe(false);
      expect(map.walkable[cellOf(map, p)]).toBe(1);
    }
  });

  it('сглаживание: на открытом поле путь — одна прямая', () => {
    const path = findPath(map, v(0.3, 0, 4.1), v(4.9, 0, 5.7));
    expect(path?.points).toHaveLength(2);
    expect(path?.length).toBeCloseTo(Math.hypot(4.6, 1.6), 9);
  });

  it('на платформу — только по лестнице: кратчайший путь проходит через неё', () => {
    const from = v(2, 0, 2);
    const to = v(10, 3, 4);
    const path = findPath(map, from, to);
    expect(path).not.toBeNull();
    if (!path) return;
    expect(path.points.at(-1)?.y).toBe(3);
    const samples = samplePolyline(path.points);
    // Полосу x 5..8 путь пересекает только по лестнице (z 1..3).
    const band = samples.filter((p) => p.x > 5.05 && p.x < 7.95);
    expect(band.length).toBeGreaterThan(0);
    for (const p of band) expect(p.z >= 1 && p.z <= 3).toBe(true);
    // Подъём на 3 м по 3 м лестницы: длина больше плоской.
    expect(path.length).toBeGreaterThan(polylineLength2d(path.points) + 1);
  });

  it('без лестницы на платформу не попасть → null', () => {
    const m = compileMap(noStairsDef);
    expect(findPath(m, v(2, 0, 2), v(10, 3, 4))).toBeNull();
  });

  it('приставная лестница (climbLink): путь через неё, лазание стоит ×2', () => {
    const m = compileMap(ladderDef);
    const path = findPath(m, v(6, 0, 5.25), v(10, 3, 5.25));
    expect(path).not.toBeNull();
    if (!path) return;
    const i = path.points.findIndex((p) => p.x === 7.75 && p.z === 5.25);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(path.points[i]?.y).toBe(0);
    expect(path.points[i + 1]).toEqual(v(8.25, 3, 5.25));
    // 1,75 м до лестницы + 2 × √(0,5² + 3²) + 1,75 м по платформе
    expect(path.length).toBeCloseTo(1.75 + 2 * Math.hypot(0.5, 3) + 1.75, 6);
    // и обратно — тоже
    const back = findPath(m, v(10, 3, 5.25), v(6, 0, 5.25));
    expect(back?.length).toBeCloseTo(path.length, 6);
  });

  it('недостижимая точка (внутри стены) → null; вне карты → null', () => {
    expect(findPath(map, v(1, 0, 1), v(6, 0, 10.25))).toBeNull();
    expect(findPath(map, v(1, 0, 1), v(2.5, 0, 6.5))).toBeNull();
    expect(findPath(map, v(1, 0, 1), v(12.5, 0, 1))).toBeNull();
    expect(findPath(map, v(1, 0, 1), v(-0.1, 0, 1))).toBeNull();
  });

  it('перепад > 0,6 м между соседями непроходим, ≤ 0,6 м — ступенька', () => {
    const low = compileMap(makeMapDef({ brushes: [FLOOR, brush('b', 'block', v(0, 0, 5), v(12, 0.5, 6))] }));
    const high = compileMap(makeMapDef({ brushes: [FLOOR, brush('b', 'block', v(0, 0, 5), v(12, 0.7, 6))] }));
    const lowPath = findPath(low, v(3, 0, 3), v(3, 0, 8));
    expect(lowPath).not.toBeNull();
    expect(lowPath?.points.some((p) => p.y === 0.5)).toBe(false); // прямой отрезок, без поворотов
    expect(findPath(high, v(3, 0, 3), v(3, 0, 8))).toBeNull();
  });

  it('radius: в проём 1 м проходит точка, но не существо радиусом 0,6 м', () => {
    const m = compileMap(corridorDef);
    expect(findPath(m, v(5.5, 0, 3), v(5.5, 0, 9))).not.toBeNull();
    expect(findPath(m, v(5.5, 0, 3), v(5.5, 0, 9), { radius: 0.6 })).toBeNull();
  });

  it('radius: путь держится от колонны дальше, чем без радиуса', () => {
    const from = v(2.4, 0, 4.4);
    const to = v(2.6, 0, 8.6);
    const thin = findPath(map, from, to);
    const fat = findPath(map, from, to, { radius: 0.5 });
    expect(thin && fat).toBeTruthy();
    if (!thin || !fat) return;
    const clearance = (pts: Vec3[]) =>
      Math.min(
        ...samplePolyline(pts).map((p) => Math.hypot(Math.max(2 - p.x, 0, p.x - 3), Math.max(6 - p.z, 0, p.z - 7))),
      );
    expect(clearance(fat.points)).toBeGreaterThan(clearance(thin.points));
    expect(clearance(fat.points)).toBeGreaterThan(0.3);
  });

  it('blockedBy: существо в проёме перекрывает путь; в стороне — не мешает', () => {
    const m = compileMap(corridorDef);
    expect(findPath(m, v(5.5, 0, 3), v(5.5, 0, 9), { blockedBy: [v(5.5, 0, 6.25)] })).toBeNull();
    const free = findPath(m, v(5.5, 0, 3), v(5.5, 0, 9));
    const aside = findPath(m, v(5.5, 0, 3), v(5.5, 0, 9), { blockedBy: [v(1, 0, 1)] });
    expect(aside).toEqual(free);
  });

  it('blockedBy: обход существа на открытом поле удлиняет путь', () => {
    const direct = findPath(map, v(1, 0, 4.25), v(5, 0, 4.25));
    const detour = findPath(map, v(1, 0, 4.25), v(5, 0, 4.25), { blockedBy: [v(3, 0, 4.25)] });
    expect(direct?.length).toBeCloseTo(4, 9);
    expect(detour).not.toBeNull();
    expect(detour?.length ?? 0).toBeGreaterThan(4.01);
    for (const p of samplePolyline(detour?.points ?? [])) {
      expect(Math.hypot(p.x - 3, p.z - 4.25)).toBeGreaterThan(0.2);
    }
  });

  it('стартовая клетка не проверяется (существо может выйти из «тесной» точки)', () => {
    expect(findPath(map, v(1, 0, 1), v(4, 0, 1), { blockedBy: [v(1, 0, 1)] })).not.toBeNull();
  });

  it('детерминизм: одинаковый вход → одинаковый результат', () => {
    const a = findPath(map, v(0.6, 0, 11.4), v(10.4, 3, 0.6), { radius: 0.5 });
    const b = findPath(map, v(0.6, 0, 11.4), v(10.4, 3, 0.6), { radius: 0.5 });
    expect(a).not.toBeNull();
    expect(a).toEqual(b);
  });
});

describe('pathCost', () => {
  it('ровный отрезок — его длина; трудная местность ×2', () => {
    const pts = [v(0.5, 0, 4.25), v(3.5, 0, 4.25)];
    expect(pathCost(map, pts, {})).toBeCloseTo(3, 9);
    expect(pathCost(map, pts, { difficult: () => true })).toBeCloseTo(6, 9);
    expect(pathCost(map, pts, { difficult: (p) => p.x > 2 })).toBeCloseTo(1.5 + 3, 9);
  });

  it('по лестнице — 3D-длина вдоль поверхности', () => {
    expect(pathCost(map, [v(5, 0, 2), v(8, 3, 2)], {})).toBeCloseTo(Math.hypot(3, 3), 6);
  });

  it('длина пути findPath совпадает с pathCost его точек', () => {
    const path = findPath(map, v(2, 0, 2), v(10, 3, 4));
    expect(path).not.toBeNull();
    if (!path) return;
    expect(pathCost(map, path.points, {})).toBeCloseTo(path.length, 9);
  });

  it('пустой и одноточечный путь стоят 0', () => {
    expect(pathCost(map, [], {})).toBe(0);
    expect(pathCost(map, [v(1, 0, 1)], {})).toBe(0);
  });
});
