import { describe, expect, it } from 'vitest';
import type { CompiledMap, MapBrush, MapDef, MapProp } from '../../src';
import { compileMap, groundHeightAt, isDifficultTerrain } from '../../src';
import { brush, FLOOR, makeMapDef, miniMapDef, v } from '../fixtures/miniMap';

function cellOf(map: CompiledMap, x: number, z: number): number {
  return Math.floor(z / 0.5) * map.cols + Math.floor(x / 0.5);
}

describe('compileMap', () => {
  const map = compileMap(miniMapDef);

  it('сетка 0,5 м: 12×12 м → 24×24 клетки', () => {
    expect(map.cols).toBe(24);
    expect(map.rows).toBe(24);
    expect(map.height).toBeInstanceOf(Float32Array);
    expect(map.walkable).toBeInstanceOf(Uint8Array);
    expect(map.height.length).toBe(24 * 24);
    expect(map.walkable.length).toBe(24 * 24);
    expect(map.def).toBe(miniMapDef);
  });

  it('высоты: пол 0, платформа 3, лестница — линейный подъём к +X (rotY 90)', () => {
    expect(map.height[cellOf(map, 1, 1)]).toBe(0);
    expect(map.height[cellOf(map, 10, 3)]).toBe(3);
    // центр клетки x = 6,25 → t = 1,25 / 3
    expect(map.height[cellOf(map, 6.1, 2)]).toBeCloseTo(1.25, 5);
    expect(map.height[cellOf(map, 5.1, 2)]).toBeCloseTo(0.25, 5);
    expect(map.height[cellOf(map, 7.9, 2)]).toBeCloseTo(2.75, 5);
  });

  it('проходимость: стены и колонны — нет; пол, платформа, лестница — да', () => {
    expect(map.walkable[cellOf(map, 2.5, 6.5)]).toBe(0); // колонна A
    expect(map.walkable[cellOf(map, 6.5, 6.5)]).toBe(0); // колонна B
    expect(map.walkable[cellOf(map, 5, 10.25)]).toBe(0); // стена
    expect(map.walkable[cellOf(map, 1, 1)]).toBe(1);
    expect(map.walkable[cellOf(map, 10, 3)]).toBe(1);
    expect(map.walkable[cellOf(map, 6.1, 2)]).toBe(1);
  });

  it('тонкая стена не центрирована по клеткам — всё равно перекрывает клетку', () => {
    const thin = compileMap(makeMapDef({ brushes: [brush('w', 'wall', v(4.1, 0, 0), v(4.3, 3, 12))] }));
    expect(thin.walkable[cellOf(thin, 4.2, 5)]).toBe(0);
    expect(thin.walkable[cellOf(thin, 3.9, 5)]).toBe(1);
    expect(thin.walkable[cellOf(thin, 4.6, 5)]).toBe(1);
  });

  it('блокеры: стены, колонны, платформа (полное укрытие, геометрия решает); пол на уровне земли — нет', () => {
    const boxes = map.blockers.map((b) => `${b.min.x},${b.min.z}-${b.max.x},${b.max.z}:${b.cover}`);
    expect(boxes).toContain('3,10-9,10.5:full');
    expect(boxes).toContain('2,6-3,7:full');
    expect(boxes).toContain('6,6-7,7:full');
    expect(boxes).toContain('8,0-12,6:full');
    expect(map.blockers.some((b) => b.max.y <= 0)).toBe(false);
  });

  it('лестница даёт ступенчатые блокеры не выше своей поверхности', () => {
    const steps = map.blockers.filter((b) => b.min.x >= 5 && b.max.x <= 8 && b.min.z === 1 && b.max.z === 3);
    expect(steps.length).toBeGreaterThan(0);
    for (const s of steps) {
      const surfaceAtLowEnd = ((s.min.x - 5) / 3) * 3;
      expect(s.max.y).toBeLessThanOrEqual(surfaceAtLowEnd + 1e-9);
    }
  });

  it('проп с `blocks`: локальный бокс вокруг `pos` → блокер с propId и потолком укрытия по виду', () => {
    const barrel: MapProp = {
      id: 'barrel1',
      kind: 'barrel_oil',
      pos: v(4.25, 0, 4.25),
      rotY: 0,
      blocks: { min: v(-0.3, 0, -0.3), max: v(0.3, 0.9, 0.3) },
    };
    const statue: MapProp = {
      id: 'statue1',
      kind: 'statue',
      pos: v(1.25, 0, 9.25),
      rotY: 0,
      blocks: { min: v(-0.4, 0, -0.4), max: v(0.4, 2.2, 0.4) },
    };
    const openDoor: MapProp = {
      id: 'door1',
      kind: 'door',
      pos: v(10, 0, 10),
      rotY: 0,
      blocks: { min: v(-0.75, 0, -0.1), max: v(0.75, 2.2, 0.1) },
      state: { open: true },
    };
    const m = compileMap(makeMapDef({ props: [barrel, statue, openDoor] }));
    const b = m.blockers.find((x) => x.propId === 'barrel1');
    expect(b).toBeDefined();
    expect(b?.cover).toBe('half');
    expect(b?.min.x).toBeCloseTo(3.95);
    expect(b?.max.y).toBeCloseTo(0.9);
    expect(m.blockers.find((x) => x.propId === 'statue1')?.cover).toBe('threeQuarters');
    expect(m.blockers.some((x) => x.propId === 'door1')).toBe(false);
    expect(m.walkable[cellOf(m, 4.25, 4.25)]).toBe(0);
    expect(m.walkable[cellOf(m, 10, 10)]).toBe(1);
  });

  it('потолок укрытия PROP_COVER: столы/троны/деревья — half, шкафы/повозки/валуны — threeQuarters, закрытые ворота — full', () => {
    const box = { min: v(-0.5, 0, -0.5), max: v(0.5, 2, 0.5) };
    const cases: readonly [string, 'half' | 'threeQuarters' | 'full'][] = [
      ['brazier', 'half'],
      ['desk', 'half'],
      ['throne', 'half'],
      ['tree', 'half'],
      ['bookshelf', 'threeQuarters'],
      ['wagon', 'threeQuarters'],
      ['boulder', 'threeQuarters'],
      ['gate', 'full'],
    ];
    const m = compileMap(
      makeMapDef({
        props: cases.map(([kind], i) => ({
          id: `p_${kind}`,
          kind,
          pos: v(1 + i * 1.5, 0, 1),
          rotY: 0,
          blocks: box,
        })),
      }),
    );
    for (const [kind, expected] of cases) {
      expect(m.blockers.find((b) => b.propId === `p_${kind}`)?.cover, kind).toBe(expected);
    }
  });

  it('поворот пропа на 90° поворачивает бокс', () => {
    const bench: MapProp = {
      id: 'bench',
      kind: 'crate',
      pos: v(4, 0, 4),
      rotY: Math.PI / 2,
      blocks: { min: v(-1, 0, -0.25), max: v(1, 0.5, 0.25) },
    };
    const m = compileMap(makeMapDef({ props: [bench] }));
    const b = m.blockers.find((x) => x.propId === 'bench');
    expect(b?.min.x).toBeCloseTo(3.75);
    expect(b?.max.x).toBeCloseTo(4.25);
    expect(b?.min.z).toBeCloseTo(3);
    expect(b?.max.z).toBeCloseTo(5);
  });

  it('groundHeightAt: на лестнице — точная поверхность, вне — высота клетки', () => {
    expect(groundHeightAt(map, 6.5, 2)).toBeCloseTo(1.5, 9);
    expect(groundHeightAt(map, 5, 2)).toBeCloseTo(0, 9);
    expect(groundHeightAt(map, 10, 3)).toBe(3);
    expect(groundHeightAt(map, 1, 1)).toBe(0);
  });

  it('обломки (rubble) и метка difficult — труднопроходимая местность', () => {
    const m = compileMap(
      makeMapDef({
        brushes: [
          ...miniMapDef.brushes,
          brush('rubble', 'rubble', v(0, 0, 0), v(2, 0.2, 2)),
          brush('mud', 'floor', v(3, -0.2, 3), v(4, 0, 4), { tags: ['difficult'] }),
        ],
      }),
    );
    expect(isDifficultTerrain(m, v(1, 0.2, 1))).toBe(true);
    expect(isDifficultTerrain(m, v(3.5, 0, 3.5))).toBe(true);
    expect(isDifficultTerrain(m, v(5, 0, 5))).toBe(false);
    expect(m.height[cellOf(m, 1, 1)]).toBeCloseTo(0.2, 5);
  });

  it('детерминизм: две компиляции совпадают побайтно', () => {
    const a = compileMap(miniMapDef);
    const b = compileMap(miniMapDef);
    expect(Array.from(a.height)).toEqual(Array.from(b.height));
    expect(Array.from(a.walkable)).toEqual(Array.from(b.walkable));
    expect(a.blockers).toEqual(b.blockers);
  });
});

