import { createMockSession, createSession } from '@luprodo/game';
import type { ActionDef, Creature, GameEvent, GameState, HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterSet } from '../src/characters';
import {
  CHARACTER_DEFS,
  type CharacterView,
  createCharacter,
  PROCEDURAL_BOSS_DEFS,
  PROCEDURAL_FIEND_DEFS,
  type ProceduralBossId,
  type ProceduralFiendId,
  proceduralBossIdOf,
  proceduralFiendIdOf,
  proceduralFiendVariantOf,
} from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { actionAnimation, createPresenter, type PresentApi } from '../src/present';
import { createSurfaces, DEFAULT_HAZARD_VISUAL, hazardVisual } from '../src/surfaces';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { spellSurfaces } from '../src/vfx/hazards';
import { HIGH_HAZARDS, highHazard, placePanel, surfaceShape } from '../src/vfx/highHazards';
import { HIGH_SPELLS, paintHighSpell } from '../src/vfx/highSpells';
import { createParticleSystem } from '../src/vfx/particles';

const camera = new THREE.PerspectiveCamera();
const from = new THREE.Vector3(0, 1.1, 0);
const p0 = new THREE.Vector3(6, 1.1, 0);
const p1 = new THREE.Vector3(9, 1.1, 3);
const p2 = new THREE.Vector3(10, 1.1, -3);

function assertFiniteObject(root: THREE.Object3D, label: string) {
  root.traverse((o) => {
    expect(Number.isFinite(o.position.x), `${label}:pos.x`).toBe(true);
    expect(Number.isFinite(o.position.y), `${label}:pos.y`).toBe(true);
    expect(Number.isFinite(o.position.z), `${label}:pos.z`).toBe(true);
    expect(Number.isFinite(o.scale.x), `${label}:scale.x`).toBe(true);
    expect(Number.isFinite(o.scale.y), `${label}:scale.y`).toBe(true);
    expect(Number.isFinite(o.scale.z), `${label}:scale.z`).toBe(true);
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const pos = mesh.geometry.getAttribute('position');
    if (pos) {
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i)), `${label}:v.x`).toBe(true);
        expect(Number.isFinite(pos.getY(i)), `${label}:v.y`).toBe(true);
        expect(Number.isFinite(pos.getZ(i)), `${label}:v.z`).toBe(true);
      }
    }
    const norm = mesh.geometry.getAttribute('normal');
    if (norm) {
      for (let i = 0; i < norm.count; i++) {
        const lenSq = norm.getX(i) ** 2 + norm.getY(i) ** 2 + norm.getZ(i) ** 2;
        expect(Number.isFinite(lenSq) && lenSq > 1e-10, `${label}:normal`).toBe(true);
      }
    }
  });
}

