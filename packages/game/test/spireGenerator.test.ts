import { BATTLE_ARENAS, loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  canLand,
  compileMap,
  coverBetween,
  createInitialState,
  createRng,
  fieldAt,
  findPath,
  flatDistance,
  hasLineOfSight,
  type MapDef,
  type MapProp,
  type Vec3,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { createArchetypeDraft } from '../src/creator/builder';
import {
  ALTAR,
  AWAKEN,
  createTowerBattleSession,
  createTowerRun,
  generateSpireMap,
  generateTowerFloor,
  SPIRE_BIOMES,
  SPIRE_PROPS,
  spireBiome,
  spireItems,
  spireReserve,
  spireScenario,
  validateSpireMap,
} from '../src/tower';

const content = loadBundle(STAGE0_PACKS);
const party = (['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'] as const).map((id) =>
  createArchetypeDraft(id, content, { level: 3 }),
);
const run = createTowerRun({ party, runId: 'probe', seed: 'starglass', difficulty: 'iron' }, content);
const session = (floor: number, scout = false) =>
  createTowerBattleSession({ ...run, floor }, content, { autoAi: false, scout });
const actor = 'spire_0';
function approach(def: MapDef, p: MapProp) {
  const map = compileMap(def),
    start = def.spawns[0]?.pos;
  if (!start) throw new Error('No start');
  for (let i = 0; i < map.walkable.length; i++) {
    const pos: Vec3 = {
      x: (i % map.cols) * 0.5 + 0.25,
      z: Math.floor(i / map.cols) * 0.5 + 0.25,
      y: map.height[i] ?? 0,
    };
    if (flatDistance(p.pos, pos) > 1.9 || Math.abs(pos.y - p.pos.y) > 0.25 || !canLand(map, pos, 0.5)) continue;
    if (findPath(map, start, pos, { radius: 0.5 })) return pos;
  }
  throw new Error(`${def.id}: inaccessible ${p.id}`);
}
function beside(b: ReturnType<typeof session>, kind: string, who = actor) {
  const p = b.map.def.props.find((q) => q.kind === kind);
  expect.assert(p);
  const state = structuredClone(b.getState()),
    hero = state.entities[who];
  expect.assert(hero);
  hero.pos = approach(b.map.def, p);
  hero.hp.current = 1;
  if (state.combat) {
    state.combat.index = state.combat.order.findIndex((c) => c.entityId === who);
    state.combat.turn.actorId = who;
  }
  b.debug.load(state);
  return p;
}

describe('Spire plans', () => {
  it('builds 416 traversable chambers with full formations, independent of the simulator registry', () => {
    const ordinary = new Set(BATTLE_ARENAS.map((a) => a.id)),
      geometries = new Map<number, Set<string>>();
    const registry = { ...content, ...spireItems(content), props: { ...content.props, ...SPIRE_PROPS } };
    for (let i = 0; i < 52; i++)
      for (let floor = 1; floor <= 8; floor++) {
        const seed = `survey-${i}`,
          def = generateSpireMap(seed, floor, content);
        expect(def.id).toBe(`spire_${SPIRE_BIOMES[spireBiome(floor)].slug}_${seed}_f${floor}`);
        if (spireBiome(floor) === 'spirePinnacle') expect(def.ceilingY).toBeUndefined();
        else expect(def.ceilingY).toBeGreaterThan(4.5);
        expect(ordinary.has(def.id)).toBe(false);
        expect(validateSpireMap(def, content), def.id).toBe(true);
        const map = compileMap(def),
          state = createInitialState({ content: registry, map, seed, scenario: spireScenario(def) });
        expect(Object.keys(state.entities)).toHaveLength(10);
        const start = state.entities[actor];
        expect.assert(start);
        for (const p of def.spawns) {
          expect(canLand(map, p.pos, 1.5)).toBe(true);
          expect(findPath(map, p.pos, start.pos, { radius: 1.5 }), `${def.id}:${p.id}`).not.toBeNull();
        }
        const kinds = def.props.map((p) => p.kind);
        expect(kinds).toEqual(expect.arrayContaining(['spireChest', 'spireShrine', 'spireBrazier']));
        for (const p of def.props) if (p.interact) approach(def, p);
        const biome = spireBiome(floor);
        if (biome === 'spireCatwalks' || biome === 'spirePrism')
          expect(kinds.filter((k) => k === 'relay')).toHaveLength(2);
        if (biome === 'spireCrucible') {
          expect(kinds).toEqual(expect.arrayContaining(['drain', 'spireVat']));
          expect(['rain', 'fog']).toContain(def.field?.weather);
        }
        if (floor === 7) {
          expect(kinds.filter((k) => k === 'spireObelisk')).toHaveLength(4);
          expect(state.entities.guard_0?.pos.y).toBe(1.5);
        }
        if (biome === 'spireCatwalks' || biome === 'spirePinnacle')
          expect(def.brushes.some((b) => b.kind === 'wall' && b.material === 'void' && b.max.y === 0.01)).toBe(true);
        const shapes = geometries.get(floor) ?? new Set<string>();
        shapes.add(JSON.stringify([def.brushes, def.props.map((p) => p.pos)]));
        geometries.set(floor, shapes);
      }
    for (const [floor, shapes] of geometries) expect(shapes.size, `floor ${floor}`).toBeGreaterThan(47);
  }, 90000);
  it('replays geometry, varies repeated biomes and reserves the summit for every seventh trial', () => {
    const plan = (floor: number) => generateTowerFloor(run, content, floor);
    expect(plan(1)).toEqual(plan(1));
    expect(plan(1).spireMap.brushes).not.toEqual(plan(5).spireMap.brushes);
    expect(plan(3).spireMap.brushes).not.toEqual(plan(6).spireMap.brushes);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 70].map(spireBiome)).toEqual([
      'spireCrucible',
      'spireCatwalks',
      'spirePrism',
      'spireVault',
      'spireCrucible',
      'spirePrism',
      'spirePinnacle',
      'spireCatwalks',
      'spirePrism',
      'spireVault',
      'spireCrucible',
      'spirePinnacle',
      'spirePinnacle',
    ]);
  });
  it.each([1, 2, 3, 4, 7])('has a validated reserve with six guard pads on floor %i', (floor) => {
    const reserve = spireReserve('backup', floor, content);
    expect(reserve.spawns).toHaveLength(10);
    expect(validateSpireMap(reserve, content)).toBe(true);
    expect(spireReserve('other', floor, content).brushes).toEqual(reserve.brushes);
  });
  it('rejects off-grid, non-finite, sealed and undersized approaches', () => {
    const def = generateSpireMap('damaged', 2, content);
    for (const x of [3, NaN, 99]) {
      const bad = structuredClone(def),
        spawn = bad.spawns[0];
      expect.assert(spawn);
      spawn.pos.x = x;
      expect(validateSpireMap(bad, content)).toBe(false);
    }
    for (const width of [0, 2]) {
      const bad = structuredClone(def);
      const z = bad.size.d / 2;
      for (const [min, max] of [
        [0, z - width / 2],
        [z + width / 2, bad.size.d],
      ] as const)
        bad.brushes.push({
          id: `seal${min}`,
          kind: 'wall',
          material: 'basalt',
          min: { x: 10, y: 0, z: min },
          max: { x: 11, y: 5, z: max },
        });
      expect(validateSpireMap(bad, content)).toBe(false);
    }
  });
});

