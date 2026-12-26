import { describe, expect, it } from 'vitest';
import {
  type ContentBundle,
  type Creature,
  canLand,
  compileMap,
  coverAgainst,
  coverBetween,
  createRng,
  DEFAULT_HOUSE_RULES,
  damageProp,
  emptyContentBundle,
  endConcentration,
  findPath,
  type GameEvent,
  type GameState,
  type HazardInstance,
  hasLineOfSight,
  touchesHazard,
} from '../../src';
import { disintegrateWall, runHazard } from '../../src/combat/hazards';
import { hazardEffect } from '../../src/effects/handlers/hazard';
import { makeSession } from '../../src/pipeline/resolve';
import { mapView } from '../../src/spatial/mapView';
import {
  bladeBarrierCover,
  canDisintegrateWall,
  filterGlobeTargets,
  globeBlocksHazard,
  globeBlocksSpell,
  hazardObscures,
  isSpellBlockedByBarrier,
  stonePanel,
  suggestBarrierPlacement,
  validBarrierPlacement,
  WALL_PANEL_LENGTH,
  wallBlocks,
  wallPanels,
} from '../../src/spatial/walls';
import { makeMapDef, v } from '../fixtures/miniMap';

function makeCreature(id: string, x: number, y: number, z: number, faction: 'party' | 'hostile' = 'party'): Creature {
  return {
    id,
    templateId: id,
    name: id,
    faction,
    controller: faction === 'party' ? 'p1' : 'ai',
    pos: v(x, y, z),
    facing: 0,
    size: 'medium',
    abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 10, cha: 10 },
    classes: [{ classId: 'wizard', level: 12 }],
    hp: { current: 100, max: 100, temp: 0 },
    resources: {},
    statuses: [],
    features: [],
    actions: ['globeOfInvulnerability', 'wallOfIce', 'bladeBarrier', 'arcaneGate', 'bonesOfTheEarth'],
    reactions: [],
    proficiencies: { saves: [], skills: {}, armor: [], weapons: [] },
    equipment: {},
    inventory: [],
    life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
    reactionPolicy: {},
    modelKey: 'wizard',
  };
}

