import { createMockSession, createSession, type InputMode, type OverlayState } from '@luprodo/game';
import type { AoeShape, Vec3 } from '@luprodo/rules';
import { groundHeightAt, inArea } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { aoeMeasure, aoeUniforms } from '../src/overlay/aoe';
import { highlightSlots } from '../src/overlay/highlights';
import { createOverlayLayer } from '../src/overlay/layer';
import { buildRibbon, createPathSamples, pointAtDistance, samplePath, splitDistance } from '../src/overlay/path';
import { DEFAULT_OVERLAY_STYLE, mergeOverlayStyle, OVERLAY_STYLES } from '../src/overlay/style';
import { buildSurfaceArrays, createSurfaceGeometry } from '../src/overlay/surface';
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
  it('fits the decal to every rendered tread rather than clipping into the staircase slope', () => {
    const g = createSurfaceGeometry(MINI);
    const p = g.getAttribute('position');
    const index = g.getIndex() as THREE.BufferAttribute;
    const heights = new Set<number>();
    let area = 0;
    for (let i = 0; i < index.count; i += 6) {
      const a = index.getX(i),
        b = index.getX(i + 2);
      if (p.getX(a) >= 1 || p.getZ(a) < 2 || p.getZ(a) >= 6) continue;
      expect(p.getY(a)).toEqual(p.getY(b));
      heights.add(p.getY(a));
      area += (p.getX(b) - p.getX(a)) * (p.getZ(b) - p.getZ(a));
    }
    expect([...heights]).toEqual(Array.from({ length: 12 }, (_, i) => (i + 1) / 4));
    expect(area).toBeCloseTo(4);
    g.dispose();
  });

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

