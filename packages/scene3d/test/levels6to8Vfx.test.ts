import { createMockSession, createSession } from '@luprodo/game';
import type { Creature, GameEvent, GameState, HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterSet, wildShapeFormOf } from '../src/characters';
import {
  ANIM_STATES,
  Animator,
  PROCEDURAL_ANIM_STATES,
  type ProceduralAnimState,
  sampleProceduralOverlay,
} from '../src/characters/animator';
import {
  type CharacterView,
  clipMapFor,
  createCharacter,
  createWildShapeCharacter,
  PROCEDURAL_BEAST_DEFS,
  PROCEDURAL_SUMMON_DEFS,
  type ProceduralBeastForm,
  type ProceduralSummonId,
  proceduralSummonIdOf,
} from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { actionAnimation, createPresenter, type PresentApi } from '../src/present';
import { createSurfaces, DEFAULT_HAZARD_VISUAL, hazardVisual } from '../src/surfaces';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { spellSurfaces } from '../src/vfx/hazards';
import { createParticleSystem } from '../src/vfx/particles';

const camera = new THREE.PerspectiveCamera();

describe('Levels 6–8 Animator procedural states & fallbacks', () => {
  const newStates: readonly ProceduralAnimState[] = [
    'channel',
    'smite_cleave',
    'ward_guard',
    'phase_blink',
    'elemental_burst',
    'beast_roar',
  ];

  it('registers all 6 new AnimStates in ANIM_STATES and PROCEDURAL_ANIM_STATES with valid clip maps for every rig', () => {
    for (const s of newStates) {
      expect(ANIM_STATES).toContain(s);
      expect(PROCEDURAL_ANIM_STATES.has(s)).toBe(true);
      for (const rig of ['kaykit', 'skeleton', 'wolf'] as const) {
        expect(clipMapFor(rig)[s], `${rig}:${s}`).toBeDefined();
      }
    }
  });

  it.each(newStates)(
    'Animator plays %s with procedural overlay on full clips and cleanly restores root transform',
    async (state) => {
      const root = new THREE.Group();
      root.position.set(1, 0, 2);
      root.scale.set(0.85, 1.12, 0.85);
      const spec = clipMapFor('kaykit')[state];
      const clipName = Array.isArray(spec?.clip) ? (spec.clip[0] as string) : (spec?.clip as string);
      const clips = [new THREE.AnimationClip('Idle', 1, []), new THREE.AnimationClip(clipName, 0.8, [])];
      const anim = new Animator(root, clips, clipMapFor('kaykit'));
      anim.setBase('idle', { instant: true });
      expect(anim.has(state)).toBe(true);

      let impacted = false;
      let finished = false;
      const handle = anim.play(state);
      handle.impact.then(() => {
        impacted = true;
      });
      handle.done.then(() => {
        finished = true;
      });
      expect(anim.busy).toBe(true);
      expect(anim.state).toBe(state);

      let observedMotion = false;
      for (let i = 0; i < 60; i++) {
        anim.update(1 / 60);
        if (
          Math.abs(root.position.y) > 1e-3 ||
          Math.abs(root.rotation.x) > 1e-3 ||
          Math.abs(root.rotation.y) > 1e-3 ||
          Math.abs(root.scale.y - 1.12) > 1e-3
        ) {
          observedMotion = true;
        }
      }
      await handle.done;
      expect(impacted).toBe(true);
      expect(finished).toBe(true);
      expect(observedMotion).toBe(true);
      expect(anim.busy).toBe(false);
      expect(root.position.y).toBeCloseTo(0, 4);
      expect(root.rotation.x).toBeCloseTo(0, 4);
      expect(root.rotation.y).toBeCloseTo(0, 4);
      expect(root.scale.x).toBeCloseTo(0.85, 4);
      expect(root.scale.y).toBeCloseTo(1.12, 4);
      expect(root.scale.z).toBeCloseTo(0.85, 4);
      anim.dispose();
    },
  );

  it.each(newStates)(
    'Animator falls back cleanly for %s on a clip-less rig (pure procedural timer, no crash, restores transform)',
    async (state) => {
      const root = new THREE.Group();
      root.scale.set(1, 1, 1);
      const anim = new Animator(root, [], {});
      expect(anim.has(state)).toBe(true);
      const handle = anim.play(state, { timeScale: 2 });
      expect(anim.busy).toBe(true);
      let moved = false;
      for (let i = 0; i < 40; i++) {
        anim.update(1 / 60);
        if (Math.abs(root.position.y) > 1e-3 || Math.abs(root.rotation.y) > 1e-3 || Math.abs(root.scale.x - 1) > 1e-3) {
          moved = true;
        }
      }
      await handle.done;
      expect(moved).toBe(true);
      expect(anim.busy).toBe(false);
      expect(root.position.y).toBeCloseTo(0, 4);
      expect(root.rotation.x).toBeCloseTo(0, 4);
      expect(root.rotation.y).toBeCloseTo(0, 4);
      expect(root.scale.x).toBeCloseTo(1, 4);
      expect(root.scale.y).toBeCloseTo(1, 4);
      anim.dispose();
    },
  );

  it('sampleProceduralOverlay returns exact identity at boundaries t=0 and t=1', () => {
    const out = { dy: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 };
    for (const s of newStates) {
      for (const t of [0, 1]) {
        sampleProceduralOverlay(s, t, out);
        expect(out).toEqual({ dy: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 });
      }
    }
  });

  it('actionAnimation routes L4 spells and L6–8 abilities to the expressive new AnimStates', () => {
    expect(actionAnimation('banishment', 'spellTarget')).toBe('channel');
    expect(actionAnimation('psychicLance', 'spellTarget')).toBe('channel');
    expect(actionAnimation('polymorph', 'spellTarget')).toBe('channel');
    expect(actionAnimation('staggeringSmite', 'spellTarget')).toBe('smite_cleave');
    expect(actionAnimation('eldritchSmite', 'spellTarget')).toBe('smite_cleave');
    expect(actionAnimation('branchesOfTheTree', 'buff')).toBe('smite_cleave');
    expect(actionAnimation('deathWard', 'buff')).toBe('ward_guard');
    expect(actionAnimation('stoneskin', 'buff')).toBe('ward_guard');
    expect(actionAnimation('bastionOfLaw', 'buff')).toBe('ward_guard');
    expect(actionAnimation('wholenessOfBody', 'heal')).toBe('ward_guard');
    expect(actionAnimation('dimensionDoor', 'self')).toBe('phase_blink');
    expect(actionAnimation('shadowStep', 'self')).toBe('phase_blink');
    expect(actionAnimation('trickstersTransposition', 'self')).toBe('phase_blink');
    expect(actionAnimation('wallOfFire', 'area')).toBe('elemental_burst');
    expect(actionAnimation('iceStorm', 'area')).toBe('elemental_burst');
    expect(actionAnimation('vitriolicSphere', 'area')).toBe('elemental_burst');
    expect(actionAnimation('environmentalBurst', 'area')).toBe('elemental_burst');
    expect(actionAnimation('polarBearClaw', 'melee')).toBe('beast_roar');
    expect(actionAnimation('giantApeFist', 'melee')).toBe('beast_roar');
    expect(actionAnimation('trexBite', 'melee')).toBe('beast_roar');
  });
});

