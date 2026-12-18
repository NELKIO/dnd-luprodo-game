import { describe, expect, it } from 'vitest';
import type { CompiledMap, Vec3 } from '../../src';
import { compileMap, findPath, pathCost } from '../../src';
import {
  brush,
  exactClearance,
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

  it('приставная лестница доступна существу с радиусом (низ лестницы у уступа не закрыт)', () => {
    const m = compileMap(ladderDef);
    for (const radius of [0.5, 0.75]) {
      const up = findPath(m, v(6, 0, 5.25), v(10, 3, 5.25), { radius });
      const down = findPath(m, v(10, 3, 5.25), v(6, 0, 5.25), { radius });
      expect(up, `вверх, radius ${radius}`).not.toBeNull();
      expect(down, `вниз, radius ${radius}`).not.toBeNull();
      expect(up?.points.some((p) => p.x === 7.75 && p.z === 5.25 && p.y === 0)).toBe(true);
      expect(down?.points.some((p) => p.x === 8.25 && p.z === 5.25 && p.y === 3)).toBe(true);
    }
    // но стены и край карты у концов лестницы по-прежнему действуют: у самого края места нет
    const edge = compileMap(
      makeMapDef({
        brushes: [FLOOR, brush('p', 'platform', v(0, 0, 6), v(12, 3, 12))],
        climbLinks: [{ from: v(0.25, 0, 5.75), to: v(0.25, 3, 6.25), kind: 'ladder' }],
      }),
    );
    expect(findPath(edge, v(6, 0, 3), v(6, 3, 9), { radius: 0.5 })).toBeNull();
    expect(findPath(edge, v(6, 0, 3), v(6, 3, 9))).not.toBeNull();
  });

  it('A*: нельзя пройти по диагонали между двумя закрытыми ортогональными клетками', () => {
    // две стены смыкаются только углом в точке (6, 6)
    const m = compileMap(
      makeMapDef({
        brushes: [FLOOR, brush('a', 'wall', v(0, 0, 6), v(6, 3, 6.5)), brush('b', 'wall', v(6, 0, 5.5), v(12, 3, 6))],
      }),
    );
    expect(findPath(m, v(3, 0, 3), v(9, 0, 9))).toBeNull();
    expect(findPath(m, v(5.75, 0, 5.75), v(6.25, 0, 6.25))).toBeNull();
  });

  it('сглаживание: прямая через общий угол двух закрытых клеток запрещена', () => {
    const m = compileMap(
      makeMapDef({
        brushes: [
          FLOOR,
          brush('p1', 'pillar', v(5.5, 0, 6), v(6, 3, 6.5)),
          brush('p2', 'pillar', v(6, 0, 5.5), v(6.5, 3, 6)),
        ],
      }),
    );
    const from = v(4.25, 0, 4.25);
    const to = v(7.75, 0, 7.75);
    const path = findPath(m, from, to);
    expect(path).not.toBeNull();
    if (!path) return;
    expect(path.points.length).toBeGreaterThanOrEqual(3);
    expect(path.length).toBeGreaterThan(Math.hypot(3.5, 3.5) + 0.1);
    for (let k = 0; k + 1 < path.points.length; k++) {
      const a = path.points[k] as Vec3;
      const b = path.points[k + 1] as Vec3;
      // отрезок не проходит через угол (6, 6): расстояние от угла до отрезка > 0
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.min(1, Math.max(0, ((6 - a.x) * dx + (6 - a.z) * dz) / (dx * dx + dz * dz)));
      expect(Math.hypot(a.x + dx * t - 6, a.z + dz * t - 6)).toBeGreaterThan(1e-6);
    }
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

  it('radius: путь держится от колонны дальше, чем без радиуса, и не ближе radius по всей ломаной', () => {
    const from = v(2.4, 0, 4.4);
    const to = v(2.6, 0, 8.6);
    const thin = findPath(map, from, to);
    const fat = findPath(map, from, to, { radius: 0.5 });
    expect(thin && fat).toBeTruthy();
    if (!thin || !fat) return;
    expect(exactClearance(map, fat.points)).toBeGreaterThan(exactClearance(map, thin.points));
    expect(exactClearance(map, fat.points)).toBeGreaterThanOrEqual(0.5 - 1e-6);
  });

  it('radius: сглаживание не срезает ближе radius к стенам/колоннам/краю (перебор пар и радиусов)', () => {
    const spots: Vec3[] = [];
    for (let x = 1.1; x < 8; x += 0.7) for (let z = 3.6; z < 9.6; z += 0.7) spots.push(v(x, 0, z));
    let checked = 0;
    for (const radius of [0.25, 0.5, 0.75]) {
      // концы — заведомо свободные точки (с запасом на полдиагонали клетки)
      const free = spots.filter((p) => exactClearance(map, [p]) >= radius + 0.36);
      for (const a of free) {
        for (const b of free) {
          const path = findPath(map, a, b, { radius });
          if (!path) continue;
          checked++;
          const gap = exactClearance(map, path.points);
          if (gap < radius - 1e-6) expect({ radius, a, b, gap }).toBeNull();
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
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