function makeContent(): ContentBundle {
  const base = { source: 'SRD5.2.1', license: 'CC-BY-4.0' as const, pack: 'core-srd521' as const };
  const empty = emptyContentBundle();
  return {
    ...empty,
    classes: {
      wizard: {
        ...base,
        id: 'wizard',
        name: 'wizard',
        description: 'wizard',
        hitDie: 6,
        primary: ['int'],
        saves: ['int', 'wis'],
        proficiencies: { armor: [], weapons: ['simple'], skills: { choose: 2, from: 'wizardSkills' } },
        spellcasting: { ability: 'int', progression: 'full', prepared: 'book' },
        subclassLevel: 3,
        levels: [],
      },
    },
    actions: {
      fireball: {
        ...base,
        id: 'fireball',
        name: 'fireball',
        description: 'fireball',
        tags: ['spell', 'harmful'],
        economy: 'action',
        targeting: { type: 'area', origin: 'point', shape: 'sphere', size: { ft: 20 }, range: { ft: 150 } },
        resolution: { kind: 'auto' },
        outcomes: {},
        spell: { level: 3, school: 'evocation', components: ['V', 'S', 'M'], duration: 'instant' },
      },
      chainLightning: {
        ...base,
        id: 'chainLightning',
        name: 'chainLightning',
        description: 'chainLightning',
        tags: ['spell', 'harmful'],
        economy: 'action',
        targeting: { type: 'creature', range: { ft: 150 } },
        resolution: { kind: 'auto' },
        outcomes: {},
        spell: { level: 6, school: 'evocation', components: ['V', 'S', 'M'], duration: 'instant' },
      },
      wallOfIce: {
        ...base,
        id: 'wallOfIce',
        name: 'wallOfIce',
        description: 'wallOfIce',
        tags: ['spell', 'harmful'],
        economy: 'action',
        targeting: { type: 'point', range: { ft: 120 } },
        resolution: { kind: 'auto' },
        outcomes: {},
        spell: {
          level: 6,
          school: 'evocation',
          components: ['V', 'S', 'M'],
          duration: { minutes: 10 },
          concentration: true,
        },
      },
    },
    statuses: {
      restrained: { ...base, id: 'restrained', name: 'restrained', description: 'restrained', implies: ['restrained'] },
      prone: { ...base, id: 'prone', name: 'prone', description: 'prone', implies: ['prone'] },
      pillarPinned: {
        ...base,
        id: 'pillarPinned',
        name: 'pillarPinned',
        description: 'pillarPinned',
        implies: ['restrained'],
      },
    },
    hazards: {
      wallOfStone: {
        ...base,
        id: 'wallOfStone',
        name: 'wallOfStone',
        description: 'wallOfStone',
        layer: 'ground',
        blocksSight: true,
        blocksMovement: true,
        blocksProjectiles: true,
      },
      wallOfForce: {
        ...base,
        id: 'wallOfForce',
        name: 'wallOfForce',
        description: 'wallOfForce',
        layer: 'ground',
        blocksMovement: true,
        blocksProjectiles: true,
      },
      wallOfIce: {
        ...base,
        id: 'wallOfIce',
        name: 'wallOfIce',
        description: 'wallOfIce',
        layer: 'ground',
        blocksSight: true,
        blocksMovement: true,
        blocksProjectiles: true,
        oncePerTurn: true,
        onEnter: [
          {
            e: 'save',
            who: 'target',
            ability: 'dex',
            dc: { spellSave: 'self' },
            onFail: [{ e: 'damage', type: 'cold', amount: { dice: '10d6' } }],
            onSuccess: [{ e: 'damage', type: 'cold', amount: { half: { dice: '10d6' } } }],
          },
        ],
      },
      frigidAir: {
        ...base,
        id: 'frigidAir',
        name: 'frigidAir',
        description: 'frigidAir',
        layer: 'cloud',
        oncePerTurn: true,
        onEnter: [
          {
            e: 'save',
            who: 'target',
            ability: 'con',
            dc: { spellSave: 'self' },
            onFail: [{ e: 'damage', type: 'cold', amount: { dice: '5d6' } }],
            onSuccess: [{ e: 'damage', type: 'cold', amount: { half: { dice: '5d6' } } }],
          },
        ],
      },
      bladeBarrier: {
        ...base,
        id: 'bladeBarrier',
        name: 'bladeBarrier',
        description: 'bladeBarrier',
        layer: 'cloud',
        difficultTerrain: true,
        oncePerTurn: true,
      },
      globeOfInvulnerability: {
        ...base,
        id: 'globeOfInvulnerability',
        name: 'globeOfInvulnerability',
        description: 'globeOfInvulnerability',
        layer: 'cloud',
      },
      arcaneGate: {
        ...base,
        id: 'arcaneGate',
        name: 'arcaneGate',
        description: 'arcaneGate',
        layer: 'cloud',
        blocksSight: true,
      },
      bonesOfTheEarth: {
        ...base,
        id: 'bonesOfTheEarth',
        name: 'bonesOfTheEarth',
        description: 'bonesOfTheEarth',
        layer: 'ground',
        blocksSight: true,
        blocksMovement: true,
        blocksProjectiles: true,
      },
      earthRubble: {
        ...base,
        id: 'earthRubble',
        name: 'earthRubble',
        description: 'earthRubble',
        layer: 'ground',
        difficultTerrain: true,
      },
      cloudkill: {
        ...base,
        id: 'cloudkill',
        name: 'cloudkill',
        description: 'cloudkill',
        layer: 'cloud',
        blocksSight: true,
        oncePerTurn: true,
      },
      privateSanctum: {
        ...base,
        id: 'privateSanctum',
        name: 'privateSanctum',
        description: 'privateSanctum',
        layer: 'cloud',
      },
    },
    props: {
      stonePanel: {
        ...base,
        id: 'stonePanel',
        name: 'stonePanel',
        description: 'stonePanel',
        breakable: { ac: 15, hp: 180 },
      },
      icePanel: {
        ...base,
        id: 'icePanel',
        name: 'icePanel',
        description: 'icePanel',
        breakable: { ac: 12, hp: 30 },
      },
      earthPillar: {
        ...base,
        id: 'earthPillar',
        name: 'earthPillar',
        description: 'earthPillar',
        breakable: { ac: 5, hp: 30 },
      },
      forcePanel: { ...base, id: 'forcePanel', name: 'forcePanel', description: 'forcePanel' },
    },
  };
}