describe('Line & ring hazards and all new L4 persistent hazard visuals', () => {
  function makeSurfaces() {
    const parent = new THREE.Group();
    const ps = createParticleSystem();
    const mats = createMaterialFactory('toon');
    const base = createSurfaces({
      parent,
      particles: ps,
      lights: { acquire: () => null, release: () => {}, flash: () => {}, update: () => {} } as never,
      mats,
      onMesh: () => {},
    });
    const surf = spellSurfaces(parent, base);
    return { parent, ps, mats, surf };
  }

  it('creates, aligns, animates, switches shape (line -> ring), and disposes wallOfFire cleanly', async () => {
    const { parent, ps, mats, surf } = makeSurfaces();
    const lineHazard: HazardInstance = {
      id: 'wof1',
      hazard: 'wallOfFire',
      center: { x: 2, y: 0, z: 4 },
      end: { x: 14, y: 0, z: 4 },
      radius: 12,
      shape: 'line',
      width: 1.5,
    };
    surf.create(lineHazard);
    const lineObj = parent.getObjectByName('vfx:wallOfFire:line');
    expect(lineObj).toBeInstanceOf(THREE.Group);
    // Midpoint of (2,0,4) -> (14,0,4) is (8,0,4)
    expect(lineObj?.position.x).toBeCloseTo(8, 3);
    expect(lineObj?.position.z).toBeCloseTo(4, 3);
    expect(surf.center?.('wof1')?.x).toBeCloseTo(8, 3);
    surf.update(0.5, 0.016);

    // Switch same id to ring shape: old line mesh must be replaced & disposed
    const ringHazard: HazardInstance = {
      id: 'wof1',
      hazard: 'wallOfFire',
      center: { x: 6, y: 0, z: 6 },
      radius: 6,
      shape: 'ring',
      width: 2.0,
    };
    surf.change(ringHazard);
    expect(parent.getObjectByName('vfx:wallOfFire:line')).toBeUndefined();
    const ringObj = parent.getObjectByName('vfx:wallOfFire:ring');
    expect(ringObj).toBeInstanceOf(THREE.Group);
    expect(ringObj?.position.x).toBeCloseTo(6, 3);
    surf.update(1.0, 0.016);

    await surf.remove(ringHazard);
    expect(parent.children).toHaveLength(0);
    expect(surf.size).toBe(0);

    surf.dispose();
    mats.dispose();
    ps.dispose();
  });

  const allNewHazards: Array<{ hazard: string; shape?: HazardInstance['shape']; radius: number }> = [
    { hazard: 'icyGround', radius: 6 },
    { hazard: 'iceShards', radius: 1.5 },
    { hazard: 'arrowArc', radius: 2 },
    { hazard: 'moonbeam', radius: 1.5 },
    { hazard: 'darkness', radius: 4.5 },
    { hazard: 'flamingSphere', radius: 1.5 },
    { hazard: 'sleetStorm', radius: 9 },
    { hazard: 'stinkingCloud', radius: 6 },
    { hazard: 'spikeGrowth', radius: 6 },
    { hazard: 'blackTentacles', shape: 'cube', radius: 3 },
    { hazard: 'whirlpool', shape: 'cube', radius: 3 },
    { hazard: 'waterySphere', radius: 1.5 },
    { hazard: 'stormSphere', radius: 6 },
    { hazard: 'sickeningRadiance', radius: 9 },
    { hazard: 'hallucinatoryTerrain', shape: 'cube', radius: 4.5 },
    { hazard: 'privateSanctum', radius: 9 },
    { hazard: 'stoneBarrier', radius: 3 },
    { hazard: 'conjureAnimalsPack', radius: 3 },
  ];

  it.each(allNewHazards)('builds, updates, moves, and disposes $hazard with zero leaked meshes', async (spec) => {
    expect(hazardVisual(spec.hazard)).not.toBe(DEFAULT_HAZARD_VISUAL);
    const { parent, ps, mats, surf } = makeSurfaces();
    const h: HazardInstance = {
      id: `hz-${spec.hazard}`,
      hazard: spec.hazard,
      center: { x: 4, y: 0, z: 5 },
      radius: spec.radius,
      ...(spec.shape ? { shape: spec.shape } : {}),
    };
    surf.create(h);
    const obj = parent.getObjectByName(`vfx:${spec.hazard}`);
    expect(obj).toBeInstanceOf(THREE.Group);
    expect(obj?.children.length).toBeGreaterThanOrEqual(1);

    // Track geometry & material disposals inside the hazard group
    const disposals: ReturnType<typeof vi.spyOn>[] = [];
    const seen = new Set<object>();
    obj?.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !seen.has(m.geometry)) {
        seen.add(m.geometry);
        disposals.push(vi.spyOn(m.geometry, 'dispose'));
      }
      const mat = m.material as THREE.Material | undefined;
      if (mat && !seen.has(mat)) {
        seen.add(mat);
        disposals.push(vi.spyOn(mat, 'dispose'));
      }
    });
    expect(disposals.length).toBeGreaterThan(0);

    // Animate & reposition
    surf.update(0.25, 0.016);
    surf.update(1.1, 0.016);
    surf.change({ ...h, center: { x: 10, y: 0, z: 12 } });
    expect(surf.center?.(h.id)?.x).toBeCloseTo(10, 3);
    expect(surf.center?.(h.id)?.z).toBeCloseTo(12, 3);

    await surf.remove(h);
    expect(parent.children).toHaveLength(0);
    for (const spy of disposals) expect(spy).toHaveBeenCalledTimes(1);

    surf.dispose();
    mats.dispose();
    ps.dispose();
  });
});

