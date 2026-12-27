import { describe, expect, it } from 'vitest';
import { compileMap, findPath, footprintRadius, groundHeightAt, pathCost } from '../src';
import { brush, makeMapDef, samplePolyline, v } from './fixtures/miniMap';

// Геометрия dais из spireVault: две встречные лестницы длиной 3 м по краям помоста.
function dais(kind: 'stairs' | 'ramp') {
  return compileMap(
    makeMapDef({
      size: { w: 32, d: 24 },
      brushes: [
        brush('floor', 'floor', v(0, -0.2, 0), v(32, 0, 24)),
        brush('west', kind, v(11, 0, 8), v(14, 1.5, 16), { rotY: 90 }),
        brush('dais', 'platform', v(14, 0, 8), v(18, 1.5, 16)),
        brush('east', kind, v(18, 0, 8), v(21, 1.5, 16), { rotY: 270 }),
      ],
    }),
  );
}

describe('findPath: высота сглаженного пути', () => {
  it.each(['medium', 'large'] as const)('%s: с востока на запад по обеим лестницам, не сквозь помост', (size) => {
    const map = dais('stairs');
    const from = v(24, 0, 12);
    const to = v(8, 0, 12);
    const path = findPath(map, from, to, { radius: footprintRadius(size) });
    expect.assert(path);
    expect(path.points).toEqual([from, v(21, 0, 12), v(18, 1.5, 12), v(14, 1.5, 12), v(11, 0, 12), to]);
    const length = 3 + 2 * Math.hypot(3, 1.5) + 4 + 3;
    expect(pathCost(map, path.points)).toBeCloseTo(length, 9);
    expect(path.length).toBeCloseTo(length, 9);
    for (const p of samplePolyline(path.points, 0.025)) {
      expect(p.y).toBeGreaterThanOrEqual(groundHeightAt(map, p.x, p.z) - 0.15);
    }
  });

  it('не срезает низкую площадку без рамп, как у шлюза Тигля', () => {
    const map = compileMap(makeMapDef({ brushes: [brush('sluice', 'platform', v(4, 0, 3), v(7, 0.35, 9))] }));
    const path = findPath(map, v(1, 0, 6), v(11, 0, 6), { radius: footprintRadius('medium') });
    expect.assert(path);
    for (const p of samplePolyline(path.points, 0.025)) {
      const ground = groundHeightAt(map, p.x, p.z);
      expect(p.y).toBeGreaterThanOrEqual(ground - 0.15);
      if (p.x < 3.75 || p.x > 7.25) expect(p.y).toBe(0);
    }
  });

  it('косой путь между серединами рамп сохраняет оба края помоста даже при равной высоте концов', () => {
    const map = dais('ramp');
    const path = findPath(map, v(12.5, 0, 10.1), v(19.5, 0, 13.9));
    expect.assert(path);
    expect(path.points.map((p) => p.y)).toEqual([0.75, 1.5, 1.5, 0.75]);
    for (const p of samplePolyline(path.points, 0.025)) {
      expect(p.y).toBeCloseTo(groundHeightAt(map, p.x, p.z), 8);
    }
  });
});