function makeState(entities: Creature[], hazards: HazardInstance[] = []): GameState {
  const firstId = entities[0]?.id ?? 'mage';
  return {
    version: 1,
    rng: createRng('walls-barriers-test'),
    seq: 0,
    mode: 'combat',
    houseRules: DEFAULT_HOUSE_RULES,
    mapId: 'test',
    props: {},
    hazards,
    entities: Object.fromEntries(entities.map((e) => [e.id, e])),
    party: {
      members: entities.filter((e) => e.faction === 'party').map((e) => e.id),
      leader: firstId,
      groups: [],
    },
    combat: {
      round: 1,
      order: entities.map((e, i) => ({ entityId: e.id, initiative: 20 - i, tiebreak: 0 })),
      index: 0,
      turn: {
        actorId: firstId,
        movementLeft: 9,
        actionUsed: 0,
        bonusUsed: false,
        reactionUsed: {},
        attacksLeft: 0,
        spellSlotSpentThisTurn: false,
      },
    },
    items: {},
    flags: {},
    xp: 0,
  };
}

describe('wallPanels & stonePanel', () => {
  it('splits 100 ft line walls into ten 10 ft panels and wallOfIce ring into six chord panels', () => {
    const line: HazardInstance = {
      id: 'hz1',
      hazard: 'wallOfIce',
      shape: 'line',
      center: v(-15.24, 0, 5),
      end: v(15.24, 0, 5),
      radius: 10 * WALL_PANEL_LENGTH,
      width: 0.3048,
      slotLevel: 6,
      spellLevel: 6,
    };
    const panels = wallPanels(line);
    expect(panels).toHaveLength(10);
    expect(panels[0]?.id).toBe('hz1:panel0');
    expect(panels[9]?.id).toBe('hz1:panel9');
    expect(panels[5]?.radius).toBeCloseTo(WALL_PANEL_LENGTH, 4);
    expect(wallPanels(panels[0] as HazardInstance)).toHaveLength(1);
    expect(stonePanel(panels[0] as HazardInstance)?.kind).toBe('icePanel');

    const ring: HazardInstance = {
      id: 'hz2',
      hazard: 'wallOfIce',
      shape: 'ring',
      center: v(6, 0, 6),
      radius: WALL_PANEL_LENGTH,
      width: 0.3048,
    };
    const chords = wallPanels(ring);
    expect(chords).toHaveLength(6);
    expect(chords.every((p) => p.shape === 'line' && p.end !== undefined)).toBe(true);
    expect(stonePanel(chords[0] as HazardInstance)?.kind).toBe('icePanel');
  });
});