describe('Polymorph beasts, 9 new summons, banished, greaterInvisibility, shadowOfMoil & persistent auras', () => {
  it('resolves Polymorph and Moon Druid L6 beast forms via wildShapeFormOf', () => {
    const base = { life: { state: 'alive' }, statuses: [] } as unknown as Creature;
    for (const form of [
      'giantApe',
      'giantCrocodile',
      'polarBear',
      'direWolf',
      'giantEagle',
      'sheep',
      'trex',
      'giantConstrictor',
    ] as const) {
      base.statuses = [{ id: 'p1', statusId: 'polymorph', params: { form } }] as never;
      expect(wildShapeFormOf(base)).toBe(form);
    }
    base.statuses = [{ id: 'w1', statusId: 'wildShape', params: { form: 'polarBear' } }] as never;
    expect(wildShapeFormOf(base)).toBe('polarBear');
    // Dead reverts form
    base.life.state = 'dead';
    expect(wildShapeFormOf(base)).toBeNull();
  });

  it('builds, animates, and cleanly disposes every procedural Polymorph/WildShape beast form', () => {
    const mats = createMaterialFactory('toon');
    const forms = Object.keys(PROCEDURAL_BEAST_DEFS) as ProceduralBeastForm[];
    expect(forms.length).toBeGreaterThanOrEqual(9);
    for (const form of forms) {
      const view = createWildShapeCharacter(null, mats, { id: `e-${form}` }, form);
      expect(view.key).toBe(`beast:${form}`);
      expect(view.meshes.length).toBeGreaterThan(0);
      expect(view.height).toBeGreaterThan(0.3);
      for (const s of ['walk', 'run', 'attack_melee', 'beast_roar', 'channel', 'death', 'spawn'] as const) {
        view.animator.play(s);
        view.animator.update(0.2);
      }
      const geos = new Set<THREE.BufferGeometry>();
      view.root.traverse((o) => {
        if ((o as THREE.Mesh).geometry) geos.add((o as THREE.Mesh).geometry);
      });
      const spies = [...geos].map((g) => vi.spyOn(g, 'dispose'));
      view.dispose();
      for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    }
    mats.dispose();
  });

  it('builds, animates, and cleanly disposes procedural summons via templateId', () => {
    const session = createSession({ autoAi: false });
    const state = session.getState();
    const mats = createMaterialFactory('toon');
    const summonIds = Object.keys(PROCEDURAL_SUMMON_DEFS) as ProceduralSummonId[];
    expect(summonIds).toEqual(
      expect.arrayContaining([
        'draconicSpirit',
        'youngObsidianDragon',
        'arcaneHand',
        'animatedObjectSwarm',
        'celestialSpirit',
        'illusoryDouble',
        'zombie',
      ]),
    );

    for (const templateId of summonIds) {
      const tpl = session.content.creatures[templateId];
      expect(tpl, templateId).toBeDefined();
      const fakeCreature = {
        id: `sum-${templateId}`,
        templateId,
        modelKey: tpl?.modelKey ?? 'wolf',
        equipment: {},
        statuses: [],
        features: [],
        life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
        pos: { x: 0, y: 0, z: 0 },
        facing: 0,
      } as unknown as Creature;
      expect(proceduralSummonIdOf(fakeCreature)).toBe(templateId);

      const view = createCharacter(null, mats, fakeCreature, state);
      expect(view.key).toBe(`summon:${templateId}`);
      expect(view.meshes.length).toBeGreaterThan(0);
      expect(view.height).toBeGreaterThan(0.8);
      for (const s of ['spawn', 'walk', 'run', 'attack_melee', 'smite_cleave', 'phase_blink', 'death'] as const) {
        view.animator.play(s);
        view.animator.update(0.2);
      }
      const geos = new Set<THREE.BufferGeometry>();
      view.root.traverse((o) => {
        if ((o as THREE.Mesh).geometry) geos.add((o as THREE.Mesh).geometry);
      });
      const spies = [...geos].map((g) => vi.spyOn(g, 'dispose'));
      view.dispose();
      for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    }
    mats.dispose();
    session.dispose();
  });

  it('handles banished vanish/restore, greaterInvisibility shimmer, shadowOfMoil tint & Paladin feature aura rings', () => {
    const session = createMockSession('combat');
    const state = structuredClone(session.getState()) as GameState;
    const ids = Object.keys(state.entities).slice(0, 2);
    const [aId, bId] = ids as [string, string];
    const sharedMat = new THREE.MeshToonMaterial({ color: '#cccccc' });

    const makeView = (id: string): CharacterView => {
      const root = new THREE.Group();
      const model = new THREE.Group();
      model.scale.set(1, 1, 1);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.5), sharedMat);
      mesh.castShadow = true;
      model.add(mesh);
      root.add(model);
      return {
        id,
        key: id,
        def: { radius: 0.4 } as never,
        root,
        model,
        animator: {
          setBase: vi.fn(),
          update: vi.fn(),
          setLocomotionScale: vi.fn(),
          busy: false,
          baseState: 'idle',
        } as never,
        equipment: null,
        collider: root,
        meshes: [mesh],
        height: 1.7,
        dispose: () => mesh.geometry.dispose(),
      };
    };

    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const parent = new THREE.Group();
    const chars = createCharacterSet({
      session,
      parent,
      auras,
      create: (c) => (c.id === aId || c.id === bId ? makeView(c.id) : undefined),
      presenting: () => false,
    });
    chars.reconcile(state, true);

    const viewA = chars.get(aId) as CharacterView;
    const viewB = chars.get(bId) as CharacterView;
    const meshA = viewA.meshes[0] as THREE.Mesh;
    const meshB = viewB.meshes[0] as THREE.Mesh;
    const actorA = state.entities[aId] as Creature;

    // 1. greaterInvisibility: translucent ghosted material with shadows off, sharedMat untouched
    actorA.statuses = [{ id: 'gi', statusId: 'greaterInvisibility' }] as never;
    chars.update(0.1, state);
    expect(meshA.material).not.toBe(sharedMat);
    expect((meshA.material as THREE.MeshToonMaterial).transparent).toBe(true);
    expect((meshA.material as THREE.MeshToonMaterial).opacity).toBeLessThan(0.4);
    expect(meshA.castShadow).toBe(false);
    expect(meshB.material).toBe(sharedMat);

    // 2. shadowOfMoil: dark eclipse tint, shadows remain on
    actorA.statuses = [{ id: 'sm', statusId: 'shadowOfMoil' }] as never;
    chars.update(0.1, state);
    expect(meshA.material).not.toBe(sharedMat);
    expect(meshA.castShadow).toBe(true);
    expect(sharedMat.color.getHexString()).toBe('cccccc');

    // 3. banished: smoothly shrinks & hides entity + hides from colliders(), then restores when removed!
    actorA.statuses = [{ id: 'ban', statusId: 'banished' }] as never;
    for (let i = 0; i < 30; i++) chars.update(0.03, state);
    expect(viewA.root.visible).toBe(false);
    expect(chars.hidden(aId)).toBe(true);
    expect(chars.colliders().has(aId)).toBe(false);

    actorA.statuses = [];
    for (let i = 0; i < 30; i++) chars.update(0.03, state);
    expect(viewA.root.visible).toBe(true);
    expect(chars.hidden(aId)).toBe(false);
    expect(chars.colliders().has(aId)).toBe(true);
    expect(viewA.model.scale.y).toBeCloseTo(1, 3);
    expect(meshA.material).toBe(sharedMat);

    // 4. Passive Paladin feature auras automatically attach and detach
    actorA.features = ['auraOfProtection', 'auraOfWarding'];
    chars.update(0.016, state);
    expect(viewA.root.getObjectByName('vfx:auraOfProtection')).toBeInstanceOf(THREE.Mesh);
    expect(viewA.root.getObjectByName('vfx:auraOfWarding')).toBeInstanceOf(THREE.Mesh);
    actorA.features = [];
    chars.update(0.016, state);
    expect(viewA.root.getObjectByName('vfx:auraOfProtection')).toBeUndefined();
    expect(viewA.root.getObjectByName('vfx:auraOfWarding')).toBeUndefined();

    chars.dispose();
    auras.clear();
    ps.dispose();
    sharedMat.dispose();
  });

  it('creates, updates, and cleanly disposes all new persistent status & ground aura meshes', () => {
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const root = new THREE.Group();
    const meshAuras = [
      'resilientSphere',
      'fireShieldWarm',
      'fireShieldChill',
      'deathWard',
      'freedomOfMovement',
      'stoneskin',
      'shadowOfMoil',
      'waterySphereEngulfed',
      'confused',
      'compelled',
      'dominated',
      'auraOfProtection',
      'auraOfDevotion',
      'auraOfWarding',
      'auraOfAlacrity',
      'auraOfLife',
      'auraOfPurity',
      'auraOfVitality',
      'fountOfMoonlight',
      'conjureWoodlandBeings',
      'conjureMinorElementals',
    ];
    for (const statusId of meshAuras) {
      auras.add(`e:${statusId}`, statusId, root, 1.8);
      expect(root.getObjectByName(`vfx:${statusId}`), statusId).toBeDefined();
    }
    // Banished produces no stray aura
    auras.add('e:banished', 'banished', root, 1.8);
    expect(root.getObjectByName('vfx:banished')).toBeUndefined();

    auras.update(0.5);
    auras.update(1.2);
    auras.clear();
    expect(root.children).toHaveLength(0);
    ps.dispose();
  });
});

