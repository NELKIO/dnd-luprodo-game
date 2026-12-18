import { describe, expect, it } from 'vitest';
import type { Size, Vec3 } from '../src';
import { creatureDistance, distanceToPoint, footprintRadius } from '../src';

const at = (x: number, y = 0, z = 0): Vec3 => ({ x, y, z });
const body = (size: Size, pos: Vec3) => ({ size, pos });

describe('след существа и дистанция от края до края', () => {
  it('радиусы следа по размеру', () => {
    expect((['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as Size[]).map(footprintRadius)).toEqual([
      0.25, 0.5, 0.5, 1, 1.5, 2,
    ]);
  });

  it('два средних: центры в 2,5 м — зазор 1,5 м (в пределах 5 фт), в 2,6 м — уже нет', () => {
    expect(creatureDistance(body('medium', at(0)), body('medium', at(2.5)))).toBeCloseTo(1.5, 12);
    expect(creatureDistance(body('medium', at(0)), body('medium', at(2.5)))).toBeLessThanOrEqual(1.5);
    expect(creatureDistance(body('medium', at(0)), body('medium', at(2.6)))).toBeGreaterThan(1.5);
  });

  it('перекрытие следов — 0, а не отрицательное', () => {
    expect(creatureDistance(body('medium', at(0)), body('medium', at(0.4)))).toBe(0);
    expect(creatureDistance(body('large', at(0)), body('medium', at(0)))).toBe(0);
  });

  it('большое и среднее: радиусы складываются', () => {
    expect(creatureDistance(body('large', at(0)), body('medium', at(3)))).toBeCloseTo(1.5, 12);
    expect(creatureDistance(body('medium', at(0, 0, 3)), body('large', at(0)))).toBeCloseTo(1.5, 12);
    expect(creatureDistance(body('large', at(0)), body('medium', at(3.1)))).toBeGreaterThan(1.5);
    expect(creatureDistance(body('tiny', at(0)), body('gargantuan', at(4)))).toBeCloseTo(1.75, 12);
  });

  it('вертикаль не уменьшается следом: √(зазор² + dy²)', () => {
    expect(creatureDistance(body('medium', at(0)), body('medium', at(1, 1.5)))).toBeCloseTo(1.5, 12);
    expect(creatureDistance(body('medium', at(0)), body('medium', at(1, 1.6)))).toBeGreaterThan(1.5);
    expect(creatureDistance(body('medium', at(0)), body('medium', at(2, 1.2)))).toBeCloseTo(Math.sqrt(1 + 1.44), 12);
  });

  it('существо — точка: вычитается только радиус существа', () => {
    expect(distanceToPoint(body('medium', at(0)), at(2))).toBeCloseTo(1.5, 12);
    expect(distanceToPoint(body('large', at(0)), at(0, 0, 2.5))).toBeCloseTo(1.5, 12);
    expect(distanceToPoint(body('large', at(0)), at(0.5))).toBe(0);
    expect(distanceToPoint(body('medium', at(0)), at(0.5, 2))).toBeCloseTo(2, 12);
  });
});