describe('3D wallBlocks, bladeBarrierCover, hazardObscures (P1-3 / P1-4)', () => {
  it('checks 3D height (flight clears 10 ft wall) and footprint radius', () => {
    const content = makeContent();
    const wall: HazardInstance = {
      id: 'w1',
      hazard: 'wallOfStone',
      shape: 'line',
      center: v(0, 0, 5),
      end: v(10, 0, 5),
      radius: 10,
      width: 0.3048,
    };
    const state = makeState([makeCreature('a', 5, 0, 2)], [wall]);
    expect(wallBlocks(state, content, v(5, 0, 2), v(5, 0, 8), 'blocksMovement', undefined, 0.5)).toBe(true);
    expect(wallBlocks(state, content, v(5, 0, 2), v(5, 0, 8), 'blocksSight')).toBe(true);
    // Flying at y = 4 m clears a 10 ft (3.048 m) wall.
    expect(wallBlocks(state, content, v(5, 4, 2), v(5, 4, 8), 'blocksMovement', undefined, 0.5)).toBe(false);
    expect(wallBlocks(state, content, v(5, 4, 2), v(5, 4, 8), 'blocksSight')).toBe(false);
    // Large creature (r = 1.0) brushing past the end is blocked while a point ray misses.
    expect(wallBlocks(state, content, v(10.6, 0, 2), v(10.6, 0, 8), 'blocksMovement', undefined, 0)).toBe(false);
    expect(wallBlocks(state, content, v(10.6, 0, 2), v(10.6, 0, 8), 'blocksMovement', undefined, 1.0)).toBe(true);
  });

  it('does not obscure attacking a wall panel or pillar directly (P1-3)', () => {
    const content = makeContent();
    const wall: HazardInstance = {
      id: 'w1:panel0',
      hazard: 'wallOfStone',
      shape: 'line',
      center: v(0, 0, 2.5),
      end: v(3, 0, 2.5),
      radius: 3,
      width: 0.3048,
    };
    const state = makeState([makeCreature('a', 1.5, 0, 0)], [wall]);
    const panelMid = stonePanel(wall)?.pos as { x: number; y: number; z: number };
    expect(hazardObscures(state, content, wall, v(1.5, 0, 0), panelMid)).toBe(false);
    expect(hazardObscures(state, content, wall, v(1.5, 0, 0), v(1.5, 0, 5))).toBe(true);
  });

  it('grants three-quarters cover (+5) for both line and ring bladeBarrier', () => {
    const content = makeContent();
    const ring: HazardInstance = {
      id: 'bb',
      hazard: 'bladeBarrier',
      shape: 'ring',
      center: v(0, 0, 0),
      radius: 9.144,
      width: 1.524,
    };
    const insideA = makeCreature('a', 0, 0, 0);
    const insideB = makeCreature('b', 3, 0, 0);
    const outside = makeCreature('c', 14, 0, 0, 'hostile');
    const state = makeState([insideA, insideB, outside], [ring]);
    expect(bladeBarrierCover(state, insideA.pos, insideB.pos)).toBe(false);
    expect(bladeBarrierCover(state, insideA.pos, outside.pos)).toBe(true);
    expect(coverAgainst(state, undefined, insideA.pos, outside, ['a'])).toBe('threeQuarters');
    expect(isSpellBlockedByBarrier(state, content, insideA.pos, outside.pos, 6)).toBe(false);
  });
});