describe('All new AnimeCombat one-shot VFX & full L4 + L6–8 Presenter coverage', () => {
  const from = new THREE.Vector3(0, 1, 0);
  const to = new THREE.Vector3(8, 1, 2);
  const feet = new THREE.Vector3(4, 0, 2);

  it('expires and disposes every new AnimeCombat one-shot VFX cleanly', () => {
    const spawns: Array<[string, (fx: AnimeCombat) => void]> = [
      ['wallOfFireBurst:line', (fx) => fx.wallOfFireBurst(from, to, 'line', 1.5)],
      ['wallOfFireBurst:ring', (fx) => fx.wallOfFireBurst(feet, 5, 'ring', 1.5)],
      ['iceStorm', (fx) => fx.iceStorm(feet, 6)],
      ['vitriolicSplash', (fx) => fx.vitriolicSplash(feet, 6)],
      ['blightWither', (fx) => fx.blightWither(feet)],
      ['psychicLance', (fx) => fx.psychicLance(from, to)],
      ['banishmentRift:out', (fx) => fx.banishmentRift(to, false)],
      ['banishmentRift:in', (fx) => fx.banishmentRift(to, true)],
      ['portalBlink:arcane', (fx) => fx.portalBlink(feet, 'arcane', false)],
      ['portalBlink:shadow', (fx) => fx.portalBlink(feet, 'shadow', true)],
      ['portalBlink:fey', (fx) => fx.portalBlink(feet, 'fey', false)],
      ['portalBlink:trickster', (fx) => fx.portalBlink(feet, 'trickster', true)],
      ['polymorphSpiral', (fx) => fx.polymorphSpiral(feet)],
      ['mindEffect:confusion', (fx) => fx.mindEffect('confusion', feet, 3)],
      ['mindEffect:compulsion', (fx) => fx.mindEffect('compulsion', feet, 3)],
      ['mindEffect:charm', (fx) => fx.mindEffect('charm', to, 2)],
      ['mindEffect:dominate', (fx) => fx.mindEffect('dominate', to, 2)],
      ['mindEffect:nightmare', (fx) => fx.mindEffect('nightmare', to, 2)],
      ['vineLash:vine', (fx) => fx.vineLash(from, to, 'vine')],
      ['vineLash:roots', (fx) => fx.vineLash(from, to, 'roots')],
      ['stormBolt', (fx) => fx.stormBolt(from, to)],
      ['heavySmite:staggering', (fx) => fx.heavySmite(feet, 'staggering')],
      ['heavySmite:eldritch', (fx) => fx.heavySmite(feet, 'eldritch')],
      ['environmentalBurst', (fx) => fx.environmentalBurst(feet, 5, 'lightning')],
      ['wardDeflect:projected', (fx) => fx.wardDeflect(to, from, 'projected')],
      ['wardDeflect:bastion', (fx) => fx.wardDeflect(to, from, 'bastion')],
      ['sonicChime', (fx) => fx.sonicChime(feet, 2.8)],
      ['lotusHeal', (fx) => fx.lotusHeal(feet, 1.7)],
      ['omenHalo:sorcery', (fx) => fx.omenHalo(feet, 'sorcery')],
      ['omenHalo:fiend', (fx) => fx.omenHalo(feet, 'fiend')],
      ['omenHalo:cosmic', (fx) => fx.omenHalo(feet, 'cosmic')],
      ['omenHalo:luck', (fx) => fx.omenHalo(feet, 'luck')],
      ['omenHalo:divination', (fx) => fx.omenHalo(feet, 'divination')],
      ['omenHalo:eye', (fx) => fx.omenHalo(feet, 'eye')],
    ];

    const fx = new AnimeCombat();
    for (const [label, spawn] of spawns) {
      spawn(fx);
      expect(fx.vfxGroup.children.length, `${label} spawned`).toBeGreaterThan(0);
      fx.tick(0.15, camera);
      fx.tick(1.5, camera);
      expect(fx.vfxGroup.children.length, `${label} expired`).toBe(0);
    }
    // Early teardown also leaves 0 children
    for (const [, spawn] of spawns.slice(0, 6)) spawn(fx);
    fx.dispose();
    expect(fx.vfxGroup.children).toHaveLength(0);
  });

  it('presents all 44 Level 4 spells, L6–8 actions, and L6–8 reactions in present.ts with zero errors', async () => {
    const session = createSession({ autoAi: false });
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const fired: string[] = [];
    const animsPlayed: string[] = [];

    const makeChar = (id: string, key = id) =>
      ({
        id,
        key,
        root: new THREE.Group(),
        height: 1.7,
        equipment: { hasRanged: true, rangedKind: 'shortbow', wield: vi.fn() },
        animator: {
          baseState: 'idle',
          has: () => true,
          setBase: vi.fn(),
          play: (s: string) => {
            animsPlayed.push(`${id}:${s}`);
            return { impact: Promise.resolve(), done: Promise.resolve() };
          },
        },
      }) as unknown as CharacterView;

    const chars = new Map([
      ['caster', makeChar('caster')],
      ['target', makeChar('target')],
      ['ally', makeChar('ally')],
    ]);

    const fakeState = {
      ...session.getState(),
      hazards: [
        {
          id: 'hz-storm',
          hazard: 'stormSphere',
          ownerId: 'caster',
          center: { x: 6, y: 0, z: 3 },
          radius: 6,
        },
      ],
    };

    const api: PresentApi = {
      session: { ...session, getState: () => fakeState } as typeof session,
      character: (id) => chars.get(id),
      prop: () => undefined,
      particles: ps,
      projectiles: {
        group: new THREE.Group(),
        fire: vi.fn((kind: string) => {
          fired.push(kind);
          return Promise.resolve();
        }),
        update: vi.fn(),
        dispose: vi.fn(),
      } as never,
      auras,
      surfaces: {
        create: vi.fn(),
        change: vi.fn(),
        remove: vi.fn(async () => {}),
        center: (id) => (id === 'hz-storm' ? new THREE.Vector3(6, 0, 3) : undefined),
      },
      faceToward: vi.fn(),
      point: (id, where) => {
        const x = id === 'caster' ? 0 : id === 'ally' ? 3 : 9;
        return new THREE.Vector3(x, where === 'feet' ? 0 : 1, 0);
      },
      setVisible: vi.fn(),
      syncEntities: vi.fn(),
      refreshEquipment: vi.fn(),
      shake: vi.fn(),
      flash: vi.fn(),
      wait: () => Promise.resolve(),
      focus: vi.fn(),
    };

    const presenter = createPresenter(api, {}, { followTurns: false, speed: 10, getNpcSpeed: () => 2 });
    const combat = ps.combat as AnimeCombat;

    const all44L4Spells = [
      'arcaneEye',
      'banishment',
      'blackTentacles',
      'blight',
      'compulsion',
      'confusion',
      'conjureMinorElementals',
      'conjureWoodlandBeings',
      'controlWater',
      'deathWard',
      'dimensionDoor',
      'divination',
      'dominateBeast',
      'faithfulHound',
      'fireShield',
      'freedomOfMovement',
      'giantInsect',
      'greaterInvisibility',
      'guardianOfFaith',
      'hallucinatoryTerrain',
      'iceStorm',
      'locateCreature',
      'phantasmalKiller',
      'polymorph',
      'resilientSphere',
      'stoneskin',
      'wallOfFire',
      'auraOfLife',
      'auraOfPurity',
      'charmMonster',
      'fountOfMoonlight',
      'graspingVine',
      'privateSanctum',
      'psychicLance',
      'shadowOfMoil',
      'sickeningRadiance',
      'staggeringSmite',
      'stoneShape',
      'stormSphere',
      'summonAberration',
      'summonConstruct',
      'summonElemental',
      'vitriolicSphere',
      'waterySphere',
    ];

    const vitriolicSpy = vi.spyOn(combat, 'vitriolicSplash');
    const iceSpy = vi.spyOn(combat, 'iceStorm');
    const lanceSpy = vi.spyOn(combat, 'psychicLance');
    const wallSpy = vi.spyOn(combat, 'wallOfFireBurst');
    const stormSpy = vi.spyOn(combat, 'stormBolt');
    const vineSpy = vi.spyOn(combat, 'vineLash');
    const portalSpy = vi.spyOn(combat, 'portalBlink');
    const wardSpy = vi.spyOn(combat, 'wardDeflect');
    const chimeSpy = vi.spyOn(combat, 'sonicChime');

    let seq = 1;
    for (const spellId of all44L4Spells) {
      const def = session.content.actions[spellId];
      expect(def, spellId).toBeDefined();
      const targets =
        def?.targeting.type === 'point' || def?.targeting.type === 'area'
          ? { point: { x: 8, y: 0, z: 2 } }
          : def?.targeting.type === 'self'
            ? {}
            : { entities: ['target'] };
      const events: GameEvent[] = [
        { seq: seq++, t: 'actionDeclared', actor: 'caster', action: spellId, targets, slotLevel: 4 } as GameEvent,
      ];
      if (def?.resolution.kind === 'attack') {
        events.push({
          seq: seq++,
          t: 'roll',
          roll: { id: `r${seq}`, kind: 'attack', who: 'caster', against: 'target', outcome: 'success' },
        } as unknown as GameEvent);
      }
      await presenter.present(events);
    }

    expect(vitriolicSpy).toHaveBeenCalledOnce();
    expect(fired).toContain('acid');
    expect(iceSpy).toHaveBeenCalledOnce();
    expect(lanceSpy).toHaveBeenCalledOnce();
    expect(wallSpy).toHaveBeenCalledOnce();
    expect(vineSpy).toHaveBeenCalledOnce();

    // Storm Sphere Bolt originates from the Storm Sphere's center!
    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'stormSphereBolt',
        targets: { entities: ['target'] },
      },
      {
        seq: seq++,
        t: 'roll',
        roll: { id: 'sb1', kind: 'attack', who: 'caster', against: 'target', outcome: 'success' },
      },
      {
        seq: seq++,
        t: 'damage',
        target: 'target',
        source: 'caster',
        amount: 18,
        type: 'lightning',
        crit: false,
        parts: [],
      },
    ] as unknown as GameEvent[]);
    expect(stormSpy).toHaveBeenCalledOnce();
    expect(stormSpy.mock.calls[0]?.[0].x).toBeCloseTo(6, 2);

    // Dimension Door followed by teleport move triggers twin portalBlink at departure + arrival
    portalSpy.mockClear();
    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'dimensionDoor',
        targets: { point: { x: 12, y: 0, z: 4 } },
        slotLevel: 4,
      },
      {
        seq: seq++,
        t: 'moved',
        actor: 'caster',
        kind: 'teleport',
        path: [
          { x: 0, y: 0, z: 0 },
          { x: 12, y: 0, z: 4 },
        ],
        cost: 0,
      },
    ] as unknown as GameEvent[]);
    expect(portalSpy).toHaveBeenCalledTimes(2);

    // Extra L6–8 class actions
    for (const action of [
      'lashGraspingVine',
      'vitalityPulse',
      'eldritchSmite',
      'branchesOfTheTree',
      'environmentalBurst',
      'bastionOfLaw',
      'wholenessOfBody',
      'sorceryIncarnate',
      'shadowStep',
      'trickstersTransposition',
      'resonantToll',
      'polarBearClaw',
      'giantApeFist',
      'giantApeRock',
      'trexBite',
    ]) {
      await presenter.present([
        {
          seq: seq++,
          t: 'actionDeclared',
          actor: 'caster',
          action,
          targets: { entities: ['target'], point: { x: 8, y: 0, z: 0 } },
        },
      ] as unknown as GameEvent[]);
    }

    // L6–8 reactions
    for (const reaction of [
      'projectedWard',
      'bastionShield1',
      'countercharm',
      'mistyEscape',
      'branchesOfTheTree',
      'darkOnesOwnLuck',
      'cosmicWeal',
      'bendLuckBoon',
      'moonlightBlaze',
    ]) {
      await presenter.present([{ seq: seq++, t: 'reactionUsed', who: 'ally', reaction } as GameEvent]);
    }
    expect(wardSpy).toHaveBeenCalled();
    expect(chimeSpy).toHaveBeenCalled();
    expect(animsPlayed.some((a) => a.endsWith(':channel'))).toBe(true);
    expect(animsPlayed.some((a) => a.endsWith(':smite_cleave'))).toBe(true);
    expect(animsPlayed.some((a) => a.endsWith(':ward_guard'))).toBe(true);
    expect(animsPlayed.some((a) => a.endsWith(':phase_blink'))).toBe(true);
    expect(animsPlayed.some((a) => a.endsWith(':elemental_burst'))).toBe(true);
    expect(animsPlayed.some((a) => a.endsWith(':beast_roar'))).toBe(true);

    // Polymorph & Banished status lifecycle events
    await presenter.present([
      { seq: seq++, t: 'statusApplied', target: 'target', statusId: 'polymorph', instanceId: 'p1' },
      { seq: seq++, t: 'statusRemoved', target: 'target', statusId: 'polymorph', instanceId: 'p1' },
      { seq: seq++, t: 'statusApplied', target: 'target', statusId: 'banished', instanceId: 'b1' },
      { seq: seq++, t: 'statusRemoved', target: 'target', statusId: 'banished', instanceId: 'b1' },
    ] as unknown as GameEvent[]);
    expect(api.syncEntities).toHaveBeenCalled();

    auras.clear();
    ps.dispose();
    session.dispose();
  });
});

