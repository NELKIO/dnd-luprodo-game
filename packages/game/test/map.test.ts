/**
 * Каноническая карта «Старый двор испытаний» компилируется `compileMap` (A3) и держит заявленную геометрию:
 * галерея +3 м с лестницей и приставной лестницей, колонны дают укрытие, спавны стоят на проходимой поверхности.
 */
import { GALLERY_HEIGHT, trialCourtyard } from '@luprodo/content/packs/campaign-stage0/maps/trialCourtyard';
import {
  compileMap,
  coverBetween,
  findPath,
  groundHeightAt,
  HIGH_GROUND_MIN_DELTA,
  hasLineOfSight,
  heightDelta,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';

const map = compileMap(trialCourtyard);
const v = (x: number, y: number, z: number) => ({ x, y, z });
const R = 0.3;
type Box = { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
const sameBox = (a: Box, b: Box) =>
  (['x', 'y', 'z'] as const).every((k) => a.min[k] === b.min[k] && a.max[k] === b.max[k]);

describe('trialCourtyard', () => {
  it('32 × 32 м, сетка 0,5 м', () => {
    expect([map.cols, map.rows]).toEqual([64, 64]);
    expect(trialCourtyard.size).toEqual({ w: 32, d: 32 });
  });

  it('на галерею (+3 м) ведут каменная лестница и приставная лестница; вниз — прыжок с обвала', () => {
    expect(groundHeightAt(map, 16.25, 29.75)).toBe(GALLERY_HEIGHT);
    const stairs = findPath(map, v(4.25, 0, 18.25), v(4.25, 3, 30.25), { radius: R });
    expect(stairs?.points.some((p) => p.x < 2.5 && p.z > 19.5 && p.z < 27.5)).toBe(true);
    const ladder = findPath(map, v(28.25, 0, 25), v(28.25, 3, 29.5), { radius: R });
    expect(ladder?.length).toBeLessThan(12);
    const down = findPath(map, v(10.25, 3, 29.5), v(10.25, 0, 24), { radius: R });
    expect(down?.length).toBeLessThan(9);
  });

  it('разведчица на галерее выше порога высоты; парапет даёт ей укрытие от выстрела со двора', () => {
    const lissa = trialCourtyard.spawns.find((s) => s.id === 'lissa');
    expect(lissa?.pos.y).toBe(GALLERY_HEIGHT);
    if (!lissa) return;
    const shooter = v(16.25, 0, 15.75);
    expect(heightDelta(lissa.pos, shooter)).toBeGreaterThanOrEqual(HIGH_GROUND_MIN_DELTA);
    expect(hasLineOfSight(map, shooter, lissa.pos)).toBe(true);
    expect(coverBetween(map, shooter, lissa.pos)).toBe('half');
  });

  it('колонна прикрывает стоящего за ней', () => {
    expect(coverBetween(map, v(16, 0, 14.5), v(6.25, 0, 15.25))).toBe('half');
  });

  it('колонны, опоры арки и бочки — блокеры лучей; боксы пропов по сетке 0,5 м, повороты кратны 90°', () => {
    const solid = trialCourtyard.brushes.filter((b) => b.kind === 'pillar' || b.tags?.includes('arch'));
    expect(solid).toHaveLength(8);
    for (const b of solid) {
      expect(
        map.blockers.some((x) => !x.propId && sameBox(x, b)),
        b.id,
      ).toBe(true);
    }
    const barrels = trialCourtyard.props.filter((p) => p.kind === 'barrel_oil').map((p) => p.id);
    expect(barrels).toHaveLength(3);
    for (const id of barrels)
      expect(
        map.blockers.filter((x) => x.propId === id),
        id,
      ).toHaveLength(1);
    const onGrid = (n: number) => Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;
    for (const x of map.blockers.filter((b) => b.propId)) {
      expect([x.min.x, x.min.z, x.max.x, x.max.z].every(onGrid), x.propId).toBe(true);
    }
    for (const p of trialCourtyard.props.filter((q) => q.blocks || q.kind === 'debris')) {
      const quarter = p.rotY / (Math.PI / 2);
      expect(Math.abs(quarter - Math.round(quarter)), p.id).toBeLessThan(1e-9);
    }
  });

  it('объекты: 6 колонн, 3 бочки с маслом, 4 факела, запертый сундук (Сл 13), ворота (без центральной перемычки арки)', () => {
    expect(trialCourtyard.brushes.filter((b) => b.kind === 'pillar')).toHaveLength(6);
    const kinds = trialCourtyard.props.map((p) => p.kind);
    expect(kinds.filter((k) => k === 'barrel_oil')).toHaveLength(3);
    expect(kinds.filter((k) => k === 'torch')).toHaveLength(4);
    expect(kinds).toEqual(expect.arrayContaining(['gate', 'chest', 'ladder']));
    expect(kinds).not.toContain('arch');
    const chest = trialCourtyard.props.find((p) => p.id === 'chest_trial');
    expect(chest).toMatchObject({ lockDc: 13, state: { locked: true } });
    expect(trialCourtyard.lighting.timeOfDay).toBe('dusk');
    expect(trialCourtyard.zones.map((z) => z.kind).sort()).toEqual(['cameraBounds', 'exit', 'trigger']);
  });

  it('спавны: 4 героя, экзаменатор, главарь, 2 бандита, волк, разведчица и 2 скрытых скелета — на проходимой поверхности', () => {
    const ids = trialCourtyard.spawns.map((s) => s.id);
    expect(ids).toEqual([
      'kairen',
      'ilvera',
      'tamir',
      'pim',
      'horven',
      'corvin',
      'bandit1',
      'bandit2',
      'wolf',
      'lissa',
      'skeleton1',
      'skeleton2',
    ]);
    expect(trialCourtyard.spawns.filter((s) => s.hidden).map((s) => s.id)).toEqual(['skeleton1', 'skeleton2']);
    for (const s of trialCourtyard.spawns) {
      expect(s.pos.y, s.id).toBeCloseTo(groundHeightAt(map, s.pos.x, s.pos.z), 5);
      expect(findPath(map, s.pos, s.pos, { radius: R }), s.id).not.toBeNull();
    }
  });
});