describe('mapView solid wall integration (P1-4)', () => {
  const verticalWall = (x: number): HazardInstance => ({
    id: 'wall',
    hazard: 'wallOfStone',
    shape: 'line',
    center: v(x, 0, 1),
    end: v(x, 0, 11),
    radius: 10,
    width: 0.3,
    spellLevel: 5,
  });
  it('keeps a projectile barrier in the gap between disjoint antimagic fields', () => {
    const mages = [5, 14].map((x) => {
      const mage = makeCreature(`mage${x}`, x, 0, 6);
      mage.statuses.push({
        id: `field${x}`,
        statusId: 'antimagicField',
        sourceId: mage.id,
        duration: 'permanent',
        appliedSeq: 1,
      });
      return mage;
    });
    const state = makeState(mages, [verticalWall(9.25)]);
    for (const [a, b] of [
      [5, 17],
      [5, 11],
      [8, 10],
    ] as const) {
      expect(wallBlocks(state, makeContent(), v(a, 0, 6), v(b, 0, 6), 'blocksProjectiles')).toBe(true);
    }
    state.hazards = [verticalWall(7)];
    expect(wallBlocks(state, makeContent(), v(5, 0, 6), v(8, 0, 6), 'blocksProjectiles')).toBe(false);
  });
  it('invalidates the wall raster across a sub-millimetre cell boundary', () => {
    const def = makeMapDef({
      brushes: [{ id: 'floor', kind: 'floor', min: v(0, -0.2, 0), max: v(12, 0, 12), material: 'stone' }],
    });
    const base = compileMap(def);
    const first = mapView(base, { props: {}, hazards: [verticalWall(9.6498)] });
    const moved = { props: {}, hazards: [verticalWall(9.6502)] };
    const second = mapView(base, moved);
    const cell = 12 * base.cols + 18;
    expect(first.walkable[cell]).toBe(0);
    expect(second.walkable[cell]).toBe(1);
    expect(second.walkable).toEqual(mapView(compileMap(def), moved).walkable);
  });
  it('clips wall cells and sight only inside a moving field or a directional globe', () => {
    const map = compileMap(
      makeMapDef({
        brushes: [{ id: 'floor', kind: 'floor', min: v(0, -0.2, 0), max: v(12, 0, 12), material: 'stone' }],
      }),
    );
    const mage = makeCreature('mage', 3, 0, 6);
    mage.statuses.push({
      id: 'field',
      statusId: 'antimagicField',
      sourceId: 'mage',
      duration: 'permanent',
      appliedSeq: 1,
    });
    const state = makeState(
      [mage],
      [
        {
          id: 'wall',
          hazard: 'wallOfStone',
          shape: 'line',
          center: v(1, 0, 6),
          end: v(11, 0, 6),
          radius: 10,
          width: 0.3,
          spellLevel: 5,
          castFrom: v(1, 0, 1),
        },
      ],
    );
    const open = (x: number) => {
      const view = mapView(map, state);
      return [canLand(view, v(x, 0, 6), 0.4), hasLineOfSight(view, v(x, 0, 4), v(x, 0, 8))];
    };
    expect(open(3)).toEqual([true, true]);
    expect(open(9)).toEqual([false, false]);
    mage.pos = v(9, 0, 6);
    expect(open(3)).toEqual([false, false]);
    expect(open(9)).toEqual([true, true]);
    state.hazards.push({ id: 'globe', hazard: 'globeOfInvulnerability', center: v(3, 0, 6), radius: 2, spellLevel: 5 });
    expect(open(3)).toEqual([true, true]);
  });
  it('routes findPath around opaque walls, rejects canLand inside walls, keeps wallOfForce transparent', () => {
    const flatMap = compileMap(
      makeMapDef({
        brushes: [{ id: 'f', kind: 'floor', min: v(0, -0.2, 0), max: v(12, 0, 12), material: 'stone' }],
      }),
    );
    const stoneWall: HazardInstance = {
      id: 'sw',
      hazard: 'wallOfStone',
      shape: 'line',
      center: v(2, 0, 6),
      end: v(10, 0, 6),
      radius: 8,
      width: 0.3048,
    };
    const forceWall: HazardInstance = {
      id: 'fw',
      hazard: 'wallOfForce',
      shape: 'line',
      center: v(2, 0, 6),
      end: v(10, 0, 6),
      radius: 8,
      width: 0.3048,
    };
    const stoneView = mapView(flatMap, { props: {}, hazards: [stoneWall] });
    expect(canLand(stoneView, v(6, 0, 6), 0.5)).toBe(false);
    expect(hasLineOfSight(stoneView, v(6, 0, 3), v(6, 0, 9))).toBe(false);
    expect(coverBetween(stoneView, v(6, 0, 3), v(6, 0, 9))).toBe('full');
    const path = findPath(stoneView, v(6, 0, 3), v(6, 0, 9), { radius: 0.5 });
    expect(path).not.toBeNull();
    expect(path?.points.every((p) => p.x < 2 || p.x > 10 || Math.abs(p.z - 6) > 0.6)).toBe(true);

    const forceView = mapView(flatMap, { props: {}, hazards: [forceWall] });
    expect(canLand(forceView, v(6, 0, 6), 0.5)).toBe(false);
    expect(hasLineOfSight(forceView, v(6, 0, 3), v(6, 0, 9))).toBe(true);
  });
});