describe('Audit L6–8 regression guards (NaN normals, summon aliases, hazard orientation & scaling, speed)', () => {
  it('guarantees finite unit normals and transparent depthWrite: false on elementalSpirit and all 15 summons', () => {
    const mats = createMaterialFactory('toon');
    const summonIds = Object.keys(PROCEDURAL_SUMMON_DEFS) as ProceduralSummonId[];
    for (const id of summonIds) {
      const view = createCharacter(
        null,
        mats,
        { id: `rg-${id}`, modelKey: 'wolf', templateId: id } as never,
        {} as never,
      );
      expect(view.key).toBe(`summon:${id}`);
      view.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const n = mesh.geometry.getAttribute('normal');
        if (n) {
          for (let i = 0; i < n.count; i++) {
            const lenSq = n.getX(i) ** 2 + n.getY(i) ** 2 + n.getZ(i) ** 2;
            expect(Number.isFinite(lenSq)).toBe(true);
            expect(lenSq).toBeGreaterThan(1e-6);
          }
        }
        const m = mesh.material as THREE.Material;
        if (m.transparent) expect(m.depthWrite).toBe(false);
        if (mesh.name === 'summon:halo') {
          expect(m).toBeInstanceOf(THREE.MeshBasicMaterial);
          expect((m as THREE.MeshBasicMaterial).vertexColors).toBe(true);
        }
      });
      view.dispose();
    }
    mats.dispose();
  });

  it('fixes procedural creature geometry: giantInsect ground contact, aberrantSpirit clearance, croc teeth, construct gears, fey crown', () => {
    const mats = createMaterialFactory('toon');
    const insect = createCharacter(null, mats, { id: 'ins', modelKey: 'giantInsect' } as never, {} as never);
    const leg = insect.root.getObjectByName('summon:giantInsect:leg-1-0') as THREE.Mesh;
    expect(leg.position.y).toBeCloseTo(0.155, 3);
    insect.dispose();

    const aberrant = createCharacter(null, mats, { id: 'ab', modelKey: 'aberrantSpirit' } as never, {} as never);
    const body = aberrant.root.getObjectByName('summon:aberrantSpirit:body') as THREE.Group;
    expect(body.position.y).toBeGreaterThanOrEqual(1.22);
    aberrant.dispose();

    const construct = createCharacter(null, mats, { id: 'cs', modelKey: 'constructSpirit' } as never, {} as never);
    const gear = construct.root.getObjectByName('summon:constructSpirit:gear-1') as THREE.Mesh;
    expect(gear.position.z).toBeCloseTo(-0.34, 3);
    construct.dispose();

    const fey = createCharacter(null, mats, { id: 'fy', modelKey: 'feySpirit' } as never, {} as never);
    const crescent = fey.root.getObjectByName('summon:feySpirit:crescent') as THREE.Mesh;
    crescent.geometry.computeBoundingBox();
    const bb = crescent.geometry.boundingBox as THREE.Box3;
    expect(bb.max.y - bb.min.y).toBeLessThan(0.1);
    fey.dispose();

    const croc = createWildShapeCharacter(null, mats, { id: 'cr' }, 'giantCrocodile');
    const tooth = croc.root.getObjectByName('beast:giantCrocodile:tooth-1-0') as THREE.Mesh;
    tooth.geometry.computeBoundingBox();
    // Flipped cone points downward (more vertices near top base, tip at min.y)
    const pos = tooth.geometry.getAttribute('position');
    let topCount = 0;
    let botCount = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > 0) topCount++;
      else if (pos.getY(i) < 0) botCount++;
    }
    expect(topCount).toBeGreaterThan(botCount);
    croc.dispose();
    mats.dispose();
  });

  it('rotates stormSphere & conjureAnimalsPack rings around Y, scales waterySphere by radius*1.2, and avoids uniform distortion', () => {
    const parent = new THREE.Group();
    const ps = createParticleSystem();
    const mats = createMaterialFactory('toon');
    const base = createSurfaces({
      parent,
      particles: ps,
      lights: { acquire: () => null, release: () => {}, flash: () => {}, update: () => {} } as never,
      mats,
      onMesh: () => {},
    });
    const surf = spellSurfaces(parent, base);

    surf.create({ id: 'ss1', hazard: 'stormSphere', center: { x: 0, y: 0, z: 0 }, radius: 6 });
    surf.create({ id: 'ca1', hazard: 'conjureAnimalsPack', center: { x: 0, y: 0, z: 0 }, radius: 3 });
    surf.create({ id: 'ws1', hazard: 'waterySphere', center: { x: 0, y: 0, z: 0 }, radius: 1.5 });
    surf.create({ id: 'ps1', hazard: 'privateSanctum', center: { x: 0, y: 0, z: 0 }, radius: 9 });
    surf.create({ id: 'ig1', hazard: 'icyGround', center: { x: 0, y: 0, z: 0 }, radius: 6 });
    surf.create({ id: 'sb1', hazard: 'stoneBarrier', center: { x: 0, y: 0, z: 0 }, radius: 3 });

    surf.update(1.0, 0.016);

    const storm = parent.getObjectByName('vfx:stormSphere') as THREE.Group;
    const windRing = storm.children[0] as THREE.Mesh;
    expect(windRing.rotation.z).toBe(0);
    expect(windRing.rotation.y).toBeCloseTo(1.5, 4);

    const pack = parent.getObjectByName('vfx:conjureAnimalsPack') as THREE.Group;
    const packRing = pack.children[0] as THREE.Mesh;
    expect(packRing.rotation.z).toBe(0);
    expect(packRing.rotation.y).toBeCloseTo(-0.85, 4);

    const ws = parent.getObjectByName('vfx:waterySphere') as THREE.Group;
    const globe = ws.children[2] as THREE.Mesh;
    expect(globe.scale.x).toBeCloseTo(1.5 * 1.2, 4);

    for (const name of ['vfx:privateSanctum', 'vfx:icyGround', 'vfx:stoneBarrier']) {
      const grp = parent.getObjectByName(name) as THREE.Group;
      expect(grp.scale.x).toBe(1);
      expect(grp.scale.z).toBe(1);
    }

    surf.dispose();
    mats.dispose();
    ps.dispose();
  });

  it('falls back to sheep for unknown polymorph form and propagates speed in AnimeCombat', () => {
    const c = {
      life: { state: 'alive' },
      statuses: [{ id: 'p1', statusId: 'polymorph', params: { form: 'unknownBeast' } }],
    } as unknown as Creature;
    expect(wildShapeFormOf(c)).toBe('sheep');

    const combat = new AnimeCombat();
    const shieldSpy = vi.spyOn(combat, 'shield');
    const lightningSpy = vi.spyOn(combat, 'lightning');
    const haloSpy = vi.spyOn(combat, 'halo');
    const p = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Vector3(4, 1, 0);
    combat.stormBolt(p, q, 2);
    combat.wardDeflect(p, null, 'projected', 1.7, 2);
    combat.lotusHeal(p, 1.7, 2);
    expect(lightningSpy).toHaveBeenCalledWith(expect.any(THREE.Vector3), expect.any(THREE.Vector3), 4, 2);
    expect(shieldSpy).toHaveBeenCalledWith(p, 1.7, 2);
    expect(haloSpy).toHaveBeenCalledWith(p, 1.7, 2);
    combat.dispose();
  });
});