describe('Wave 2B HIGH_SPELLS 3D VFX, speed scaling & NaN safety', () => {
  it('routes chainLightning trunks from caster and forks exclusively from primary target', () => {
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'chainLightning', from, at: p0, targets: [p0, p1, p2], speed: 1 });
    const trunks = fx.vfxGroup.children.filter((c) => c.name.startsWith('vfx:chainLightning:trunk:0:'));
    const forks = fx.vfxGroup.children.filter((c) => c.name.startsWith('vfx:chainLightning:fork:'));
    expect(trunks).toHaveLength(2);
    expect(forks).toHaveLength(4);
    for (const trunk of trunks) {
      expect(trunk.position.distanceTo(from)).toBeLessThan(1e-4);
    }
    for (const fork of forks) {
      expect(fork.position.distanceTo(p0)).toBeLessThan(1e-4);
    }
    assertFiniteObject(fx.vfxGroup, 'chainLightning');
    fx.tick(0.35, camera);
    fx.tick(1.0, camera);
    expect(fx.vfxGroup.children).toHaveLength(0);
    fx.dispose();
  });

  it('renders disintegrate green beam with NormalBlending ash dust when lethal, and golden sunbeam rays', () => {
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'disintegrate', from, at: p0, lethal: true });
    const dust = fx.vfxGroup.children.find((c) => {
      const mat = (c as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material;
      return mat?.blending === THREE.NormalBlending;
    });
    expect(dust).toBeDefined();
    assertFiniteObject(fx.vfxGroup, 'disintegrate:lethal');
    fx.tick(1.2, camera);
    expect(fx.vfxGroup.children).toHaveLength(0);

    for (const action of ['sunbeam', 'sunbeamRepeat', 'repeatSunbeam', 'sunbeamRay']) {
      fx.highSpell({ action, from, at: p1 });
      expect(fx.vfxGroup.children.length, action).toBeGreaterThanOrEqual(4);
      assertFiniteObject(fx.vfxGroup, action);
      fx.tick(1.2, camera);
      expect(fx.vfxGroup.children).toHaveLength(0);
    }
    fx.dispose();
  });

  it('draws walls along their actual segment, not a generic burst at the origin', () => {
    const fx = new AnimeCombat();
    const end = p0.clone().add(new THREE.Vector3(0, 0, -12));
    for (const action of ['wallOfStone', 'wallOfForce']) {
      fx.highSpell({ action, from, at: p0, targets: [end], radius: 30 });
      fx.tick(0.3, camera);
      const box = new THREE.Box3().setFromObject(fx.vfxGroup);
      expect(box.min.z).toBeLessThanOrEqual(end.z);
      expect(box.max.z).toBeGreaterThanOrEqual(p0.z);
      expect(box.max.x - box.min.x).toBeLessThan(0.5);
      fx.tick(1, camera);
    }
    fx.dispose();
  });

  it('renders, animates, and disposes every spell in HIGH_SPELLS including variants', () => {
    const fx = new AnimeCombat();
    for (const action of HIGH_SPELLS) {
      const targets = action === 'arcaneGate' ? [from, p1] : [p0, p1, p2];
      const variant = action === 'summonFiend' ? 'yugoloth' : action === 'bladeBarrier' ? 'ring' : 'asleep';
      fx.highSpell({ action, from, at: p0, targets, radius: 3, variant, speed: 1 });
      expect(fx.vfxGroup.children.length, action).toBeGreaterThan(0);
      assertFiniteObject(fx.vfxGroup, action);
      fx.tick(0.2, camera);
      fx.tick(1.5, camera);
      expect(fx.vfxGroup.children.length, `${action} expired`).toBe(0);
    }
    fx.dispose();
  });

  it('scales effect durations inversely for 1.5x and 2x speeds', () => {
    const durations: Record<number, number[]> = { 1: [], 1.5: [], 2: [] };
    for (const speed of [1, 1.5, 2] as const) {
      paintHighSpell({ action: 'chainLightning', from, at: p0, targets: [p0, p1], speed }, (_at, geo, seconds) => {
        durations[speed]?.push(seconds);
        geo.dispose();
        return new THREE.MeshBasicMaterial();
      });
    }
    expect(durations[1]?.length).toBeGreaterThan(0);
    for (let i = 0; i < (durations[1]?.length ?? 0); i++) {
      const d1 = durations[1]?.[i] as number;
      expect(durations[1.5]?.[i]).toBeCloseTo(d1 / 1.5, 4);
      expect(durations[2]?.[i]).toBeCloseTo(d1 / 2, 4);
    }
  });

  it('safely ignores NaN, Infinity, zero-length, and negative dt inputs', () => {
    const fx = new AnimeCombat();
    const bad = new THREE.Vector3(Number.NaN, 0, Number.POSITIVE_INFINITY);
    fx.highSpell({ action: 'chainLightning', from: bad, at: p0 });
    fx.highSpell({ action: 'disintegrate', from, at: bad });
    expect(fx.vfxGroup.children).toHaveLength(0);

    // Zero-length beam & bad speed/radius still produce finite geometry and expire cleanly
    fx.highSpell({
      action: 'disintegrate',
      from: p0,
      at: p0.clone(),
      targets: [bad, p1],
      radius: Number.NaN,
      speed: Number.NaN,
    });
    expect(fx.vfxGroup.children.length).toBeGreaterThan(0);
    assertFiniteObject(fx.vfxGroup, 'nan-guards');

    fx.tick(Number.NaN, camera);
    fx.tick(-1, camera);
    expect(fx.vfxGroup.children.length).toBeGreaterThan(0);
    fx.tick(Number.POSITIVE_INFINITY, camera);
    expect(fx.vfxGroup.children).toHaveLength(0);
    fx.dispose();
  });
});