describe('globeOfInvulnerability mechanics', () => {
  it('blocks directional outside→inside spells by base level, respects upcast, and suppresses outside hazard zones', () => {
    const content = makeContent();
    const globe: HazardInstance = {
      id: 'g6',
      hazard: 'globeOfInvulnerability',
      shape: 'circle',
      center: v(0, 0, 0),
      radius: 3.048,
      spellLevel: 5, // cast at slot 6
    };
    const cloud: HazardInstance = {
      id: 'ck',
      hazard: 'cloudkill',
      shape: 'circle',
      center: v(2, 0, 0),
      castFrom: v(10, 0, 0),
      radius: 6,
      spellLevel: 5,
    };
    const allyIn = makeCreature('in', 1, 0, 0);
    const enemyOut = makeCreature('out', 8, 0, 0, 'hostile');
    const state = makeState([allyIn, enemyOut], [globe, cloud]);

    // Base level 5 (or upcast lower-circle spell) blocked outside→inside, not inside→outside.
    expect(globeBlocksSpell(state, enemyOut.pos, allyIn.pos, 3)).toBe(true);
    expect(globeBlocksSpell(state, allyIn.pos, enemyOut.pos, 3)).toBe(false);
    expect(globeBlocksSpell(state, enemyOut.pos, allyIn.pos, 6)).toBe(false);

    // Upcast globe (slot 7 => blocks through circle 6).
    globe.spellLevel = 6;
    expect(globeBlocksSpell(state, enemyOut.pos, allyIn.pos, 6)).toBe(true);

    // Cloud cast from outside is suppressed inside globe and does not obscure two points inside the globe.
    expect(globeBlocksHazard(state, cloud, allyIn.pos)).toBe(true);
    expect(touchesHazard(allyIn, allyIn.pos, cloud, content, state)).toBe(false);
    expect(hazardObscures(state, content, cloud, v(0, 0, 0), allyIn.pos)).toBe(false);

    // filterGlobeTargets removes protected creature in place.
    const targets = { entities: ['in', 'out'], props: [] as string[] };
    filterGlobeTargets(state, enemyOut.pos, 3, targets);
    expect(targets.entities).toEqual(['out']);
  });
});

describe('validBarrierPlacement & suggestBarrierPlacement', () => {
  it('allows non-barrier actions and validates barrier ranges, bounds, and pillar limits', () => {
    const content = makeContent();
    const mage = makeCreature('mage', 1, 0, 1);
    const enemy = makeCreature('enemy', 10, 0, 1, 'hostile');
    const state = makeState([mage, enemy]);
    const map = compileMap(
      makeMapDef({
        size: { w: 40, d: 40 },
        brushes: [{ id: 'f', kind: 'floor', min: v(0, -0.2, 0), max: v(40, 0, 40), material: 'stone' }],
      }),
    );

    expect(validBarrierPlacement(state, content, map, mage, 'fireball', { point: v(10, 0, 1) }, 3)).toBe(true);
    expect(validBarrierPlacement(state, content, map, mage, 'bladeBarrier', { point: v(30, 0, 1) }, 6)).toBe(false);
    expect(validBarrierPlacement(state, content, map, mage, 'wallOfIce', { point: v(20, 0, 1) }, 6)).toBe(true);
    expect(
      validBarrierPlacement(state, content, map, mage, 'arcaneGate', { point: v(20, 0, 1), points: [v(3, 0, 1)] }, 6),
    ).toBe(true);
    expect(
      validBarrierPlacement(state, content, map, mage, 'arcaneGate', { point: v(20, 0, 1), points: [v(8, 0, 1)] }, 6),
    ).toBe(false);
    const sevenPts = Array.from({ length: 6 }, (_, i) => v(6 + i * 2, 0, 2));
    expect(
      validBarrierPlacement(state, content, map, mage, 'bonesOfTheEarth', { point: v(4, 0, 2), points: sevenPts }, 6),
    ).toBe(false);
    expect(
      validBarrierPlacement(state, content, map, mage, 'bonesOfTheEarth', { point: v(4, 0, 2), points: sevenPts }, 7),
    ).toBe(true);

    const suggestion = suggestBarrierPlacement(state, content, map, mage, 'bonesOfTheEarth', [enemy], [], 6);
    expect(suggestion?.point).toEqual(enemy.pos);
    expect(suggestion?.score).toBeGreaterThan(0);
  });
});

