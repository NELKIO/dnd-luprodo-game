import { createMockSession, createSession } from '@luprodo/game';
import type { ActionDef, Creature, GameEvent, GameState, HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterSet } from '../src/characters';
import {
  CHARACTER_DEFS,
  type CharacterView,
  createCharacter,
  WAVE2C_BOSS_DEFS,
  type Wave2cBossId,
  wave2cBossIdOf,
} from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { actionAnimation, createPresenter, type PresentApi } from '../src/present';
import { createSurfaces, DEFAULT_HAZARD_VISUAL, hazardVisual } from '../src/surfaces';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { spellSurfaces } from '../src/vfx/hazards';
import { HIGH_HAZARDS, surfaceShape } from '../src/vfx/highHazards';
import { HIGH_SPELLS } from '../src/vfx/highSpells';
import { createParticleSystem } from '../src/vfx/particles';
import { WAVE2C_HAZARDS, wave2cHazard } from '../src/vfx/wave2cHazards';
import { paintWave2cSpell, WAVE2C_SPELLS } from '../src/vfx/wave2cSpells';

const camera = new THREE.PerspectiveCamera();
const from = new THREE.Vector3(0, 1.1, 0);
const p0 = new THREE.Vector3(6, 1.1, 0);
const p1 = new THREE.Vector3(9, 1.1, 3);
const p2 = new THREE.Vector3(10, 1.1, -3);
const p3 = new THREE.Vector3(5, 1.1, 4);
const p4 = new THREE.Vector3(7, 1.1, -5);
const p5 = new THREE.Vector3(12, 1.1, 1);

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

