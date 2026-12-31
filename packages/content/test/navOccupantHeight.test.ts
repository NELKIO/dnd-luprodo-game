import { compileMap, findPath } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { academyHall } from '../src';

const map = compileMap(academyHall);
const from = { x: 14.25, y: 0, z: 18.25 };
const under = { x: 18.25, y: 0, z: 18.25 };
const beyond = { x: 22.25, y: 0, z: 18.25 };
const radius = 0.5;

describe('findPath — вертикальный зазор в academyHall', () => {
  it.each([3, 6, 30])('существо на высоте %i м не мешает пройти или остановиться под ним', (y) => {
    const airborne = { ...under, y };
    for (const to of [under, beyond]) {
      const free = findPath(map, from, to, { radius });
      expect(free).not.toBeNull();
      expect(findPath(map, from, to, { radius, blockedBy: [airborne] })).toEqual(free);
      expect(findPath(map, from, to, { radius, passableOccupants: [airborne] })).toEqual(free);
    }
  });

  it('проверяет высоту помоста, а не y точки клика; союзника можно пересечь, но не занять его место', () => {
    const nearby = { ...under, y: 2 }; // помост y=0.75, разница 1.25 м
    expect(findPath(map, from, under, { radius, blockedBy: [nearby] })).toBeNull();
    expect(findPath(map, from, under, { radius, passableOccupants: [nearby] })).toBeNull();
    const free = findPath(map, from, beyond, { radius });
    expect(findPath(map, from, beyond, { radius, passableOccupants: [nearby] })).toEqual(free);
    const detour = findPath(map, from, beyond, { radius, blockedBy: [nearby] });
    expect(detour?.length).toBeGreaterThan(free?.length ?? 0);
  });

  it('учитывает местную высоту ступеней при сглаживании пути к галерее', () => {
    const bottom = { x: 3.25, y: 0, z: 11.25 };
    const top = { x: 3.25, y: 3, z: 21.25 };
    const free = findPath(map, bottom, top, { radius });
    expect(free).not.toBeNull();
    const high = { x: 3.25, y: 3, z: 13.25 };
    expect(findPath(map, bottom, top, { radius, blockedBy: [high] })).toEqual(free);
    const onStairs = { ...high, z: 18.25 };
    const detour = findPath(map, bottom, top, { radius, blockedBy: [onStairs] });
    expect(detour?.length).toBeGreaterThan(free?.length ?? 0);
  });
});