describe('compileMap: направление рамп/лестниц (rotY браша — градусы)', () => {
  /** Лестница 0 → 2 м длиной 4 м: вдоль X (x 2..6, z 2..4) или вдоль Z (x 2..4, z 2..6). */
  const stairsMap = (rotY: number, alongX: boolean) =>
    compileMap(
      makeMapDef({
        brushes: [
          FLOOR,
          brush('s', 'stairs', v(2, 0, 2), alongX ? v(6, 2, 4) : v(4, 2, 6), { rotY: rotY as MapBrush['rotY'] }),
        ],
      }),
    );

  it('180 → подъём к −Z, 270 → к −X', () => {
    const s180 = stairsMap(180, false);
    expect(groundHeightAt(s180, 3, 2.25)).toBeCloseTo(1.875, 9);
    expect(groundHeightAt(s180, 3, 5.75)).toBeCloseTo(0.125, 9);
    const s270 = stairsMap(270, true);
    expect(groundHeightAt(s270, 2.25, 3)).toBeCloseTo(1.875, 9);
    expect(groundHeightAt(s270, 5.75, 3)).toBeCloseTo(0.125, 9);
  });

  it('нормализация по модулю 360: −90 ≡ 270, 450 ≡ 90, −180 ≡ 180', () => {
    const same = (a: CompiledMap, b: CompiledMap) => {
      expect(Array.from(a.height)).toEqual(Array.from(b.height));
      expect(a.blockers).toEqual(b.blockers);
      expect(groundHeightAt(a, 2.9, 3.1)).toBe(groundHeightAt(b, 2.9, 3.1));
    };
    same(stairsMap(-90, true), stairsMap(270, true));
    same(stairsMap(450, true), stairsMap(90, true));
    same(stairsMap(-180, false), stairsMap(180, false));
  });

  it('угол не кратен 90° — ошибка данных', () => {
    expect(() => stairsMap(45, true)).toThrow(/rules\.error\.rampRotY/);
    expect(() => stairsMap(Number.NaN, true)).toThrow(/rules\.error\.rampRotY/);
  });

  it('ступени-блокеры согласованы с поверхностью при любом rotY', () => {
    const cases: [number, boolean][] = [
      [0, false],
      [90, true],
      [180, false],
      [270, true],
      [-90, true],
    ];
    for (const [rot, alongX] of cases) {
      const m = stairsMap(rot, alongX);
      expect(m.blockers, `rotY ${rot}`).toHaveLength(7);
      for (const s of m.blockers) {
        const e = 1e-3;
        const corners = [
          groundHeightAt(m, s.min.x + e, s.min.z + e),
          groundHeightAt(m, s.max.x - e, s.min.z + e),
          groundHeightAt(m, s.min.x + e, s.max.z - e),
          groundHeightAt(m, s.max.x - e, s.max.z - e),
        ];
        // верх ступени = поверхность у её нижнего края (минимум по площадке)
        expect(Math.min(...corners), `rotY ${rot}`).toBeCloseTo(s.max.y, 2);
      }
    }
  });
});