describe('Tower transport', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 14])(
    'floor %i: real initiative, loot, one-use altar, no global registrations',
    (floor) => {
      const b = session(floor);
      try {
        expect(b.getState().combat?.field?.weather).toBe(b.map.def.field?.weather);
        expect(b.map.def.id).toBe(b.config.arenaId);
        expect(content.maps[b.map.def.id]).toBeUndefined();
        expect(content.props?.spireShrine).toBeUndefined();
        const chest = beside(b, 'spireChest');
        const loot = { t: 'interact', actor, verb: 'loot', target: { prop: chest.id } } as const;
        const initial = b.getState().entities[actor]?.inventory.length ?? 0;
        expect(b.send(loot).ok).toBe(true);
        b.send(loot);
        expect(b.getState().entities[actor]?.inventory.length).toBe(initial + 2);
        beside(b, 'spireShrine');
        const use = { t: 'interact', actor, verb: 'use', target: { prop: ALTAR } } as const;
        expect(b.send(use).ok).toBe(true);
        expect(b.send(use).ok).toBe(false);
        expect(b.getState().entities[actor]?.hp.current).toBe(9);
        expect(b.getState().entities[actor]?.statuses.some((s) => s.statusId === 'bless')).toBe(true);
        expect(b.getState().combat?.turn.bonusUsed).toBe(true);
      } finally {
        b.dispose();
      }
    },
  );
  it.each([
    [1, 'drain'],
    [2, 'relay'],
    [3, 'relay'],
    [5, 'drain'],
    [6, 'relay'],
    [7, 'quench'],
  ] as const)('uses the %i field device %s', (floor, kind) => {
    const b = session(floor);
    try {
      const p = beside(b, kind),
        device = b.map.def.field?.devices.find((d) => d.prop === p.id);
      expect.assert(device);
      const before = b.getState();
      expect(b.send({ t: 'interact', actor, verb: 'use', target: { prop: p.id } }).ok).toBe(true);
      const after = b.getState();
      expect(after.combat?.turn.bonusUsed).toBe(true);
      if (device.kind === 'relay') expect(after.entities[actor]?.pos).toEqual(device.exit);
      else expect(after.props[p.id]?.active).toBe(true);
      if (device.kind === 'drain') {
        const patch = b.map.def.field?.patches.find((x) => x.id === device.patch);
        expect.assert(patch);
        const point = { x: patch.x0 + 0.25, z: patch.z0 + 0.25, y: 0 };
        expect(fieldAt(before, b.content, undefined, point).water).toBe(true);
        expect(fieldAt(after, b.content, undefined, point).water).toBe(false);
      }
    } finally {
      b.dispose();
    }
  });
  it('caps obelisk cover at three quarters in the live map', () => {
    const b = session(4);
    try {
      const p = b.map.def.props.find((q) => q.kind === 'spireObelisk');
      expect.assert(p);
      expect(b.map.blockers.find((q) => q.propId === p.id)?.cover).toBe('threeQuarters');
      expect(coverBetween(b.map, { ...p.pos, x: p.pos.x - 1.5 }, { ...p.pos, x: p.pos.x + 1.5 })).toBe('threeQuarters');
    } finally {
      b.dispose();
    }
  });
  it('detonates a vat with a fire attack and leaves a burning surface', () => {
    const b = session(1);
    try {
      const wizard = 'spire_3',
        vat = beside(b, 'spireVat', wizard);
      const st = structuredClone(b.getState()),
        caster = st.entities[wizard];
      expect.assert(caster);
      caster.hp.current = caster.hp.max;
      for (let shot = 0; shot < 12 && !b.getState().props[vat.id]?.destroyed; shot++) {
        b.debug.load({ ...st, rng: createRng(`vat:${shot}`) });
        const hit = b.send({ t: 'useAction', actor: wizard, action: 'fireBolt', targets: { props: [vat.id] } });
        expect(hit.ok).toBe(true);
      }
      expect(b.getState().props[vat.id]?.destroyed).toBe(true);
      expect(b.getState().hazards.some((h) => h.hazard === 'fire')).toBe(true);
    } finally {
      b.dispose();
    }
  });
  it('the crystal teeth cut sight and can be destroyed', () => {
    const b = session(3);
    const p = b.map.def.props.find((x) => x.kind === 'spireCrystal');
    expect.assert(p);
    expect(hasLineOfSight(b.map, { ...p.pos, x: p.pos.x - 2 }, { ...p.pos, x: p.pos.x + 2 })).toBe(false);
    expect(b.getState().props[p.id]?.hp).toBeGreaterThan(0);
    b.dispose();
  });
  it.each([1, 2, 3, 4, 7])(
    'scouts floor %i, chooses a vow and wakes the same guards, with field devices restored',
    (floor) => {
      const b = session(floor, true),
        direct = session(floor);
      try {
        expect(b.getState().mode).toBe('exploration');
        expect(b.getState().entities.guard_0).toBeUndefined();
        beside(b, 'spireShrine');
        expect(b.send({ t: 'interact', actor, verb: 'use', target: { prop: ALTAR } }).ok).toBe(true);
        expect(b.getState().mode).toBe('dialogue');
        expect(b.send({ t: 'dialogueChoose', optionId: 'mend' }).ok).toBe(true);
        expect(b.getState().entities[actor]?.hp.current).toBe(19);
        b.live.tick();
        expect(b.getState().mode).toBe('exploration');
        const wake = b.map.def.zones.find((q) => q.id === AWAKEN)?.poly[0]?.x;
        expect.assert(wake);
        const start = b.map.def.spawns[0]?.pos;
        expect.assert(start);
        const dest = Array.from(b.map.height, (y, i) => ({
          x: (i % b.map.cols) * 0.5 + 0.25,
          z: Math.floor(i / b.map.cols) * 0.5 + 0.25,
          y,
        })).find(
          (pos) =>
            pos.x >= wake &&
            pos.x < wake + 1 &&
            canLand(b.map, pos, 0.5) &&
            findPath(b.map, start, pos, { radius: 0.5 }),
        );
        expect.assert(dest);
        expect(b.send({ t: 'moveTo', actor, dest, group: false }).ok).toBe(true);
        b.live.tick(Date.now() + 60000);
        expect(b.getState().flags[`zone:${AWAKEN}`]).toBe(true);
        expect(b.getState().mode).toBe('combat');
        expect(b.getState().entities.guard_0?.hp).toEqual(direct.getState().entities.guard_0?.hp);
        expect(b.map.def.field?.devices).toEqual(direct.map.def.field?.devices);
        expect(b.getState().props[ALTAR]?.active).toBe(true);
      } finally {
        b.dispose();
        direct.dispose();
      }
    },
  );
});
