import type { OverlayState } from '@luprodo/game';
import { createMockSession } from '@luprodo/game';
import type { AoeShape, Vec3 } from '@luprodo/rules';
import { groundHeightAt, inArea } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { aoeMeasure, aoeUniforms } from '../src/overlay/aoe';
import { highlightSlots } from '../src/overlay/highlights';
import { createOverlayLayer } from '../src/overlay/layer';
import { buildRibbon, createPathSamples, pointAtDistance, samplePath, splitDistance } from '../src/overlay/path';
import { OVERLAY_STYLES } from '../src/overlay/style';
import { buildSurfaceArrays } from '../src/overlay/surface';
import { MINI, rng } from './fixtures';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

describe('путь: ресемплинг, драпировка, граница достижимого', () => {
  it('прямой отрезок: сэмплы через 0,25 м, длина сохраняется', () => {
    const s = createPathSamples();
    expect(samplePath([v(0, 0, 0), v(2, 0, 0)], MINI, s)).toBe(9);
    expect(s.dist[8]).toBeCloseTo(2, 6);
  });

  it('по лестнице сэмплы лежат на ступенях, а не на прямой', () => {
    const s = createPathSamples();
    samplePath([v(0.5, 0, 1.25), v(0.5, 3, 6.25)], MINI, s);
    let checked = 0;
    for (let i = 1; i < s.count - 1; i++) {
      const x = s.xyz[i * 3] as number;
      const z = s.xyz[i * 3 + 2] as number;
      if (z > 2.1 && z < 5.9) {
        expect(s.xyz[i * 3 + 1]).toBeCloseTo(groundHeightAt(MINI, x, z), 5);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('через колонну (поверхность дальше 1 м от прямой) лента идёт по прямой', () => {
    const s = createPathSamples();
    samplePath([v(5.5, 0, 2), v(5.5, 0, 5)], MINI, s);
    for (let i = 0; i < s.count; i++) expect(s.xyz[i * 3 + 1]).toBe(0);
  });

  it('граница: по индексу `reachableUpTo`, по длине `reachLength`, полностью достижимый — ∞', () => {
    const s = createPathSamples();
    samplePath([v(1, 0, 1), v(4, 0, 1), v(4, 0, 5)], MINI, s);
    expect(splitDistance(s, 1)).toBeCloseTo(3, 6);
    expect(splitDistance(s, 2)).toBe(Number.POSITIVE_INFINITY);
    expect(splitDistance(s, 0, 5)).toBeCloseTo(5, 6);
    expect(splitDistance(s, 0, 9)).toBe(Number.POSITIVE_INFINITY);
    const p = { x: 0, y: 0, z: 0 };
    expect(pointAtDistance(s, 5, p)).toBe(true);
    expect(p.x).toBeCloseTo(4, 6);
    expect(p.z).toBeCloseTo(3, 6);
  });

  it('лента: полуширина по нормали, ±1 по бокам, длина в вершинах', () => {
    const s = createPathSamples();
    samplePath([v(1, 0, 1), v(3, 0, 1)], null, s);
    const pos = new Float32Array(s.count * 6);
    const side = new Float32Array(s.count * 2);
    const dist = new Float32Array(s.count * 2);
    buildRibbon(s, 0.2, pos, side, dist);
    expect(Math.abs((pos[2] as number) - (pos[5] as number))).toBeCloseTo(0.4, 6);
    expect(pos[0]).toBeCloseTo(1, 6);
    expect([side[0], side[1]]).toEqual([1, -1]);
    expect(dist[(s.count - 1) * 2]).toBeCloseTo(2, 6);
  });

  it('буферы не растут: путь длиннее ёмкости укладывается в неё', () => {
    const s = createPathSamples(64);
    samplePath([v(0, 0, 0), v(500, 0, 0)], null, s);
    expect(s.count).toBeLessThanOrEqual(64);
    expect(s.dist[s.count - 1]).toBeCloseTo(500, 3);
  });
});

describe('поверхность декалей', () => {
  it('квады по верху клеток: высоты = groundHeightAt, верх колонны — не «пол», клетка бочки — пол', () => {
    const a = buildSurfaceArrays(MINI);
    expect(a.positions.length).toBe(MINI.cols * MINI.rows * 12);
    for (const [c, r] of [
      [4, 2],
      [0, 8],
      [1, 11],
      [4, 13],
    ] as const) {
      const i = r * MINI.cols + c;
      for (let k = 0; k < 4; k++) {
        const x = a.positions[(i * 4 + k) * 3] as number;
        const z = a.positions[(i * 4 + k) * 3 + 2] as number;
        const cx = Math.min(Math.max(x, c * 0.5 + 1e-6), c * 0.5 + 0.5 - 1e-6);
        const cz = Math.min(Math.max(z, r * 0.5 + 1e-6), r * 0.5 + 0.5 - 1e-6);
        expect(a.positions[(i * 4 + k) * 3 + 1]).toBeCloseTo(groundHeightAt(MINI, cx, cz), 4);
      }
    }
    const pillar = 6 * MINI.cols + 10;
    const barrel = 2 * MINI.cols + 6;
    expect(MINI.walkable[barrel]).toBe(0);
    expect(a.floor[pillar * 4]).toBe(0);
    expect(a.floor[barrel * 4]).toBe(1);
  });
});

describe('AoE: шейдерная формула совпадает с `inArea` из правил', () => {
  const cases: { shape: AoeShape; dir?: Vec3; size: number; width?: number }[] = [
    { shape: 'sphere', size: 6 },
    { shape: 'emanation', size: 3 },
    { shape: 'cylinder', size: 3, width: 6 },
    { shape: 'cone', dir: v(1.75, 0, 2.5), size: 4.5 },
    { shape: 'cone', dir: v(0, -1, 2), size: 9 },
    { shape: 'line', dir: v(1, 0.2, 1), size: 30, width: 1.5 },
    { shape: 'line', dir: v(0, 0, 1), size: 18 },
    { shape: 'cube', dir: v(1, 0, 0.3), size: 4.5 },
    { shape: 'cube', size: 6 },
  ];
  for (const c of cases) {
    it(`${c.shape}${c.dir ? ` dir(${c.dir.x},${c.dir.y},${c.dir.z})` : ''}`, () => {
      const origin = v(10, 1, 10);
      const a = { ...c, origin, valid: true, affected: [] };
      const u = aoeUniforms(a);
      const rand = rng(c.size * 31 + c.shape.length);
      let inside = 0;
      for (let k = 0; k < 4000; k++) {
        const dy = [-1, 0, 0.5, 2, 4][k % 5] as number;
        const p = v(origin.x + (rand() * 2 - 1) * 14, origin.y + dy, origin.z + (rand() * 2 - 1) * 14);
        const m = aoeMeasure(u, p);
        if (Math.abs(m) < 0.03) continue; // полоса края — неоднозначна для сравнения
        if (c.shape === 'line') {
          // Вертикальное ограничение сечения шейдер режет с допуском 2 см — полосу допуска пропускаем.
          const up = (p.x - origin.x) * u.u.x + (p.y - origin.y) * u.u.y + (p.z - origin.z) * u.u.z;
          if (Math.abs(Math.abs(up) - u.width / 2) < 0.03) continue;
        }
        const ref = inArea(c.shape, origin, c.dir, c.size, c.width, p);
        expect(m > 0, `${JSON.stringify(p)} m=${m}`).toBe(ref);
        if (ref) inside++;
      }
      expect(inside).toBeGreaterThan(10);
    });
  }

  it('нет направления у конуса — пустая область (как в правилах)', () => {
    expect(aoeUniforms({ shape: 'cone', origin: v(0, 0, 0), size: 5, valid: true, affected: [] }).size).toBe(-1);
  });
});

describe('подсветки', () => {
  it('выделение, подсветки, наведённое; несколько колец одного объекта — стопкой', () => {
    const o: OverlayState = {
      selection: ['pim'],
      hovered: { entity: 'corvin' },
      rangeRings: [],
      highlights: [
        { entity: 'corvin', kind: 'enemy' },
        { entity: 'corvin', kind: 'target' },
        { prop: 'chest_trial', kind: 'interactable' },
      ],
      markers: [],
    };
    const slots = highlightSlots(o);
    expect(slots.map((s) => [s.entity ?? s.prop, s.kind, s.stack, s.hovered])).toEqual([
      ['pim', 'selected', 0, false],
      ['corvin', 'enemy', 0, true],
      ['corvin', 'target', 1, true],
      ['chest_trial', 'interactable', 0, false],
    ]);
    expect(highlightSlots({ ...o, highlights: [], hovered: { prop: 'gate' } }).at(-1)).toMatchObject({
      prop: 'gate',
      kind: 'interactable',
      hovered: true,
    });
  });
});

describe('слой оверлеев на данных MockSession (без WebGL)', () => {
  it('бой: кольцо движения, путь с недостижимой частью, атака по возможности; AoE — конус', () => {
    const session = createMockSession('combat');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const outlines: unknown[] = [];
    const layer = createOverlayLayer({ scene, camera }, session.map, OVERLAY_STYLES.manhwa, {
      resolveEntity: (id) => {
        const e = session.getState().entities[id];
        return e ? { pos: e.pos } : undefined;
      },
      onOutline: (items) => outlines.push(items),
    });
    session.input.pointerMove({ point: v(25, 0, 24) });
    layer.set(session.input.overlay);
    layer.update(1 / 60);
    const byName = (n: string) => layer.group.getObjectByName(n) as THREE.Mesh;
    expect(byName('overlay.rings').visible).toBe(true);
    expect(byName('overlay.path').visible).toBe(true);
    expect(byName('overlay.aoe').visible).toBe(false);
    const markers = byName('overlay.markers') as THREE.InstancedMesh;
    const o = session.input.overlay;
    const path = o.path as NonNullable<OverlayState['path']>;
    expect(path.reachableUpTo).toBeLessThan(path.points.length - 1);
    // маркеры оверлея (invalid в конце) + атаки по возможности + конец доступной части
    expect(markers.count).toBe(o.markers.length + path.warnOA.length + 1);

    session.input.pointerMove({ entity: 'corvin', point: v(16.25, 0, 18.25) });
    layer.set(session.input.overlay);
    const slots = highlightSlots(session.input.overlay);
    expect(slots.some((x) => x.entity === 'corvin' && x.hovered)).toBe(true);
    expect((byName('overlay.highlights') as THREE.InstancedMesh).count).toBe(slots.length);
    expect(outlines.length).toBeGreaterThan(0);

    const aoe = createMockSession('aoe');
    layer.set(aoe.input.overlay);
    expect(byName('overlay.aoe').visible).toBe(true);
    layer.setHints({ cover: { at: v(20.25, 0, 14.25), level: 'half' }, highGround: { at: v(20.25, 0, 14.25) } });
    expect((byName('overlay.icons') as THREE.InstancedMesh).count).toBe(2);
    layer.setStyle(OVERLAY_STYLES.pixel);
    layer.dispose();
    expect(scene.children.length).toBe(0);
  });
});