describe('wallOfIce, disintegrateWall, arcaneGate, bonesOfTheEarth', () => {
  it('breaks fire-vulnerable icePanel into frigidAir and removes both on endConcentration', () => {
    const content = makeContent();
    const mage = makeCreature('mage', 0, 0, 0);
    mage.concentration = { actionId: 'wallOfIce', statusIds: [] };
    const state = makeState([mage]);
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];

    hazardEffect(
      state,
      {
        e: 'hazard',
        op: 'create',
        hazard: 'wallOfIce',
        at: 'point',
        shape: 'line',
        radius: { ft: 100 },
        width: { ft: 1 },
        duration: { minutes: 10 },
      },
      {
        roles: { self: 'mage' },
        point: v(0, 0, 5),
        direction: v(1, 0, 0),
        slotLevel: 7,
        concentrationOf: 'mage',
        event: { action: 'wallOfIce' },
      },
      content,
      out,
    );
    expect(state.hazards).toHaveLength(10);
    const panel = state.hazards[5] as HazardInstance;
    expect(panel.spellLevel).toBe(6);
    expect(panel.slotLevel).toBe(7);

    // 15 fire damage deals 30 effective damage due to icePanel vulnerability => breaks immediately!
    const broke = damageProp(state, session, panel.id, 15, 'fire', 'mage', out);
    expect(broke).toBe(true);
    const frigid = state.hazards.find((h) => h.hazard === 'frigidAir');
    expect(frigid).toBeDefined();
    expect(frigid?.concentrationOf).toBe('mage');
    expect(frigid?.slotLevel).toBe(7);
    expect(frigid?.spellLevel).toBe(6);

    endConcentration(state, 'mage', content, out);
    expect(state.hazards).toHaveLength(0);
  });

  it('disintegrateWall destroys wallOfForce directly and returns false for normal damageProp', () => {
    const content = makeContent();
    const forceWall: HazardInstance = {
      id: 'fw:panel0',
      hazard: 'wallOfForce',
      shape: 'line',
      center: v(0, 0, 5),
      end: v(3, 0, 5),
      radius: 3,
      width: 0.3048,
    };
    const mage = makeCreature('mage', 0, 0, 0);
    const state = makeState([mage], [forceWall]);
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];

    expect(canDisintegrateWall(forceWall)).toBe(true);
    expect(damageProp(state, session, forceWall.id, 999, 'force', 'mage', out)).toBe(false);
    expect(disintegrateWall(state, session, forceWall.id, 'mage', out)).toBe(true);
    expect(state.hazards).toHaveLength(0);
  });

  it('arcaneGate links two portals and teleports without ping-pong', () => {
    const content = makeContent();
    const mage = makeCreature('mage', 0, 0, 0);
    const state = makeState([mage]);
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];

    hazardEffect(
      state,
      { e: 'hazard', op: 'create', hazard: 'arcaneGate', at: 'point', radius: { ft: 5 }, duration: { minutes: 10 } },
      { roles: { self: 'mage' }, point: v(20, 0, 0), points: [v(3, 0, 0)], slotLevel: 6 },
      content,
      out,
    );
    expect(state.hazards).toHaveLength(2);
    const portalA = state.hazards[0] as HazardInstance;
    const portalB = state.hazards[1] as HazardInstance;
    expect(portalA.end).toEqual(portalB.center);
    expect(portalB.end).toEqual(portalA.center);

    mage.pos = v(3, 0, 0);
    runHazard(state, session, portalA, 'mage', 'onEnter', out);
    expect(mage.pos).toEqual(v(20, 0, 0));
  });

  it('bonesOfTheEarth lifts without pinning under open sky, then collapses into earthRubble with fall', () => {
    const content = makeContent();
    const mage = makeCreature('mage', 0, 0, 0);
    const enemy = makeCreature('enemy', 6, 0, 0, 'hostile');
    const state = makeState([mage, enemy]);
    const session = makeSession(content, undefined, []);
    const out: GameEvent[] = [];

    hazardEffect(
      state,
      { e: 'hazard', op: 'create', hazard: 'bonesOfTheEarth', at: 'point', radius: { m: 0.75 } },
      { roles: { self: 'mage' }, point: v(6, 0, 0), slotLevel: 6, hooks: session.hooks() },
      content,
      out,
    );
    expect(state.hazards).toHaveLength(6);
    expect(enemy.pos.y).toBe(9);
    expect(out.some((e) => e.t === 'damage')).toBe(false);
    expect(enemy.statuses.some((s) => s.statusId === 'pillarPinned')).toBe(false);
    const pillar = state.hazards[0] as HazardInstance;
    expect(damageProp(state, session, pillar.id, 30, 'bludgeoning', 'mage', out)).toBe(true);
    expect(enemy.pos.y).toBe(0);
    expect(enemy.statuses.some((s) => s.statusId === 'pillarPinned')).toBe(false);
    expect(state.hazards.some((h) => h.hazard === 'earthRubble')).toBe(true);
  });
});