describe('Wave 2C WAVE2C_SPELLS 3D VFX, speed scaling & NaN safety', () => {
  it('registers every Wave 2C spell, secondary action, and boss action inside HIGH_SPELLS', () => {
    for (const id of WAVE2C_SPELLS) {
      expect(HIGH_SPELLS.has(id), id).toBe(true);
    }
    for (const required of [
      'prismaticSpray',
      'fireStorm',
      'fingerOfDeath',
      'forcecage',
      'crownOfStars',
      'reverseGravity',
      'whirlwind',
      'mordenkainenSword',
      'delayedBlastFireball',
      'detonateFireball',
      'strikeMordenkainenSword',
      'launchStar',
      'powerWordFortify',
      'conjureCelestial',
      'moveCelestial',
      'moveWhirlwind',
      'escapeWhirlwind',
      'regenerate',
      'divineWord',
    ]) {
      expect(WAVE2C_SPELLS.has(required), required).toBe(true);
    }
  });

  it('renders, animates, and disposes every spell in WAVE2C_SPELLS cleanly with finite geometry', () => {
    const fx = new AnimeCombat();
    for (const action of WAVE2C_SPELLS) {
      const targets = action === 'powerWordFortify' ? [from, p0, p1, p2, p3, p4] : [p0, p1, p2];
      const variant = action === 'forcecage' ? 'bars' : undefined;
      fx.highSpell({ action, from, at: p0, targets, radius: 3.5, ...(variant ? { variant } : {}), speed: 1 });
      expect(fx.vfxGroup.children.length, action).toBeGreaterThan(0);
      assertFiniteObject(fx.vfxGroup, action);
      fx.tick(0.22, camera);
      assertFiniteObject(fx.vfxGroup, `${action}:mid`);
      fx.tick(1.8, camera);
      expect(fx.vfxGroup.children.length, `${action} expired`).toBe(0);
    }
    fx.dispose();
  });

  it('builds distinctive signatures for prismaticSpray, fireStorm, fingerOfDeath (lethal), forcecage variants, and eyeRayVolley', () => {
    const fx = new AnimeCombat();

    // Prismatic Spray: muzzle prism + 7 chromatic rays + floor fan + prism shards + target pulses
    fx.highSpell({ action: 'prismaticSpray', from, at: p0, targets: [p0, p1, p2], radius: 18 });
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(11);
    assertFiniteObject(fx.vfxGroup, 'prismaticSpray');
    fx.tick(2, camera);

    // Fire Storm: includes NormalBlending dark smoke crown
    fx.highSpell({ action: 'fireStorm', from, at: p0, targets: [p0, p1, p2], radius: 9 });
    expect(
      fx.vfxGroup.children.some(
        (c) =>
          (c as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material?.blending === THREE.NormalBlending,
      ),
    ).toBe(true);
    assertFiniteObject(fx.vfxGroup, 'fireStorm');
    fx.tick(2, camera);

    // Finger of Death (lethal): dark necrotic sheath + spectral zombie rise cylinder
    fx.highSpell({ action: 'fingerOfDeath', from, at: p0, lethal: true });
    const normalLayers = fx.vfxGroup.children.filter(
      (c) =>
        (c as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material?.blending === THREE.NormalBlending,
    );
    expect(normalLayers.length).toBeGreaterThanOrEqual(2);
    fx.tick(2, camera);

    // Forcecage bars vs box produce distinct vertex counts
    let barsVerts = 0;
    let boxVerts = 0;
    paintWave2cSpell({ action: 'forcecage', from, at: p0, variant: 'bars', radius: 3 }, (_at, geo) => {
      barsVerts += geo.getAttribute('position').count;
      geo.dispose();
      return new THREE.MeshBasicMaterial();
    });
    paintWave2cSpell({ action: 'forcecage', from, at: p0, variant: 'box', radius: 1.5 }, (_at, geo) => {
      boxVerts += geo.getAttribute('position').count;
      geo.dispose();
      return new THREE.MeshBasicMaterial();
    });
    expect(barsVerts).not.toBe(boxVerts);

    // Eye Ray Volley fans 3 chromatic beams across 3 targets
    fx.highSpell({ action: 'eyeRayVolley', from, at: p0, targets: [p0, p1, p2] });
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(6);
    fx.tick(2, camera);

    // Power Word Fortify connects up to 6 allies
    fx.highSpell({ action: 'powerWordFortify', from, at: p0, targets: [from, p0, p1, p2, p3, p4, p5] });
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(16);
    fx.tick(2, camera);
    fx.dispose();
  });

  it('scales effect durations inversely for 1.5x and 2x speeds across signature Wave 2C spells', () => {
    for (const action of [
      'prismaticSpray',
      'fireStorm',
      'fingerOfDeath',
      'forcecage',
      'crownOfStars',
      'reverseGravity',
      'whirlwind',
      'mordenkainenSword',
    ]) {
      const durations: Record<number, number[]> = { 1: [], 1.5: [], 2: [] };
      for (const speed of [1, 1.5, 2] as const) {
        paintWave2cSpell({ action, from, at: p0, targets: [p0, p1], radius: 4, speed }, (_at, geo, seconds) => {
          durations[speed]?.push(seconds);
          geo.dispose();
          return new THREE.MeshBasicMaterial();
        });
      }
      expect(durations[1]?.length, action).toBeGreaterThan(0);
      for (let i = 0; i < (durations[1]?.length ?? 0); i++) {
        const d1 = durations[1]?.[i] as number;
        expect(durations[1.5]?.[i], `${action}:1.5x`).toBeCloseTo(d1 / 1.5, 4);
        expect(durations[2]?.[i], `${action}:2x`).toBeCloseTo(d1 / 2, 4);
      }
    }
  });

  it('safely ignores NaN, Infinity, zero-length, and negative dt inputs', () => {
    const fx = new AnimeCombat();
    const bad = new THREE.Vector3(Number.NaN, 0, Number.POSITIVE_INFINITY);
    fx.highSpell({ action: 'prismaticSpray', from: bad, at: p0 });
    fx.highSpell({ action: 'fingerOfDeath', from, at: bad });
    expect(fx.vfxGroup.children).toHaveLength(0);

    for (const action of [
      'fingerOfDeath',
      'prismaticSpray',
      'fireStorm',
      'reverseGravity',
      'whirlwind',
      'launchStar',
    ]) {
      fx.highSpell({
        action,
        from: p0,
        at: p0.clone(),
        targets: [bad, p1],
        radius: Number.NaN,
        speed: Number.NaN,
      });
    }
    expect(fx.vfxGroup.children.length).toBeGreaterThan(0);
    assertFiniteObject(fx.vfxGroup, 'wave2c:nan-guards');

    fx.tick(Number.NaN, camera);
    fx.tick(-1, camera);
    expect(fx.vfxGroup.children.length).toBeGreaterThan(0);
    fx.tick(Number.POSITIVE_INFINITY, camera);
    expect(fx.vfxGroup.children).toHaveLength(0);
    fx.dispose();
  });
});

describe('Wave 2C WAVE2C_HAZARDS persistent 3D zones', () => {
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

  it.each([...WAVE2C_HAZARDS])(
    'registers, builds, updates, moves, and disposes %s cleanly with finite transforms',
    async (hazard) => {
      expect(HIGH_HAZARDS.has(hazard)).toBe(true);
      expect(hazardVisual(hazard)).not.toBe(DEFAULT_HAZARD_VISUAL);
      const { parent, ps, mats, surf } = makeSurfaces();
      const h: HazardInstance = {
        id: `hz-${hazard}`,
        hazard,
        center: { x: 2, y: 0, z: 4 },
        radius: hazard === 'forcecageBox' ? 1.5 : 3,
      };
      if (hazard === 'forcecage' || hazard === 'forcecageBox') {
        expect(surfaceShape(h)).toBe('box');
      }
      surf.create(h);
      const obj = parent.getObjectByName(`vfx:${hazard}`);
      expect(obj).toBeInstanceOf(THREE.Group);
      assertFiniteObject(obj as THREE.Object3D, hazard);

      surf.update(0.35, 0.016);
      surf.change({ ...h, center: { x: 5, y: 0, z: 7 }, radius: 4 });
      surf.update(1.1, 0.016);
      assertFiniteObject(obj as THREE.Object3D, `${hazard}:moved`);

      await surf.remove(h);
      expect(parent.children).toHaveLength(0);
      surf.dispose();
      mats.dispose();
      ps.dispose();
    },
  );

  it('guards wave2cHazard against NaN center, radius, and update time', () => {
    for (const hazard of WAVE2C_HAZARDS) {
      const hh = wave2cHazard(
        {
          id: `nan-${hazard}`,
          hazard,
          center: { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: 0 },
          radius: Number.NaN,
        },
        (r) => r.removeFromParent(),
      );
      hh.update(Number.NaN);
      hh.update(Number.POSITIVE_INFINITY);
      assertFiniteObject(hh.mesh, `wave2cHazard:nan:${hazard}`);
      hh.dispose();
    }
  });
});

describe('Wave 2C procedural 3D models: all 4 CR 13–14 bosses', () => {
  it('resolves all 4 boss ids and proc: aliases including proc:dragonCrimson', () => {
    expect(wave2cBossIdOf({ modelKey: 'proc:stormTempestGiant' })).toBe('stormTempestGiant');
    expect(wave2cBossIdOf({ modelKey: 'proc:vampireDreadLord' })).toBe('vampireDreadLord');
    expect(wave2cBossIdOf({ modelKey: 'proc:starspawnBeholder' })).toBe('starspawnBeholder');
    expect(wave2cBossIdOf({ modelKey: 'proc:adultCrimsonDragon' })).toBe('adultCrimsonDragon');
    expect(wave2cBossIdOf({ modelKey: 'proc:dragonCrimson' })).toBe('adultCrimsonDragon');
    expect(wave2cBossIdOf({ modelKey: 'iron-king', templateId: 'adultCrimsonDragon' })).toBe('adultCrimsonDragon');
    expect(CHARACTER_DEFS['proc:dragonCrimson']).toBe(WAVE2C_BOSS_DEFS.adultCrimsonDragon);
  });

  it('builds, animates (incl. NaN/negative dt), validates normals, and disposes all 4 CR 13–14 bosses', () => {
    const session = createSession({ autoAi: false });
    const state = session.getState();
    const mats = createMaterialFactory('toon');

    const bossIds = Object.keys(WAVE2C_BOSS_DEFS) as Wave2cBossId[];
    expect(bossIds).toEqual(['stormTempestGiant', 'vampireDreadLord', 'starspawnBeholder', 'adultCrimsonDragon']);

    for (const bossId of bossIds) {
      const def = WAVE2C_BOSS_DEFS[bossId];
      expect(CHARACTER_DEFS[def.base]).toBe(def);
      const c = {
        id: `ent-${bossId}`,
        templateId: bossId,
        modelKey: def.base,
        equipment: {},
        statuses: [],
        features: [],
        life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
        pos: { x: 0, y: 0, z: 0 },
        facing: 0,
      } as unknown as Creature;

      const view = createCharacter(null, mats, c, state);
      expect(view.key).toBe(`summon:${bossId}`);
      expect(view.meshes.length).toBeGreaterThan(0);
      expect(view.height).toBeGreaterThan(2.3);
      assertFiniteObject(view.root, bossId);

      for (const s of ['spawn', 'walk', 'run', 'attack_melee', 'smite_cleave', 'channel', 'death'] as const) {
        view.animator.play(s);
        view.animator.update(0.18);
      }
      view.animator.update(Number.NaN);
      view.animator.update(-0.5);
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

describe('Wave 2C status auras, petrified stone tint & Presenter integration', () => {
  it('adds and disposes Wave 2C status auras and omits silent internal flags', () => {
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const root = new THREE.Group();

    const meshAuras = [
      'crownOfStars',
      'gravitySuspended',
      'whirlwindCaught',
      'indigoRay',
      'violetRay',
      'deafened',
      'petrified',
      'eyeRayParalyzed',
    ];
    for (const statusId of meshAuras) {
      auras.add(`u:${statusId}`, statusId, root, 1.8);
      expect(root.getObjectByName(`vfx:${statusId}`), statusId).toBeDefined();
    }
    for (const silent of ['antimagicConeOff', 'frightfulImmune']) {
      auras.add(`u:${silent}`, silent, root, 1.8);
      expect(root.getObjectByName(`vfx:${silent}`), silent).toBeUndefined();
    }
    for (const emitterStatus of [
      'delayedBlastFireball',
      'mordenkainenSword',
      'conjureCelestial',
      'regenerate',
      'whirlwind',
      'vampireRadiantBurn',
      'astralHover',
      'crimsonAirborne',
      'eyeRayFrightened',
      'crimsonFrightened',
      'eyeRayRestrained',
    ]) {
      auras.add(`u:${emitterStatus}`, emitterStatus, root, 1.8);
    }
    auras.update(0.7);
    auras.clear();
    expect(root.children).toHaveLength(0);
    ps.dispose();
  });

  it('applies non-destructive stone material tint for petrified status', () => {
    const session = createMockSession('combat');
    const state = structuredClone(session.getState()) as GameState;
    const id = Object.keys(state.entities)[0] as string;
    const sharedMat = new THREE.MeshToonMaterial({ color: '#33aaee' });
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
    actor.statuses = [{ id: 'pet', statusId: 'petrified' }] as never;
    chars.update(0.1, state);
    expect(mesh.material).not.toBe(sharedMat);
    expect(sharedMat.color.getHexString()).toBe('33aaee');

    actor.statuses = [];
    chars.update(0.1, state);
    expect(mesh.material).toBe(sharedMat);
    chars.dispose();
    auras.clear();
    ps.dispose();
    sharedMat.dispose();
  });

  it('routes Wave 2C spells, secondary moves, and boss actions through Presenter with speed scaling', async () => {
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
      prismaticSpray: {
        id: 'prismaticSpray',
        tags: ['spell', 'harmful'],
        targeting: { type: 'area', origin: 'self', shape: 'cone', size: { ft: 60 } },
        resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
        outcomes: {},
      } as unknown as ActionDef,
      fingerOfDeath: {
        id: 'fingerOfDeath',
        tags: ['spell', 'harmful'],
        targeting: { type: 'creature', range: { ft: 60 } },
        resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
        outcomes: {},
      } as unknown as ActionDef,
      moveWhirlwind: {
        id: 'moveWhirlwind',
        tags: ['spell'],
        targeting: { type: 'point', range: { ft: 30 } },
        resolution: { kind: 'auto' },
        outcomes: {},
      } as unknown as ActionDef,
      eyeRayVolley: {
        id: 'eyeRayVolley',
        tags: ['harmful'],
        targeting: { type: 'creature', range: { ft: 120 }, count: 3 },
        resolution: { kind: 'save', ability: 'dex', dc: { fixed: 17 } },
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
        center: (id) => (id === 'whirl-1' ? new THREE.Vector3(2, 0, 2) : undefined),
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

    const presenter = createPresenter(api, {}, { followTurns: false, speed: 10, getNpcSpeed: () => 2 });
    let seq = 1;

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'prismaticSpray',
        targets: { entities: ['t1', 't2'], direction: { x: 1, y: 0, z: 0 } },
        slotLevel: 7,
      } as GameEvent,
    ]);
    const psCall = highSpy.mock.calls.find((c) => c[0].action === 'prismaticSpray')?.[0];
    expect(psCall?.targets).toHaveLength(2);
    expect(psCall?.speed).toBe(2);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'fingerOfDeath',
        targets: { entities: ['t1'] },
        slotLevel: 7,
      } as GameEvent,
      { seq: seq++, t: 'life', who: 't1', state: 'dead' } as unknown as GameEvent,
    ]);
    const fodCall = highSpy.mock.calls.find((c) => c[0].action === 'fingerOfDeath')?.[0];
    expect(fodCall?.lethal).toBe(true);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'moveWhirlwind',
        targets: { point: { x: 10, y: 0, z: 2 } },
      } as GameEvent,
      {
        seq: seq++,
        t: 'hazard',
        op: 'changed',
        hazard: { id: 'whirl-1', hazard: 'whirlwind', center: { x: 10, y: 0, z: 2 }, radius: 3 },
      } as unknown as GameEvent,
    ]);
    const mwCall = highSpy.mock.calls.find((c) => c[0].action === 'moveWhirlwind')?.[0];
    expect(mwCall?.from.x).toBeCloseTo(2, 2);
    expect(mwCall?.at.x).toBeCloseTo(10, 2);

    await presenter.present([
      {
        seq: seq++,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'eyeRayVolley',
        targets: { entities: ['t1', 't2', 't3'] },
      } as GameEvent,
    ]);
    const erCall = highSpy.mock.calls.find((c) => c[0].action === 'eyeRayVolley')?.[0];
    expect(erCall?.targets).toHaveLength(3);

    expect(actionAnimation('prismaticSpray', 'area')).toBe('elemental_burst');
    expect(actionAnimation('forcecage', 'area')).toBe('channel');
    expect(actionAnimation('powerWordFortify', 'buff')).toBe('ward_guard');
    expect(actionAnimation('strikeMordenkainenSword', 'melee')).toBe('smite_cleave');
    expect(actionAnimation('shadowDash', 'self')).toBe('phase_blink');

    ps.dispose();
    session.dispose();
  });
});