describe('AoE: terrain projection and rules footprints', () => {
  it('wraps Moonbeam over a lower landing without ignoring its upper limit or projecting down a storey', () => {
    const u = aoeUniforms({ shape: 'cylinder', origin: v(3, 1.5, 3), size: 1.5, width: 12, valid: true, affected: [] });
    expect(aoeMeasure(u, v(4, 0, 3))).toBeCloseTo(0.5);
    expect(aoeMeasure(u, v(4, -1, 3))).toBeLessThan(0);
    expect(aoeMeasure(u, v(4, 14, 3))).toBeLessThan(0);
  });

  it.each(['line', 'cone'] as const)(
    'projects a tilted %s continuously from the caster to the upper landing',
    (shape) => {
      const u = aoeUniforms({
        shape,
        origin: v(0.5, 1, 1),
        sampleHeight: 1,
        dir: v(0, 3, 6),
        size: 9,
        valid: true,
        affected: [],
      });
      for (let z = 1.25; z <= 7; z += 0.25) {
        expect(aoeMeasure(u, v(0.5, groundHeightAt(MINI, 0.5, z), z))).toBeGreaterThan(0);
        expect(aoeMeasure(u, v(0.5, 0, z))).toBeGreaterThan(0);
      }
      expect(aoeMeasure(u, v(2, 0, 2))).toBeLessThan(0);
    },
  );

  it('projects a chest-height Lightning Bolt onto the floor without coloring a higher ledge', () => {
    const u = aoeUniforms({
      shape: 'line',
      origin: v(0, 0.9, 0),
      sampleHeight: 0.9,
      dir: v(0, 0, 1),
      size: 30,
      width: 1.5,
      valid: true,
      affected: [],
    });
    expect(aoeMeasure(u, v(0, 0, 12))).toBeCloseTo(0.75);
    expect(aoeMeasure(u, v(0.8, 0, 12))).toBeLessThan(0);
    expect(aoeMeasure(u, v(0, 2, 12))).toBeLessThan(0);
  });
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
        const dy = (c.shape === 'line' || c.shape === 'cone' ? [-1, 0, 0.5, 1, 1.5] : [-1, 0, 0.5, 2, 4])[
          k % 5
        ] as number;
        const p = v(origin.x + (rand() * 2 - 1) * 14, origin.y + dy, origin.z + (rand() * 2 - 1) * 14);
        const m = aoeMeasure(u, p);
        if (Math.abs(m) < 0.03) continue; // полоса края — неоднозначна для сравнения
        // Ground decals preserve the horizontal footprint of the rules volume.
        const beam = c.shape === 'line' || c.shape === 'cone';
        const direction = beam && c.dir ? { ...c.dir, y: 0 } : c.dir;
        const point = beam || (c.shape === 'cylinder' && dy < 0) ? { ...p, y: origin.y } : p;
        const ref = inArea(c.shape, origin, direction, c.size, c.width, point);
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

describe('spell previews from the current input choice', () => {
  // Use the shipped definitions: the small mock bundle predates point-targeted Spiritual Weapon.
  const session = createSession({ autoAi: false });
  const content = session.content;
  session.dispose();
  const from = v(1, 0, 1);
  const at = v(6, 1, 1);
  const base: OverlayState = { selection: [], markers: [], highlights: [], rangeRings: [] };
  const marker = { at, kind: 'jumpArc' as const };
  function setup() {
    const input: { mode: InputMode } = { mode: { kind: 'select' } };
    const live = {
      get: (id: string) => (id === 'caster' ? { pos: from, facing: 0, moving: false, progress: 1 } : undefined),
    };
    let reduced = false;
    const layer = createOverlayLayer(
      { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
      MINI,
      mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, { aoe: { pulse: 0.35 } }),
      {
        targeting: { content, input, live },
        reducedMotion: () => reduced,
      },
    );
    const mesh = (name: string) =>
      layer.group.getObjectByName(`overlay.${name}`) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const instances = (name: string) =>
      layer.group.getObjectByName(`overlay.${name}`) as THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    function aim(action: string, targeting: 'point' | 'area', variant?: string) {
      input.mode = {
        kind: 'targeting',
        choice: { action, variant },
        actor: 'caster',
        picked: [],
        needed: 1,
        targeting,
      };
    }
    return {
      layer,
      aim,
      mesh,
      instances,
      reduce: () => {
        reduced = true;
      },
      input,
    };
  }

  it('distinguishes spell tones, keeps invalid colors separate and restores the active skin on a neutral action', () => {
    const { layer, aim, mesh, reduce } = setup();
    const area = mesh('aoe').material.uniforms;
    const aoe = { shape: 'sphere' as const, size: 2, valid: true, origin: at, affected: [] };
    const color = (action: string) => {
      aim(action, 'area');
      layer.set({ ...base, aoe });
      return area.uFill?.value.getHexString();
    };
    const tones = ['fireball', 'coneOfCold', 'lightningBolt', 'moonbeam', 'web', 'throwPotion'].map(color);
    expect(tones).toEqual(['ff711e', '52defc', '6e92ff', 'ffd652', 'b175fa', '5cedb3']);
    expect(color('iceStorm')).toBe(tones[1]);
    aim('breathWeapon', 'area', 'lightning');
    layer.set({ ...base, aoe });
    expect(area.uFill?.value.getHexString()).toBe(tones[2]);
    expect(color('meteorSwarm')).toBe(tones[0]);
    layer.set({ ...base, aoes: [aoe, { ...aoe, origin: from, valid: false }] });
    expect(area.uPlacedCount?.value).toBe(1);
    expect(area.uValid?.value).toBe(0);
    expect(area.uInvalid?.value.getHexString()).toBe('9a9a9a');
    expect(area.uPulse?.value).toBe(0.35);
    layer.update(0.25);
    reduce();
    layer.update(0.5);
    expect(area.uTime?.value).toBe(0.25);
    layer.setStyle(mergeOverlayStyle(OVERLAY_STYLES.pixel, { aoe: { edge: '#855b3e' } }));
    expect(area.uPulse?.value).toBe(0);
    expect(area.uFill?.value.getHexString()).toBe(tones[0]);
    expect(area.uEdge?.value.getHexString()).toBe('88411e');
    expect(color('shatter')).toBe('ff9933');
    expect(area.uEdge?.value.getHexString()).toBe('855b3e');
    layer.dispose();
  });

  it('arcs from the live caster or walk destination, retains warning markers and hides invalid or cancelled previews', () => {
    const { layer, aim, mesh, instances, input } = setup();
    const arc = instances('teleportArc');
    const markers = instances('markers');
    const sigil = mesh('sigil');
    const uniforms = sigil.material.uniforms;
    const original = { ...base, markers: [marker, { kind: 'invalid' as const, at: from }] };
    aim('mistyStep', 'point');
    layer.set(original);
    layer.setHints({ highGround: { at: from } });
    expect(original.markers).toHaveLength(2);
    expect(markers.count).toBe(1);
    expect(sigil.visible && arc.visible).toBe(true);
    expect(uniforms.uSummon?.value).toBe(false);
    expect(uniforms.uInk?.value.getHexString()).toBe('7df2ff');
    expect(uniforms.uTarget?.value.toArray()).toEqual([6, 1, 1, 0.62]);
    const dot = (i: number) => {
      const m = new THREE.Matrix4();
      arc.getMatrixAt(i, m);
      return new THREE.Vector3().setFromMatrixPosition(m);
    };
    expect(arc.count).toBeGreaterThan(10);
    expect(dot(0).x).toBeCloseTo(from.x + (at.x - from.x) / (arc.count + 1));
    expect(dot(Math.floor(arc.count / 2)).y).toBeGreaterThan(at.y);
    expect(dot(arc.count - 1).x).toBeLessThan(at.x);
    aim('dimensionDoor', 'point');
    layer.set({ ...original, path: { points: [from, v(4, 0, 1)], total: 3, reachableUpTo: 1, warnOA: [] } });
    expect(dot(0).x).toBeGreaterThan(4);
    layer.set({ ...base, markers: [{ kind: 'invalid', at }] });
    expect([arc.visible, sigil.visible, markers.count]).toEqual([false, false, 1]);
    aim('jump', 'point');
    layer.set({ ...base, markers: [marker] });
    expect([arc.visible, sigil.visible, markers.count]).toEqual([false, false, 1]);
    input.mode = { kind: 'select' };
    layer.set(base);
    expect([arc.visible, sigil.visible, markers.count]).toEqual([false, false, 0]);
    let released = 0;
    for (const resource of [sigil.material, arc.geometry, arc.material])
      resource.addEventListener('dispose', () => released++);
    layer.dispose();
    expect(released).toBe(3);
    expect([arc.parent, sigil.parent]).toEqual([null, null]);
  });

  it('sizes golden summon runes by the creature footprint or the aimed Blade variant without drawing a trajectory', () => {
    const { layer, aim, mesh, instances } = setup();
    const sigil = mesh('sigil');
    const uniforms = sigil.material.uniforms;
    expect(sigil.geometry).toBe(mesh('aoe').geometry);
    for (const [action, radius, variant] of [
      ['spiritualWeapon', 0.5],
      ['summonElemental', 0.5],
      ['guardianOfFaith', 1],
      ['bladeOfDisaster', 1.5, 'aim'],
    ] as const) {
      aim(action, 'point', variant);
      layer.set({ ...base, markers: [marker] });
      expect(sigil.visible, action).toBe(true);
      expect(uniforms.uTarget?.value.w).toBe(radius);
      expect(uniforms.uSummon?.value).toBe(true);
      expect(uniforms.uInk?.value.getHexString()).toBe('ffd86b');
      expect(mesh('teleportArc').visible).toBe(false);
      expect(instances('markers').count).toBe(0);
    }
    expect(uniforms.uPulse?.value).toBe(0.35);
    layer.setStyle(OVERLAY_STYLES.pixel);
    expect(uniforms.uPulse?.value).toBe(0);
    layer.set(base);
    expect(sigil.visible).toBe(false);
    layer.dispose();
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
    expect(slots.length).toBeGreaterThanOrEqual(3);
    expect(byName('overlay.highlights').geometry.drawRange.count).toBeGreaterThan(0);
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

describe('set() и подсказки', () => {
  it('keeps four independent meteor footprints and all four caster rings, then clears prior impacts', () => {
    const layer = createOverlayLayer(
      { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
      MINI,
      DEFAULT_OVERLAY_STYLE,
    );
    const aoes = [1, 2, 3, 4].map((x) => ({
      shape: 'sphere' as const,
      size: 12,
      origin: v(x, 0, 1),
      valid: x !== 4,
      affected: [],
    }));
    const rangeRings = [3, 6, 9, 12].map((radius) => ({ kind: 'action' as const, radius, center: v(4, 0, 4) }));
    const base: OverlayState = { selection: [], markers: [], highlights: [], rangeRings };
    const material = (name: string) =>
      (layer.group.getObjectByName(`overlay.${name}`) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>)
        .material;
    const area = material('aoe').uniforms,
      rings = material('rings').uniforms;
    layer.set({ ...base, aoe: aoes.at(-1), aoes });
    expect(area.uPlacedCount?.value).toBe(3);
    expect(area.uPlaced?.value.map((p: THREE.Vector4) => p.toArray())).toEqual([
      [1, 0, 1, 12],
      [2, 0, 1, 12],
      [3, 0, 1, 12],
    ]);
    expect(area.uOrigin?.value.toArray()).toEqual([4, 0, 1]);
    expect(area.uValid?.value).toBe(0);
    expect(rings.uRingCount?.value).toBe(4);
    expect(rings.uRings?.value.map((r: THREE.Vector4) => r.toArray())).toEqual(
      rangeRings.map(({ radius }) => [4, 0, 4, radius]),
    );
    layer.set({ ...base, aoes: aoes.slice(0, 2) });
    expect(area.uPlacedCount?.value).toBe(1);
    expect(area.uOrigin?.value.x).toBe(2);
    layer.set({ ...base, aoe: aoes[0] });
    expect(area.uPlacedCount?.value).toBe(0);
    layer.dispose();
  });

  it('draws the bell, chalk, and translucent fork independently and disposes their resources', () => {
    const layer = createOverlayLayer(
      { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
      MINI,
      DEFAULT_OVERLAY_STYLE,
    );
    const empty: OverlayState = { selection: [], rangeRings: [], markers: [], highlights: [] };
    const center = v(4, 0, 4);
    const mesh = (name: string) =>
      layer.group.getObjectByName(`overlay.${name}`) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const bell = mesh('bellZone'),
      chalk = mesh('chalkMarks'),
      ghost = mesh('forkGhostPath');
    expect([bell.visible, chalk.visible, ghost.visible]).toEqual([false, false, false]);
    const colors = new Map<string, number>();
    for (const controller of ['alpha', 'beta', 'contested', 'empty', 'hidden'] as const) {
      layer.set({ ...empty, bellZone: { center, radius: 3, controller } });
      expect(bell.visible).toBe(true);
      expect(bell.material.uniforms.zone?.value.toArray()).toEqual([4, 0, 4, 3]);
      colors.set(controller, bell.material.uniforms.chalk?.value.getHex());
    }
    expect(new Set(colors.values()).size).toBe(4);
    expect(colors.get('empty')).toBe(colors.get('hidden'));
    const from = v(2, 0, 4);
    layer.set(
      {
        ...empty,
        chalkMarks: [
          { id: 'one', kind: 'push', from, to: center, authorInitial: 'Я', acked: true },
          { id: 'two', kind: 'danger', to: from, authorInitial: 'B' },
        ],
        forkGhostPath: [from, center],
      },
      { reachLength: 0.1 },
    );
    expect([bell.visible, chalk.visible, ghost.visible]).toEqual([false, true, true]);
    expect(chalk.geometry.index?.count).toBeGreaterThan(ghost.geometry.index?.count ?? 0);
    expect(ghost.material.uniforms.opacity?.value).toBeLessThan(1);
    expect(mesh('path').visible).toBe(false);
    const badges = layer.group.children.filter((x) => x.name === 'overlay.chalk.badge');
    expect(badges.map((x) => x.userData.text)).toEqual(['Я » ✓', 'B !']);
    layer.set({ ...empty, chalkMarks: [{ kind: 'go', from, to: center, draft: true }] });
    expect(badges.every((b) => !b.parent)).toBe(true);
    expect(ghost.visible).toBe(false);
    layer.set(empty);
    expect(chalk.visible).toBe(false);
    expect(layer.group.getObjectByName('overlay.chalk.badge')).toBeUndefined();
    layer.dispose();
    expect([bell.parent, chalk.parent, ghost.parent]).toEqual([null, null, null]);
  });

  it('keeps A/B ribbons and endpoint glyphs independent of normal reach hints and cleans them up', () => {
    const layer = createOverlayLayer(
      { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
      MINI,
      DEFAULT_OVERLAY_STYLE,
    );
    const base: OverlayState = { selection: [], rangeRings: [], highlights: [], markers: [] };
    const options = [
      { id: 'B' as const, threats: 1, path: [v(1, 0, 1), v(1, 0, 4)] },
      { id: 'A' as const, threats: 0, path: [v(1, 0, 1), v(3, 0, 1)] },
    ];
    const overlay = { ...base, shotAnglePaths: options };
    layer.set(overlay);
    layer.setHints({ reachLength: 0.1 });
    layer.setStyle(OVERLAY_STYLES.pixel);
    const find = (name: string) =>
      layer.group.getObjectByName(`overlay.${name}`) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(find('path').visible).toBe(false);
    for (const id of ['A', 'B']) {
      const ribbon = find(`shot.${id}`);
      expect(ribbon.visible).toBe(true);
      expect(ribbon.material.uniforms.uAngle?.value).toBe(id === 'A' ? 1 : 2);
      expect(ribbon.material.uniforms.uSplit?.value).toBeGreaterThan(10);
      expect(find(`shot.end.${id}`).visible).toBe(true);
    }
    expect(find('shot.end.A').position.x).toBe(3);
    expect(find('shot.end.B').position.z).toBe(4);
    layer.set({ ...overlay, shotAnglePaths: options.slice(1) });
    expect(find('shot.B').visible).toBe(false);
    expect(find('shot.end.B').visible).toBe(false);
    layer.set(base);
    expect(find('shot.A').visible).toBe(false);
    expect(find('shot.end.A').visible).toBe(false);
    layer.dispose();
  });
  it('новый оверлей сбрасывает устаревшие значки подсказок; подсказки можно передать вместе с ним', () => {
    const scene = new THREE.Scene();
    const layer = createOverlayLayer({ scene, camera: new THREE.PerspectiveCamera() }, MINI, DEFAULT_OVERLAY_STYLE);
    const icons = () => (layer.group.getObjectByName('overlay.icons') as THREE.InstancedMesh).count;
    const base: OverlayState = { selection: [], rangeRings: [], highlights: [], markers: [] };
    layer.set(base);
    layer.setHints({ cover: { at: v(2, 0, 2), level: 'full' } });
    expect(icons()).toBe(1);
    layer.set({ ...base });
    expect(icons()).toBe(0);
    layer.set({ ...base }, { cover: { at: v(2, 0, 2), level: 'half' }, highGround: { at: v(2, 0, 2) } });
    expect(icons()).toBe(2);
    layer.dispose();
  });
});

describe('выразительность OverlayStyle', () => {
  const materials = (g: THREE.Object3D) => {
    const out: THREE.ShaderMaterial[] = [];
    g.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m?.isShaderMaterial) out.push(m);
    });
    return out;
  };

  it('значения по умолчанию = прежние константы шейдеров (вид не меняется)', () => {
    expect(DEFAULT_OVERLAY_STYLE.blending).toBe('normal');
    expect(DEFAULT_OVERLAY_STYLE.aoe.pattern).toEqual({ kind: 'solid', scale: 0.35, angle: 45 });
    expect(DEFAULT_OVERLAY_STYLE.path.tickHalfWidth).toBe(0.045);
    expect(DEFAULT_OVERLAY_STYLE.path.offset).toBe(0.006);
    expect(DEFAULT_OVERLAY_STYLE.highlight.hoverPulseAmplitude).toBe(0.22);
    expect(DEFAULT_OVERLAY_STYLE.highlight.offset).toBe(0.012);
    expect(DEFAULT_OVERLAY_STYLE.markers.offset).toBe(0.02);
    expect(DEFAULT_OVERLAY_STYLE.markers.glyphs).toEqual({});
  });

  it('режим смешивания применяется ко всем материалам; multiply — с premultipliedAlpha', () => {
    const layer = createOverlayLayer(
      { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
      MINI,
      DEFAULT_OVERLAY_STYLE,
    );
    const all = materials(layer.group);
    expect(all.length).toBeGreaterThanOrEqual(6);
    for (const m of all) expect(m.blending).toBe(THREE.NormalBlending);
    layer.setStyle(mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, { blending: 'additive' }));
    for (const m of all) expect(m.blending).toBe(THREE.AdditiveBlending);
    layer.setStyle(mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, { blending: 'multiply' }));
    for (const m of all) {
      expect(m.blending).toBe(THREE.MultiplyBlending);
      expect(m.premultipliedAlpha).toBe(true);
      expect(m.uniforms.uBlendMode?.value).toBe(2);
    }
    layer.dispose();
  });

  it('узор заливки AoE: штриховка/полутон с масштабом и углом — в uniforms', () => {
    const layer = createOverlayLayer(
      { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() },
      MINI,
      mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, { aoe: { pattern: { kind: 'hatch', scale: 0.5, angle: 30 } } }),
    );
    const aoe = (layer.group.getObjectByName('overlay.aoe') as THREE.Mesh).material as THREE.ShaderMaterial;
    expect(aoe.uniforms.uPattern?.value).toBe(1);
    expect(aoe.uniforms.uPatternScale?.value).toBe(0.5);
    expect(aoe.uniforms.uPatternAngle?.value).toBeCloseTo(Math.PI / 6, 9);
    layer.setStyle(mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, { aoe: { pattern: { kind: 'halftone' } } }));
    expect(aoe.uniforms.uPattern?.value).toBe(2);
    layer.dispose();
  });

  it('глиф скина для вида значка: текстура не копируется при слиянии, значки вида идут в свой меш', () => {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const style = mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, { markers: { glyphs: { invalid: tex, coverHalf: tex } } });
    expect(style.markers.glyphs.invalid).toBe(tex);
    const layer = createOverlayLayer({ scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() }, MINI, style);
    layer.set(
      {
        selection: [],
        rangeRings: [],
        highlights: [],
        markers: [
          { at: v(1, 0, 1), kind: 'invalid' },
          { at: v(2, 0, 1), kind: 'moveDest' },
        ],
      },
      { cover: { at: v(1, 0, 1), level: 'half' } },
    );
    const sdf = layer.group.getObjectByName('overlay.markers') as THREE.InstancedMesh;
    const glyph = layer.group.getObjectByName('overlay.glyph.invalid') as THREE.InstancedMesh;
    const icon = layer.group.getObjectByName('overlay.glyph.coverHalf') as THREE.InstancedMesh;
    expect(sdf.count).toBe(1);
    expect(glyph.count).toBe(1);
    expect(icon.count).toBe(1);
    expect((glyph.material as THREE.ShaderMaterial).uniforms.uGlyph?.value).toBe(tex);
    let disposed = 0;
    tex.addEventListener('dispose', () => disposed++);
    layer.dispose();
    expect(disposed).toBe(0); // текстура принадлежит скину — слой её не освобождает
  });
});

describe('конусы обзора врагов (visionCones)', () => {
  it('скрыты (0 draw calls) при пустом списке, строят алый веер + контур на y + 0.045, поддерживают alert и чисто диспозятся', () => {
    const scene = new THREE.Scene();
    const layer = createOverlayLayer({ scene, camera: new THREE.PerspectiveCamera() }, MINI, DEFAULT_OVERLAY_STYLE);
    const fill = layer.group.getObjectByName('overlay.visionCones') as THREE.Mesh;
    const edge = layer.group.getObjectByName('overlay.visionCones.outline') as THREE.Mesh;
    expect(fill).toBeInstanceOf(THREE.Mesh);
    expect(edge).toBeInstanceOf(THREE.Mesh);
    expect(fill.visible).toBe(false);
    expect(edge.visible).toBe(false);

    const base: OverlayState = { selection: [], rangeRings: [], highlights: [], markers: [] };
    layer.set({ ...base, visionCones: [] });
    expect(fill.visible).toBe(false);
    expect(edge.visible).toBe(false);
    expect(fill.geometry.drawRange.count).toBe(0);
    expect(edge.geometry.drawRange.count).toBe(0);

    const fillGeoRef = fill.geometry;
    const edgeGeoRef = edge.geometry;
    layer.set({
      ...base,
      visionCones: [
        {
          entityId: 'bandit1',
          points: [v(4, 0, 4), v(2, 0, 8), v(4, 0, 9), v(6, 0, 8)],
        },
        {
          entityId: 'corvin',
          alert: true,
          points: [v(10, 1.5, 10), v(8, 1.5, 14), v(12, 1.5, 14)],
        },
      ],
    });
    expect(fill.visible).toBe(true);
    expect(edge.visible).toBe(true);
    // Буферы переиспользуются (без пересоздания BufferGeometry).
    expect(fill.geometry).toBe(fillGeoRef);
    expect(edge.geometry).toBe(edgeGeoRef);
    // 2 треугольника (6 индексов) для 4-точечного веера + 1 треугольник (3 индекса) для 3-точечного = 9.
    expect(fill.geometry.drawRange.count).toBe(9);
    // 4 + 3 = 7 рёбер периметра × 6 индексов = 42.
    expect(edge.geometry.drawRange.count).toBe(42);

    const pos = fill.geometry.getAttribute('position') as THREE.BufferAttribute;
    const alpha = fill.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const alert = fill.geometry.getAttribute('aAlert') as THREE.BufferAttribute;
    expect(pos.getY(0)).toBeCloseTo(0.045, 5);
    expect(alpha.getX(0)).toBeCloseTo(0.18, 5);
    expect(alert.getX(0)).toBe(0);
    expect(pos.getY(4)).toBeCloseTo(1.545, 5);
    expect(alpha.getX(4)).toBeCloseTo(0.3, 5);
    expect(alert.getX(4)).toBe(1);

    const fillMat = fill.material as THREE.ShaderMaterial;
    expect(fillMat.polygonOffset).toBe(true);
    expect(fillMat.depthWrite).toBe(false);
    layer.update(0.1);
    expect(fillMat.uniforms.uTime?.value).toBeCloseTo(0.1, 5);

    // Очистка снова прячет оба меша (0 draw calls).
    layer.set({ ...base });
    expect(fill.visible).toBe(false);
    expect(edge.visible).toBe(false);

    layer.dispose();
    expect(scene.children.length).toBe(0);
  });
});