describe('compileMap: точность и проверка входа', () => {
  it('поворот пропа на угол, кратный 90°, даёт точные границы (без хвостов sin/cos)', () => {
    const prop = (id: string, rotY: number): MapProp => ({
      id,
      kind: 'crate',
      pos: v(0, 0, 0),
      rotY,
      blocks: { min: v(-1, 0, -0.25), max: v(1, 0.5, 0.25) },
    });
    const m = compileMap(
      makeMapDef({
        props: [prop('q', Math.PI / 2), prop('h', Math.PI), prop('n', -Math.PI / 2), prop('t', (3 * Math.PI) / 2)],
      }),
    );
    const box = (id: string) => {
      const b = m.blockers.find((x) => x.propId === id);
      return b && [b.min.x, b.min.z, b.max.x, b.max.z];
    };
    expect(box('q')).toEqual([-0.25, -1, 0.25, 1]);
    expect(box('h')).toEqual([-1, -0.25, 1, 0.25]);
    expect(box('n')).toEqual([-0.25, -1, 0.25, 1]);
    expect(box('t')).toEqual([-0.25, -1, 0.25, 1]);
  });

  it('некорректный шаг сетки или размер карты — ошибка', () => {
    for (const cell of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => compileMap({ ...miniMapDef, cell } as unknown as MapDef)).toThrow(/rules\.error\.mapCell/);
    }
    for (const size of [
      { w: Number.NaN, d: 12 },
      { w: 12, d: Number.POSITIVE_INFINITY },
    ]) {
      expect(() => compileMap({ ...miniMapDef, size })).toThrow(/rules\.error\.mapSize/);
    }
  });
});