describe('Wave 2B HIGH_HAZARDS persistent 3D zones', () => {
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

  it.each([...HIGH_HAZARDS])(
    'builds, updates, moves, and disposes %s cleanly with finite transforms',
    async (hazard) => {
      expect(hazardVisual(hazard)).not.toBe(DEFAULT_HAZARD_VISUAL);
      const { parent, ps, mats, surf } = makeSurfaces();
      const h: HazardInstance = {
        id: `hz-${hazard}`,
        hazard,
        center: { x: 2, y: 0, z: 4 },
        end: { x: 10, y: hazard === 'bonesOfTheEarth' ? 9 : 0, z: 4 },
        radius: hazard === 'bonesOfTheEarth' ? 0.75 : 3,
        ...(hazard === 'wallOfIce' || hazard === 'bladeBarrier' || hazard === 'frigidAir'
          ? { shape: 'line' as const, width: 1.5 }
          : {}),
      };
      surf.create(h);
      const obj = parent.getObjectByName(`vfx:${hazard}`);
      expect(obj).toBeInstanceOf(THREE.Group);
      assertFiniteObject(obj as THREE.Object3D, hazard);

      surf.update(0.3, 0.016);
      surf.change({ ...h, center: { x: 5, y: 0, z: 6 }, end: { x: 11, y: 6, z: 6 } });
      surf.update(0.9, 0.016);
      assertFiniteObject(obj as THREE.Object3D, `${hazard}:moved`);

      await surf.remove(h);
      expect(parent.children).toHaveLength(0);
      surf.dispose();
      mats.dispose();
      ps.dispose();
    },
  );

  it('switches bladeBarrier & wallOfIce between line and ring shapes and scales bonesOfTheEarth height', async () => {
    const { parent, ps, mats, surf } = makeSurfaces();
    const lineWall: HazardInstance = {
      id: 'ice1',
      hazard: 'wallOfIce',
      center: { x: 0, y: 0, z: 0 },
      end: { x: 9, y: 0, z: 0 },
      radius: 9,
      shape: 'line',
      width: 0.3,
    };
    expect(surfaceShape(lineWall)).toBe('line');
    surf.create(lineWall);
    const lineObj = parent.getObjectByName('vfx:wallOfIce') as THREE.Group;
    expect(lineObj.scale.x).toBeCloseTo(9, 2);

    surf.change({ ...lineWall, shape: 'ring', radius: 3 });
    const ringObj = parent.getObjectByName('vfx:wallOfIce') as THREE.Group;
    expect(ringObj).not.toBe(lineObj);
    expect(ringObj.scale.x).toBeCloseTo(3, 2);

    // Dynamic bonesOfTheEarth pillar height (up to 9 m)
    const pillar: HazardInstance = {
      id: 'bone1',
      hazard: 'bonesOfTheEarth',
      center: { x: 4, y: 0, z: 4 },
      end: { x: 4, y: 9, z: 4 },
      radius: 0.75,
    };
    surf.create(pillar);
    const basalt = parent.getObjectByName('bonesOfTheEarth:basalt') as THREE.Mesh;
    expect(basalt.scale.y).toBeCloseTo(1.5, 2);

    // placePanel NaN & coincident endpoint guard
    const g = new THREE.Group();
    const center = new THREE.Vector3();
    placePanel(g, center, {
      id: 'nan',
      hazard: 'wallOfIce',
      center: { x: Number.NaN, y: 0, z: 0 },
      end: { x: Number.NaN, y: 0, z: 0 },
      radius: 0,
      width: Number.NaN,
    });
    assertFiniteObject(g, 'placePanel:nan');

    const hh = highHazard(
      { id: 'nan2', hazard: 'bladeBarrier', center: { x: Number.NaN, y: 0, z: 0 }, radius: 0, shape: 'ring' },
      (r) => r.removeFromParent(),
    );
    hh.update(Number.NaN);
    assertFiniteObject(hh.mesh, 'highHazard:nan');
    hh.dispose();

    surf.dispose();
    mats.dispose();
    ps.dispose();
  });
});

