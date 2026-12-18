import { describe, expect, it } from 'vitest';
import type { MapBrush, MapDef } from '../../src';
import { compileMap, coverBetween, findPath, hasLineOfSight } from '../../src';
import { brush, v } from '../fixtures/miniMap';

/**
 * Карта 32×32 м (64×64 клетки): «змейка» из 7 стен с проходами попеременно у краёв + колонны.
 * Путь из угла в угол обходит все стены — A* раскрывает почти всю сетку (худший случай).
 */
function serpentine(): MapDef {
  const brushes: MapBrush[] = [brush('floor', 'floor', v(0, -0.2, 0), v(32, 0, 32))];
  for (let k = 1; k <= 7; k++) {
    const z = k * 4;
    const gapLeft = k % 2 === 0;
    brushes.push(brush(`w${k}`, 'wall', v(gapLeft ? 2 : 0, 0, z), v(gapLeft ? 32 : 30, 3, z + 0.5)));
    for (let i = 0; i < 4; i++) {
      const x = 5 + i * 7 + (k % 3);
      brushes.push(brush(`p${k}_${i}`, 'pillar', v(x, 0, z + 1.5), v(x + 0.8, 3, z + 2.3)));
    }
  }
  return {
    id: 'bench',
    name: 'test.map.bench.name',
    size: { w: 32, d: 32 },
    cell: 0.5,
    brushes,
    props: [],
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day' },
  };
}

function averageMs(runs: number, fn: () => void): number {
  for (let i = 0; i < 5; i++) fn(); // прогрев JIT
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) fn();
  return (performance.now() - t0) / runs;
}

describe('производительность spatial', () => {
  const map = compileMap(serpentine());

  it('findPath на 64×64 (змейка, угол → угол): в среднем < 20 мс за 50 прогонов', () => {
    expect(map.cols).toBe(64);
    expect(map.rows).toBe(64);
    const from = v(0.75, 0, 0.75);
    const to = v(31.25, 0, 31.25);
    const path = findPath(map, from, to);
    expect(path).not.toBeNull();
    expect(path?.length ?? 0).toBeGreaterThan(7 * 28);
    const ms = averageMs(50, () => findPath(map, from, to));
    const msRadius = averageMs(50, () => findPath(map, from, to, { radius: 0.5, blockedBy: [v(16, 0, 2)] }));
    console.info(
      `[bench] findPath 64×64 serpentine: ${ms.toFixed(3)} ms; radius 0.5 + blockedBy: ${msRadius.toFixed(3)} ms`,
    );
    expect(ms).toBeLessThan(20);
    expect(msRadius).toBeLessThan(20);
  });

  it('compileMap 64×64 и запросы LOS/укрытия — быстро', () => {
    const def = serpentine();
    const msCompile = averageMs(20, () => compileMap(def));
    // луч ни во что не упирается → перебираются все блокеры (худший случай)
    const a = v(1, 0, 1);
    const b = v(31, 0, 1.5);
    expect(hasLineOfSight(map, a, b)).toBe(true);
    const msLos = averageMs(2000, () => hasLineOfSight(map, a, b));
    const msCover = averageMs(2000, () => coverBetween(map, a, b));
    console.info(
      `[bench] compileMap ${msCompile.toFixed(3)} ms; hasLineOfSight ${(msLos * 1000).toFixed(2)} µs; coverBetween ${(msCover * 1000).toFixed(2)} µs (${map.blockers.length} блокеров)`,
    );
    expect(msCompile).toBeLessThan(50);
    expect(msLos).toBeLessThan(0.5);
    expect(msCover).toBeLessThan(1);
  });
});