describe('Wave 2B procedural 3D models: fiendishSpirit (3 forms) & 4 CR 11–12 bosses', () => {
  it('resolves fiendishSpirit variants from id, modelKey, name, and statuses', () => {
    expect(proceduralFiendVariantOf({ modelKey: 'fiendishSpirit', name: 'Demon Spirit' })).toBe('demon');
    expect(proceduralFiendVariantOf({ modelKey: 'fiendishSpirit', name: 'Демон Бездны' })).toBe('demon');
    expect(proceduralFiendVariantOf({ modelKey: 'fiendishSpirit', name: 'Yugoloth' })).toBe('yugoloth');
    expect(proceduralFiendVariantOf({ modelKey: 'fiendishSpirit', name: 'Юголот' })).toBe('yugoloth');
    expect(
      proceduralFiendVariantOf({
        modelKey: 'fiendishSpirit',
        statuses: [{ statusId: 'fiendForm', params: { variant: 'demon' } } as never],
      }),
    ).toBe('demon');
    expect(proceduralFiendVariantOf({ modelKey: 'fiendishSpirit' })).toBe('devil');
    expect(proceduralFiendVariantOf({ templateId: 'fiendishSpirit', modelKey: 'iron-king', name: 'X' })).toBe('demon');
  });

  it('builds, animates (incl. NaN dt), validates normals, and cleanly disposes all fiend & boss models', () => {
    const session = createSession({ autoAi: false });
    const state = session.getState();
    const mats = createMaterialFactory('toon');

    const fiendIds = Object.keys(PROCEDURAL_FIEND_DEFS) as ProceduralFiendId[];
    const bossIds = Object.keys(PROCEDURAL_BOSS_DEFS) as ProceduralBossId[];
    expect(fiendIds).toHaveLength(4);
    expect(bossIds).toEqual(['hornedAbyssalFiend', 'arcaneArchon', 'archmageOfEclipse', 'titanIronGolem']);

    for (const fiendId of fiendIds) {
      const def = PROCEDURAL_FIEND_DEFS[fiendId];
      expect(CHARACTER_DEFS[def.base]).toBe(def);
      const c = {
        id: `ent-${fiendId}`,
        templateId: fiendId,
        modelKey: def.base,
        equipment: {},
        statuses: [],
        features: [],
        life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
        pos: { x: 0, y: 0, z: 0 },
        facing: 0,
      } as unknown as Creature;
      expect(proceduralFiendIdOf(c)).toBe(fiendId);

      const view = createCharacter(null, mats, c, state);
      expect(view.key.startsWith('summon:fiendishSpirit')).toBe(true);
      expect(view.meshes.length).toBeGreaterThan(0);
      assertFiniteObject(view.root, fiendId);

      for (const s of ['spawn', 'walk', 'run', 'attack_melee', 'smite_cleave', 'death'] as const) {
        view.animator.play(s);
        view.animator.update(0.18);
      }
      view.animator.update(Number.NaN);
      view.animator.update(-0.5);
      assertFiniteObject(view.root, `${fiendId}:animated`);

      const geos = new Set<THREE.BufferGeometry>();
      view.root.traverse((o) => {
        if ((o as THREE.Mesh).geometry) geos.add((o as THREE.Mesh).geometry);
      });
      const spies = [...geos].map((g) => vi.spyOn(g, 'dispose'));
      view.dispose();
      for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    }

    for (const bossId of bossIds) {
      const def = PROCEDURAL_BOSS_DEFS[bossId];
      expect(CHARACTER_DEFS[def.base]).toBe(def);
      const c = {
        id: `ent-${bossId}`,
        templateId: bossId,
        modelKey: 'iron-king', // Works even when template modelKey still points to KayKit fallback
        equipment: {},
        statuses: [],
        features: [],
        life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
        pos: { x: 0, y: 0, z: 0 },
        facing: 0,
      } as unknown as Creature;
      expect(proceduralBossIdOf(c)).toBe(bossId);

      const view = createCharacter(null, mats, c, state);
      expect(view.key).toBe(`summon:${bossId}`);
      expect(view.meshes.length).toBeGreaterThan(0);
      expect(view.height).toBeGreaterThan(2.2);
      assertFiniteObject(view.root, bossId);

      for (const s of ['spawn', 'walk', 'run', 'attack_melee', 'smite_cleave', 'channel', 'death'] as const) {
        view.animator.play(s);
        view.animator.update(0.18);
      }
      view.animator.update(Number.NaN);
      assertFiniteObject(view.root, `${bossId}:animated`);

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
});

describe('Wave 2B auras, turnedToStone tint, and Presenter integration', () => {
  it('adds and disposes Wave 2B status auras and omits internal silent statuses', () => {
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const root = new THREE.Group();

    const meshAuras = [
      'ottoIrresistibleDance',
      'ottoBriefDance',
      'suggestRetreat',
      'suggestDrop',
      'suggestFreeze',
      'mentalPrison',
      'fleshToStone',
      'turnedToStone',
      'pillarPinned',
      'trueSeeing',
    ];
    for (const statusId of meshAuras) {
      auras.add(`u:${statusId}`, statusId, root, 1.8);
      expect(root.getObjectByName(`vfx:${statusId}`), statusId).toBeDefined();
    }
    for (const silent of ['eyebiteResisted', 'danceAttempt', 'prisonBreach', 'wingedFlight']) {
      auras.add(`u:${silent}`, silent, root, 1.8);
      expect(root.getObjectByName(`vfx:${silent}`), silent).toBeUndefined();
    }
    for (const emitterStatus of [
      'heroesFeast',
      'abyssalWound',
      'eyebite',
      'eyebiteAsleep',
      'eyebitePanicked',
      'eyebiteSickened',
      'disintegrated',
      'harmReduction',
      'tashaBubblingCauldron',
      'cauldronStrength',
      'cauldronFire',
      'cauldronCold',
      'cauldronLightning',
    ]) {
      auras.add(`u:${emitterStatus}`, emitterStatus, root, 1.8);
    }
    auras.update(0.6);
    auras.clear();
    expect(root.children).toHaveLength(0);
    ps.dispose();
  });

  it('applies non-destructive stone material tint for turnedToStone status', () => {
    const session = createMockSession('combat');
    const state = structuredClone(session.getState()) as GameState;
    const id = Object.keys(state.entities)[0] as string;
    const sharedMat = new THREE.MeshToonMaterial({ color: '#ff3322' });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.5), sharedMat);
    const root = new THREE.Group();
    const model = new THREE.Group();
    model.add(mesh);
    root.add(model);
    const view: CharacterView = {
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
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const chars = createCharacterSet({
      session,
      parent: new THREE.Group(),
      auras,
      create: (c) => (c.id === id ? view : undefined),
      presenting: () => false,
    });
    chars.reconcile(state, true);
    const actor = state.entities[id] as Creature;
    actor.statuses = [{ id: 'st', statusId: 'turnedToStone' }] as never;
    chars.update(0.1, state);
    expect(mesh.material).not.toBe(sharedMat);
    expect(sharedMat.color.getHexString()).toBe('ff3322');

    actor.statuses = [];
    chars.update(0.1, state);
    expect(mesh.material).toBe(sharedMat);
    chars.dispose();
    auras.clear();
    ps.dispose();
    sharedMat.dispose();
  });

  it('routes Wave 2B spells, wall disintegrate, arcaneGate, bonesOfTheEarth, boss actions & reactions through Presenter', async () => {
    const session = createSession({ autoAi: false });
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const combat = ps.combat as AnimeCombat;
    const highSpy = vi.spyOn(combat, 'highSpell');

    const makeChar = (id: string) =>
      ({
        id,
        key: id,
        root: new THREE.Group(),
        height: 1.7,
        equipment: { hasRanged: false, wield: vi.fn() },
        animator: {
          baseState: 'idle',
          has: () => true,
          setBase: vi.fn(),
          play: () => ({ impact: Promise.resolve(), done: Promise.resolve() }),
        },
      }) as unknown as CharacterView;

    const chars = new Map([
      ['caster', makeChar('caster')],
      ['t1', makeChar('t1')],
      ['t2', makeChar('t2')],
      ['t3', makeChar('t3')],
    ]);

    const actions: Record<string, ActionDef> = {
      ...session.content.actions,
      chainLightning: {
        id: 'chainLightning',
        tags: ['spell', 'harmful'],
        targeting: { type: 'creature', range: { ft: 150 }, count: 4 },
        resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
        outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '10d8' }, type: 'lightning' }] },
      } as unknown as ActionDef,
      disintegrate: {
        id: 'disintegrate',
        tags: ['spell', 'harmful'],
        targeting: { type: 'creature', range: { ft: 60 } },
        resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
        outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '10d6+40' }, type: 'force' }] },
      } as unknown as ActionDef,
      sunbeam: {
        id: 'sunbeam',
        tags: ['spell', 'harmful'],
        targeting: { type: 'area', origin: 'self', shape: 'line', size: { ft: 60 } },
        resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
        outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '6d8' }, type: 'radiant' }] },
      } as unknown as ActionDef,
      sunbeamRepeat: {
        id: 'sunbeamRepeat',
        tags: ['harmful'],
        targeting: { type: 'area', origin: 'self', shape: 'line', size: { ft: 60 } },
        resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
        outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '6d8' }, type: 'radiant' }] },
      } as unknown as ActionDef,
      summonFiend: {
        id: 'summonFiend',
        tags: ['spell'],
        targeting: { type: 'point', range: { ft: 90 } },
        resolution: { kind: 'auto' },
        outcomes: {},
      } as unknown as ActionDef,
    };

    const api: PresentApi = {
      session: {
        ...session,
        content: { ...session.content, actions },
      } as typeof session,
      character: (id) => chars.get(id),
      prop: () => undefined,
      particles: ps,
      projectiles: {
        group: new THREE.Group(),
        fire: vi.fn(async () => {}),
        update: vi.fn(),
        dispose: vi.fn(),
      } as never,
      auras,
      surfaces: {
        create: vi.fn(),
        change: vi.fn(),
        remove: vi.fn(async () => {}),
        center: (id) => (id === 'iceWall-1' ? new THREE.Vector3(5, 0, 0) : undefined),
      },
      faceToward: vi.fn(),
      point: (id, where) => {
        const coords: Record<string, [number, number]> = { caster: [0, 0], t1: [6, 0], t2: [9, 3], t3: [9, -3] };
        const [x, z] = coords[id] ?? [0, 0];
        return new THREE.Vector3(x, where === 'feet' ? 0 : where === 'head' ? 1.6 : 1.1, z);
      },
      setVisible: vi.fn(),
      refreshEquipment: vi.fn(),
      shake: vi.fn(),
      flash: vi.fn(),
      wait: () => Promise.resolve(),
      focus: vi.fn(),
    };

    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1, getNpcSpeed: () => 1.5 });
    let seq = 1;

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'chainLightning',
        targets: { entities: ['t1', 't2', 't3'] },
        slotLevel: 6,
      } as GameEvent,
    ]);
    const clCall = highSpy.mock.calls.find((c) => c[0].action === 'chainLightning')?.[0];
    expect(clCall?.targets).toHaveLength(3);
    expect(clCall?.speed).toBe(1.5);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'disintegrate',
        targets: { props: ['iceWall-1'] },
        slotLevel: 6,
      } as GameEvent,
    ]);
    const disCall = highSpy.mock.calls.find((c) => c[0].action === 'disintegrate')?.[0];
    expect(disCall?.lethal).toBe(true);
    expect(disCall?.at.x).toBeCloseTo(5, 2);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'arcaneGate',
        targets: { point: { x: 18, y: 0, z: 2 }, points: [{ x: 2, y: 0, z: 0 }] },
        slotLevel: 6,
      } as unknown as GameEvent,
    ]);
    const gateCall = highSpy.mock.calls.find((c) => c[0].action === 'arcaneGate')?.[0];
    expect(gateCall?.targets).toHaveLength(2);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'bonesOfTheEarth',
        targets: {
          point: { x: 4, y: 0, z: 1 },
          points: [
            { x: 6, y: 0, z: 1 },
            { x: 8, y: 0, z: 1 },
          ],
        },
        slotLevel: 6,
      } as unknown as GameEvent,
    ]);
    const boneCall = highSpy.mock.calls.find((c) => c[0].action === 'bonesOfTheEarth')?.[0];
    expect(boneCall?.targets).toHaveLength(3);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'sunbeamRepeat',
        targets: { direction: { x: 1, y: 0, z: 0 } },
      } as GameEvent,
      { seq: seq++, t: 'reactionUsed', who: 't1', reaction: 'legendaryResistance' } as unknown as GameEvent,
    ]);
    expect(highSpy.mock.calls.some((c) => c[0].action === 'sunbeamRepeat')).toBe(true);
    expect(highSpy.mock.calls.some((c) => c[0].action === 'legendaryResistance')).toBe(true);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'summonFiend',
        variant: 'demon',
        targets: { point: { x: 5, y: 0, z: 2 } },
        slotLevel: 6,
      } as unknown as GameEvent,
    ]);
    expect(highSpy.mock.calls.some((c) => c[0].action === 'summonFiend' && c[0].variant === 'demon')).toBe(true);

    expect(actionAnimation('chainLightning', 'spellTarget')).toBe('channel');
    expect(actionAnimation('globeOfInvulnerability', 'self')).toBe('ward_guard');
    expect(actionAnimation('wallOfIce', 'area')).toBe('elemental_burst');
    expect(actionAnimation('abyssalFork', 'melee')).toBe('smite_cleave');
    expect(actionAnimation('scatter', 'spellTarget')).toBe('phase_blink');

    ps.dispose();
    session.dispose();
  });
});
