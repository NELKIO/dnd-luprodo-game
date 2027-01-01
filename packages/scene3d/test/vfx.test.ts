import { createMockSession } from '@luprodo/game';
import type { ActionDef, Creature, GameEvent, GameState, HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterSet } from '../src/characters';
import type { CharacterView } from '../src/characters/loadCharacter';
import { createLightPool } from '../src/lightPool';
import { createMaterialFactory } from '../src/materials/palette';
import { actionDamageType, createPresenter, type PresentApi, projectileFor, resolveVariantDef } from '../src/present';
import { createSurfaces, DEFAULT_HAZARD_VISUAL, hazardVisual } from '../src/surfaces';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { fireball, flameCone } from '../src/vfx/fire';
import { spellSurfaces } from '../src/vfx/hazards';
import { healBurst } from '../src/vfx/heal';
import { createParticleSystem } from '../src/vfx/particles';
import { createProjectiles } from '../src/vfx/projectile';

const at = new THREE.Vector3(2, 1, 3);
const camera = new THREE.PerspectiveCamera();
const effects: [string, number, number, (fx: AnimeCombat) => void][] = [
  ['slash', 0.22, 1, (fx) => fx.slash(at, 'slashing')],
  ['crit', 0.38, 2, (fx) => fx.crit(at)],
  ['shield', 0.45, 2, (fx) => fx.shield(at)],
  ['cast', 0.42, 1, (fx) => fx.cast(at, 'fire')],
  ['halo', 0.45, 1, (fx) => fx.halo(at, 1.7)],
  ['wave', 0.35, 1, (fx) => fx.wave(at)],
];

describe('AnimeCombat', () => {
  it.each(effects)('%s: expires and releases active resources on teardown', (_, duration, count, spawn) => {
    const fx = new AnimeCombat();
    for (const early of [false, true]) {
      spawn(fx);
      const meshes = fx.vfxGroup.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
      expect(meshes).toHaveLength(count);
      const disposals = meshes.flatMap((m) => [vi.spyOn(m.geometry, 'dispose'), vi.spyOn(m.material, 'dispose')]);
      fx.tick(duration / 2, camera);
      expect(meshes).toHaveLength(count);
      for (const m of meshes) {
        expect(m.material.opacity).toBeGreaterThan(0);
        expect(m.material.opacity).toBeLessThan(1);
      }
      if (early) fx.dispose();
      else fx.tick(duration / 2, camera);
      expect(meshes).toHaveLength(0);
      fx.dispose();
      for (const spy of disposals) expect(spy).toHaveBeenCalledTimes(1);
    }
  });

  it('uses the particle clock and clears the healing halo with the scene', () => {
    const ps = createParticleSystem();
    const group = ps.combat?.vfxGroup;
    expect(group?.parent).toBe(ps.group);
    healBurst(ps, at);
    expect(group?.children).toHaveLength(1);
    ps.update(0.45, camera, 720);
    expect(group?.children).toHaveLength(0);
    healBurst(ps, at);
    ps.clear();
    expect(group?.children).toHaveLength(0);
    healBurst(ps, at);
    ps.dispose();
    expect(group?.children).toHaveLength(0);
    expect(group?.parent).toBeNull();
  });

  it('fireball reuses cached sphere/ring geometries across casts, warms up safely, and keeps particle bursts lean', () => {
    const fx = new AnimeCombat();
    expect(() => fx.warmup()).not.toThrow();

    fx.fireball(at, 6);
    const first = [...fx.vfxGroup.children] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
    expect(first).toHaveLength(3);
    const [ring1, outer1, core1] = first as [
      THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>,
      THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>,
      THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>,
    ];
    expect(outer1.geometry).toBe(core1.geometry);
    const sphereDispose = vi.spyOn(outer1.geometry, 'dispose');
    const ringDispose = vi.spyOn(ring1.geometry, 'dispose');

    // После завершения первого взрыва общие геометрии НЕ диспозятся и переиспользуются вторым.
    fx.tick(0.7, camera);
    expect(fx.vfxGroup.children).toHaveLength(0);
    expect(sphereDispose).not.toHaveBeenCalled();
    expect(ringDispose).not.toHaveBeenCalled();

    fx.fireball(at, 6);
    const second = [...fx.vfxGroup.children] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
    expect(second).toHaveLength(3);
    expect(second[0]?.geometry).toBe(ring1.geometry);
    expect(second[1]?.geometry).toBe(outer1.geometry);
    expect(second[2]?.geometry).toBe(core1.geometry);

    fx.dispose();
    expect(sphereDispose).toHaveBeenCalledTimes(1);
    expect(ringDispose).toHaveBeenCalledTimes(1);

    // Оптимизированный взрыв Огненного шара (radius 6, scale 1.5): ~90–120 сочных частиц вместо 339.
    const ps = createParticleSystem();
    fireball(ps, at, 1.5, 6);
    expect(ps.live).toBeGreaterThanOrEqual(80);
    expect(ps.live).toBeLessThanOrEqual(125);
    expect(ps.combat?.vfxGroup.children).toHaveLength(3);
    ps.dispose();
  });

  it('bounds invalid particle input and preserves cone reach when the clock accelerates', () => {
    const ps = createParticleSystem();
    const dir = new THREE.Vector3(1, 0, 0);
    const normal = flameCone(ps, at, dir, 9).spec;
    const fast = flameCone(ps, at, dir, 9, 2).spec;
    expect(fast.duration).toBeCloseTo(normal.duration / 2);
    expect(fast.life[0] * fast.speed[0]).toBeCloseTo(normal.life[0] * normal.speed[0]);
    expect(ps.emit({ ...normal, burst: Infinity }, at).alive).toBe(false);
    expect(ps.emit({ ...normal, life: [NaN, 1] }, at).alive).toBe(false);
    ps.update(Infinity, camera, 720);
    ps.update(NaN, camera, 720);
    ps.update(0.05, camera, 720);
    expect(ps.live).toBeGreaterThan(0);
    ps.update(3, camera, 720);
    expect(ps.live).toBe(0);
    ps.dispose();
  });

  it('supports tollBell and missRing cleanly with disposal', () => {
    const fx = new AnimeCombat();
    fx.tollBell(at);
    expect(fx.vfxGroup.children).toHaveLength(4);
    fx.tick(0.65, camera);
    expect(fx.vfxGroup.children).toHaveLength(0);
    fx.missRing(at, '#ffe2a8');
    expect(fx.vfxGroup.children).toHaveLength(1);
    fx.dispose();
    expect(fx.vfxGroup.children).toHaveLength(0);
  });
});

const MOCK_ACTIONS: Record<string, ActionDef> = {
  tollTheDead: {
    id: 'tollTheDead',
    tags: ['spell', 'cantrip', 'harmful'],
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: {
      onSaveFail: [
        {
          e: 'if',
          cond: { p: 'hp', who: 'target', cmp: '<', value: { percent: 100 } },
          // biome-ignore lint/suspicious/noThenProperty: test fixture matching rules Effect schema
          then: [{ e: 'damage', amount: { dice: '1d12' }, type: 'necrotic' }],
          else: [{ e: 'damage', amount: { dice: '1d8' }, type: 'necrotic' }],
        },
      ],
    },
  } as unknown as ActionDef,
  chromaticOrb: {
    id: 'chromaticOrb',
    tags: ['spell', 'attack', 'harmful'],
    targeting: { type: 'creature', range: { ft: 90 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { dice: '3d8' }, type: 'fire' }] },
    variants: (['fire', 'cold', 'lightning', 'acid', 'thunder'] as const).map((type) => ({
      id: type,
      name: type,
      patch: { outcomes: { onHit: [{ e: 'damage', amount: { dice: '3d8' }, type }] } },
    })),
  } as unknown as ActionDef,
  divineSpark: {
    id: 'divineSpark',
    tags: [],
    targeting: { type: 'creature', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: { dice: '1d8' } }] },
    variants: [
      { id: 'heal', name: 'heal', patch: {} },
      {
        id: 'radiant',
        name: 'radiant',
        patch: {
          tags: ['harmful'],
          resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
          outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '1d8' }, type: 'radiant' }], onSaveSuccess: 'half' },
        },
      },
      {
        id: 'necrotic',
        name: 'necrotic',
        patch: {
          tags: ['harmful'],
          resolution: { kind: 'save', ability: 'con', dc: { spellSave: 'self' } },
          outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '1d8' }, type: 'necrotic' }], onSaveSuccess: 'half' },
        },
      },
    ],
  } as unknown as ActionDef,
  fireball: {
    id: 'fireball',
    tags: ['spell', 'harmful'],
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 150 }, size: { ft: 20 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '8d6' }, type: 'fire' }], onSaveSuccess: 'half' },
  } as unknown as ActionDef,
  callLightningBolt: {
    id: 'callLightningBolt',
    tags: ['harmful'],
    targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { ft: 120 }, size: { ft: 5 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '3d10' }, type: 'lightning' }], onSaveSuccess: 'half' },
  } as unknown as ActionDef,
};

describe('Domain 1C VFX, hazards, auras, stealth & onImpact sync', () => {
  it('resolves conditional actionDamageType (tollTheDead), variants (chromaticOrb, divineSpark) and necrotic/thunder projectiles', () => {
    expect(actionDamageType(MOCK_ACTIONS.tollTheDead)).toBe('necrotic');
    expect(projectileFor(actionDamageType(MOCK_ACTIONS.tollTheDead), 'tollTheDead')).toBe('necrotic');

    expect(actionDamageType(MOCK_ACTIONS.chromaticOrb, 'cold')).toBe('cold');
    expect(actionDamageType(MOCK_ACTIONS.chromaticOrb, 'lightning')).toBe('lightning');
    expect(actionDamageType(MOCK_ACTIONS.chromaticOrb, 'thunder')).toBe('thunder');
    expect(projectileFor('thunder', 'chromaticOrb')).toBe('thunder');

    const sparkRad = resolveVariantDef(MOCK_ACTIONS.divineSpark, 'radiant');
    expect(actionDamageType(sparkRad)).toBe('radiant');
    const sparkNec = resolveVariantDef(MOCK_ACTIONS.divineSpark, 'necrotic');
    expect(actionDamageType(sparkNec)).toBe('necrotic');
  });

  it('retires invalid-speed projectiles, flashes and detached surface fades', async () => {
    const parent = new THREE.Group();
    const lights = createLightPool(parent, 1);
    const ps = createParticleSystem();
    const shots = createProjectiles(ps, lights);
    expect(projectileFor('bludgeoning', 'giantApeRock')).toBe('boulder');
    for (const speed of [0, -1, Number.NaN, Infinity]) {
      const done = shots.fire('fireBolt', new THREE.Vector3(), at, { speed });
      shots.update(Number.NaN);
      shots.update(2);
      await done;
      expect(lights.busy).toBe(0);
      lights.flash(at, '#ff4400', 6, 0.2);
      lights.update(speed);
      lights.update(1);
      expect(lights.busy).toBe(0);
    }
    const mats = createMaterialFactory('toon');
    for (const early of [false, true]) {
      const set = createSurfaces({ parent, mats, lights, particles: ps, onMesh: () => {} });
      const h = { id: 'bad', hazard: 'grease', radius: NaN, center: { x: Infinity, y: 0, z: 0 } } as HazardInstance;
      set.create(h);
      const mesh = parent.children.at(-1) as THREE.Mesh;
      expect(mesh.scale.x).toBeGreaterThan(0);
      expect(mesh.position.x).toBe(0);
      const dispose = vi.spyOn(mesh.geometry, 'dispose');
      set.update(1, 1);
      const end = set.remove(h);
      if (early) set.dispose();
      else set.update(2, 1);
      expect(mesh.parent).toBeNull();
      await end;
      set.dispose();
      expect(dispose).toHaveBeenCalledOnce();
    }
    shots.dispose();
    mats.dispose();
    ps.dispose();
  });

  it('renders voidHunger as a dedicated abyss zone and fogCloud as a volumetric ~1.8-2.2m cloud', () => {
    expect(hazardVisual('voidHunger')).not.toBe(DEFAULT_HAZARD_VISUAL);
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

    const voidH = {
      id: 'h1',
      hazard: 'voidHunger',
      center: { x: 5, y: 0, z: 5 },
      radius: 6,
    } as HazardInstance;
    surf.create(voidH);
    const voidObj = parent.getObjectByName('vfx:voidHunger');
    expect(voidObj).toBeInstanceOf(THREE.Group);
    expect(voidObj?.children.length).toBeGreaterThanOrEqual(3);

    const fogH = {
      id: 'h2',
      hazard: 'fog',
      center: { x: 10, y: 0, z: 10 },
      radius: 6,
    } as HazardInstance;
    surf.create(fogH);
    const fogObj = parent.getObjectByName('vfx:fog') as THREE.InstancedMesh;
    expect(fogObj).toBeInstanceOf(THREE.InstancedMesh);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    let maxTop = 0;
    for (let i = 0; i < fogObj.count; i++) {
      fogObj.getMatrixAt(i, m);
      m.decompose(pos, quat, scale);
      maxTop = Math.max(maxTop, pos.y + scale.y);
    }
    expect(maxTop).toBeGreaterThan(1.7);

    surf.dispose();
    mats.dispose();
    ps.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('expands spiritGuardians halo near emanation zone and emits hidden stealth aura', () => {
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const root = new THREE.Group();
    auras.add('e1:sg', 'spiritGuardians', root, 1.8);
    const halo = root.getObjectByName('vfx:spiritGuardians') as THREE.Mesh;
    expect(halo).toBeInstanceOf(THREE.Mesh);
    halo.geometry.computeBoundingBox();
    expect(halo.geometry.boundingBox?.max.x).toBeGreaterThan(3.8);

    const before = ps.live;
    auras.add('e1:hid', 'hidden', root, 1.8);
    ps.update(0.5, camera, 720);
    expect(ps.live).toBeGreaterThan(before);

    auras.clear();
    ps.dispose();
  });

  it('applies per-entity stealth visuals for hidden and invisible without mutating shared materials', () => {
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

    const actor = state.entities[aId] as Creature;
    expect(chars.syncEntities(structuredClone(state))).toBe(false);
    actor.pos.x += 1;
    expect(chars.syncEntities(state)).toBe(true);
    expect(chars.syncEntities(state)).toBe(false);
    // Make A hidden while B stays normal — shared material on B must remain untouched.
    (state.entities[aId] as Creature).statuses = [{ id: 's1', statusId: 'hidden', remainingRounds: 10 }] as never;
    chars.update(0.016, state);
    expect(meshA.material).not.toBe(sharedMat);
    expect((meshA.material as THREE.MeshToonMaterial).transparent).toBe(true);
    expect((meshA.material as THREE.MeshToonMaterial).opacity).toBeLessThan(0.7);
    expect(viewA.model.scale.y).toBeLessThan(1);
    expect(meshB.material).toBe(sharedMat);
    expect(sharedMat.transparent).toBe(false);

    // Switch A to invisible: even lower opacity and shadows off.
    (state.entities[aId] as Creature).statuses = [{ id: 's2', statusId: 'invisible', remainingRounds: 10 }] as never;
    chars.update(0.016, state);
    expect((meshA.material as THREE.MeshToonMaterial).opacity).toBeLessThan(0.4);
    expect(meshA.castShadow).toBe(false);

    const ghost = meshA.material as THREE.Material;
    const dispose = vi.spyOn(ghost, 'dispose');
    // Remove stealth: original material, scale, and castShadow restored.
    (state.entities[aId] as Creature).statuses = [];
    chars.update(0.016, state);
    expect(meshA.material).toBe(sharedMat);
    expect(meshA.castShadow).toBe(true);
    expect(viewA.model.scale.y).toBeCloseTo(1, 5);
    actor.statuses = [{ id: 's3', statusId: 'invisible', remainingRounds: 3 }] as never;
    expect(chars.syncEntities(state)).toBe(true);
    chars.update(0.016, state);
    expect(meshA.material).toBe(ghost);
    expect(dispose).not.toHaveBeenCalled();
    chars.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    auras.clear();
    ps.dispose();
    sharedMat.dispose();
  });

  it('synchronizes onImpact with projectile arrival, perpendicular misses, fireball flight, callLightningBolt, tollTheDead, chromaticOrb & divineSpark', async () => {
    const baseSession = createMockSession('combat');
    const session = {
      ...baseSession,
      content: {
        ...baseSession.content,
        actions: { ...baseSession.content.actions, ...MOCK_ACTIONS },
      },
    } as typeof baseSession;
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const playedAnims: Array<{ who: string; state: string }> = [];
    const fired: Array<{ kind: string; from: THREE.Vector3; to: THREE.Vector3 }> = [];
    const callLog: string[] = [];
    const impacts: GameEvent[][] = [];
    let releaseProj!: () => void;

    const makeChar = (id: string) =>
      ({
        id,
        root: new THREE.Group(),
        height: 1.7,
        equipment: { hasRanged: true, rangedKind: 'shortbow', wield: vi.fn() },
        animator: {
          baseState: 'idle',
          has: () => true,
          setBase: vi.fn(),
          play: (state: string) => {
            playedAnims.push({ who: id, state });
            return { impact: Promise.resolve(), done: Promise.resolve() };
          },
        },
      }) as unknown as CharacterView;

    const chars = new Map([
      ['caster', makeChar('caster')],
      ['target', makeChar('target')],
    ]);
    const pts: Record<string, THREE.Vector3> = {
      caster: new THREE.Vector3(0, 1, 0),
      target: new THREE.Vector3(10, 1, 0),
    };

    const api: PresentApi = {
      session,
      character: (id) => chars.get(id),
      prop: () => undefined,
      particles: ps,
      projectiles: {
        group: new THREE.Group(),
        fire: vi.fn((kind: string, from: THREE.Vector3, to: THREE.Vector3) => {
          fired.push({ kind, from: from.clone(), to: to.clone() });
          callLog.push(`fire:${kind}`);
          if (kind === 'frost') {
            return new Promise<void>((r) => {
              releaseProj = r;
            });
          }
          return Promise.resolve();
        }),
        update: vi.fn(),
        dispose: vi.fn(),
      } as never,
      auras,
      surfaces: { create: vi.fn(), change: vi.fn(), remove: vi.fn(async () => {}) },
      faceToward: vi.fn(),
      point: (id, where) => {
        const base = pts[id];
        if (!base) return null;
        return where === 'feet' ? new THREE.Vector3(base.x, 0, base.z) : base.clone();
      },
      setVisible: vi.fn(),
      refreshEquipment: vi.fn(),
      shake: vi.fn(),
      flash: vi.fn(),
      wait: () => Promise.resolve(),
      focus: vi.fn(),
    };

    const presenter = createPresenter(
      api,
      {},
      {
        followTurns: false,
        speed: 10,
        onImpact: (evs) => {
          callLog.push(`impact:${evs.map((e) => e.t).join(',')}`);
          impacts.push(evs);
        },
      },
    );

    // 1. Chromatic Orb (cold) MISS: must fire 'frost' along perpendicular offset and NOT call onImpact until arrival!
    const missBatch = [
      {
        seq: 1,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'chromaticOrb',
        variant: 'cold',
        targets: { entities: ['target'] },
        slotLevel: 1,
      },
      {
        seq: 2,
        t: 'roll',
        roll: { kind: 'attack', who: 'caster', against: 'target', outcome: 'failure' },
      },
    ] as unknown as GameEvent[];

    const missDone = presenter.present(missBatch);
    await new Promise((r) => setTimeout(r, 15));
    expect(fired[0]?.kind).toBe('frost');
    // Perpendicular offset along Z (since dir is +X): |z| > 0.5!
    expect(Math.abs(fired[0]?.to.z ?? 0)).toBeGreaterThan(0.5);
    expect(impacts).toHaveLength(0); // Not impacted before projectile arrives!
    releaseProj();
    await missDone;
    expect(impacts).toHaveLength(1);
    expect(impacts[0]?.[0]?.t).toBe('roll');
    expect(playedAnims.some((a) => a.who === 'target' && a.state === 'dodge')).toBe(true);

    // 2. Fireball + combatEnded: flies 'fireBolt' before explosion & impact, and combatEnded impacts last.
    callLog.length = 0;
    fired.length = 0;
    await presenter.present([
      {
        seq: 10,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'fireball',
        targets: { point: { x: 10, y: 0, z: 0 } },
        slotLevel: 3,
      },
      { seq: 11, t: 'roll', roll: { kind: 'save', who: 'target', ability: 'dex', outcome: 'failure' } },
      { seq: 12, t: 'damage', target: 'target', source: 'caster', amount: 24, type: 'fire', crit: false, parts: [] },
      { seq: 13, t: 'life', who: 'target', state: 'dead' },
      { seq: 14, t: 'combatEnded', result: 'victory' },
    ] as unknown as GameEvent[]);
    expect(fired.some((f) => f.kind === 'fireBolt')).toBe(true);
    const fireIdx = callLog.indexOf('fire:fireBolt');
    const dmgImpactIdx = callLog.findIndex((s) => s.includes('damage'));
    const endImpactIdx = callLog.indexOf('impact:combatEnded');
    expect(fireIdx).toBeGreaterThanOrEqual(0);
    expect(dmgImpactIdx).toBeGreaterThan(fireIdx);
    expect(endImpactIdx).toBeGreaterThan(dmgImpactIdx);

    // 3. Toll the Dead with successful save (0 damage): fires 'necrotic' (not fireBolt), triggers tollBell & dodge.
    fired.length = 0;
    playedAnims.length = 0;
    const tollSpy = vi.spyOn(ps.combat as AnimeCombat, 'tollBell');
    await presenter.present([
      {
        seq: 20,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'tollTheDead',
        targets: { entities: ['target'] },
      },
      { seq: 21, t: 'roll', roll: { kind: 'save', who: 'target', ability: 'wis', outcome: 'success' } },
    ] as unknown as GameEvent[]);
    expect(fired[0]?.kind).toBe('necrotic');
    expect(tollSpy).toHaveBeenCalledOnce();
    expect(playedAnims.some((a) => a.who === 'target' && a.state === 'dodge')).toBe(true);

    // 4. callLightningBolt triggers fx.callLightning!
    const boltSpy = vi.spyOn(ps.combat as AnimeCombat, 'callLightning');
    await presenter.present([
      {
        seq: 30,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'callLightningBolt',
        targets: { point: { x: 8, y: 0, z: 2 } },
      },
    ] as unknown as GameEvent[]);
    expect(boltSpy).toHaveBeenCalledOnce();

    // 5. divineSpark with radiant variant fires radiant projectile (NOT healBurst)!
    fired.length = 0;
    const haloSpy = vi.spyOn(ps.combat as AnimeCombat, 'halo');
    await presenter.present([
      {
        seq: 40,
        t: 'actionDeclared',
        actor: 'caster',
        action: 'divineSpark',
        variant: 'radiant',
        targets: { entities: ['target'] },
      },
      { seq: 41, t: 'roll', roll: { kind: 'save', who: 'target', ability: 'con', outcome: 'failure' } },
      { seq: 42, t: 'damage', target: 'target', source: 'caster', amount: 9, type: 'radiant', crit: false, parts: [] },
    ] as unknown as GameEvent[]);
    expect(fired[0]?.kind).toBe('radiant');
    expect(haloSpy).not.toHaveBeenCalled();

    const fx = ps.combat as AnimeCombat;
    const shield = vi.spyOn(fx, 'shield');
    const ward = vi.spyOn(fx, 'wardDeflect');
    const crit = vi.spyOn(fx, 'crit');
    api.hitStop = vi.fn();
    playedAnims.length = 0;
    impacts.length = 0;
    const save = { id: 'save-final', kind: 'save', who: 'target' };
    const blast = [
      { seq: 43, t: 'actionDeclared', actor: 'caster', action: 'searingBurst', targets: {} },
      { seq: 44, t: 'roll', roll: { ...save, outcome: 'success' } },
      { seq: 45, t: 'roll', roll: { ...save, outcome: 'failure' } },
      {
        seq: 46,
        t: 'damage',
        target: 'target',
        source: 'caster',
        type: 'fire',
        amount: 0,
        crit: true,
        resisted: 'immune',
      },
    ] as unknown as GameEvent[];
    await presenter.present(blast);
    expect(shield).toHaveBeenCalledOnce();
    expect(crit).not.toHaveBeenCalled();
    expect(api.hitStop).not.toHaveBeenCalled();
    expect(playedAnims.some((a) => a.who === 'target')).toBe(false);
    expect(impacts.flat()).toEqual(blast.slice(2));
    await presenter.present([blast[0], { ...blast[3], resisted: 'resist', amount: 8, crit: false }] as GameEvent[]);
    expect(ward).toHaveBeenCalledOnce();
    await presenter.present([{ ...blast[3], resisted: 'vulnerable', amount: 9, crit: false }] as GameEvent[]);
    expect(api.hitStop).toHaveBeenCalledOnce();
    playedAnims.length = 0;
    await presenter.present([blast[0], blast[1], blast[3]] as GameEvent[]);
    expect(playedAnims.some((a) => a.who === 'target')).toBe(false);
    const target = chars.get('target');
    expect.assert(target);
    let finishDeath!: () => void;
    const done = new Promise<void>((resolve) => {
      finishDeath = resolve;
    });
    vi.spyOn(target.animator, 'play').mockReturnValue({ impact: Promise.resolve(), done });
    const landed = new Promise<void>((resolve) => {
      vi.spyOn(fx, 'fallMark').mockImplementationOnce(() => resolve());
    });
    callLog.length = 0;
    const ending = presenter.present([
      { seq: 51, t: 'life', state: 'dead', who: 'target' },
      { seq: 52, t: 'combatEnded', result: 'victory' },
    ] as GameEvent[]);
    await landed;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(callLog).not.toContain('impact:combatEnded');
    finishDeath();
    await ending;
    expect(callLog.at(-1)).toBe('impact:combatEnded');
    auras.clear();
    ps.dispose();
  });

  it('setNpcSpeed (1x vs 2x) accelerates waits, projectile speed, clip timeScale and moving dt for both AI and player', async () => {
    const baseSession = createMockSession('combat');
    const base = structuredClone(baseSession.getState());
    const entities = Object.values(base.entities);
    const playerEntity = { ...structuredClone(entities[0] as Creature), id: 'hero_p', controller: 'player' as const };
    const aiEntity = { ...structuredClone(entities[0] as Creature), id: 'enemy_ai', controller: 'ai' as const };
    const state = { ...base, entities: { [playerEntity.id]: playerEntity, [aiEntity.id]: aiEntity } };

    const session = {
      ...baseSession,
      getState: () => state,
      content: {
        ...baseSession.content,
        actions: { ...baseSession.content.actions, ...MOCK_ACTIONS },
      },
    } as typeof baseSession;

    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const waitLog: number[] = [];
    const playCalls: Array<{ who: string; state: string; opts: unknown }> = [];
    const fireCalls: Array<{ kind: string; speed?: number }> = [];

    const makeChar = (id: string) =>
      ({
        id,
        root: new THREE.Group(),
        height: 1.7,
        equipment: { hasRanged: false, wield: vi.fn() },
        animator: {
          baseState: 'idle',
          has: () => true,
          setBase: vi.fn(),
          play: (st: string, opts?: unknown) => {
            playCalls.push({ who: id, state: st, opts });
            return { impact: Promise.resolve(), done: Promise.resolve() };
          },
        },
      }) as unknown as CharacterView;

    const chars = new Map([
      ['hero_p', makeChar('hero_p')],
      ['enemy_ai', makeChar('enemy_ai')],
    ]);

    const api: PresentApi = {
      session,
      character: (id) => chars.get(id),
      prop: () => undefined,
      particles: ps,
      projectiles: {
        group: new THREE.Group(),
        fire: vi.fn((kind: string, _from: THREE.Vector3, _to: THREE.Vector3, opts?: { speed?: number }) => {
          fireCalls.push({ kind, ...(opts?.speed !== undefined ? { speed: opts.speed } : {}) });
          return Promise.resolve();
        }),
        update: vi.fn(),
        dispose: vi.fn(),
      } as never,
      auras,
      surfaces: { create: vi.fn(), change: vi.fn(), remove: vi.fn(async () => {}) },
      faceToward: vi.fn(),
      point: (id, where) => {
        const x = id === 'hero_p' ? 0 : 8;
        return new THREE.Vector3(x, where === 'feet' ? 0 : 1, 0);
      },
      setVisible: vi.fn(),
      refreshEquipment: vi.fn(),
      shake: vi.fn(),
      flash: vi.fn(),
      wait: (ms) => {
        waitLog.push(ms);
        return Promise.resolve();
      },
      focus: vi.fn(),
    };

    let npcSpeed: 1 | 1.5 | 2 = 1;
    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1, getNpcSpeed: () => npcSpeed });

    const makeCast = (actor: string, target: string) =>
      [
        {
          seq: 1,
          t: 'actionDeclared',
          actor,
          action: 'chromaticOrb',
          variant: 'fire',
          targets: { entities: [target] },
          slotLevel: 1,
        },
        { seq: 2, t: 'roll', roll: { kind: 'attack', who: actor, against: target, outcome: 'success' } },
        { seq: 3, t: 'damage', target, source: actor, amount: 10, type: 'fire', crit: false, parts: [] },
      ] as unknown as GameEvent[];

    // 1. AI at 1x
    npcSpeed = 1;
    waitLog.length = 0;
    playCalls.length = 0;
    fireCalls.length = 0;
    await presenter.present(makeCast('enemy_ai', 'hero_p'));
    const aiWait1x = waitLog.reduce((a, b) => a + b, 0);
    expect(aiWait1x).toBeGreaterThan(200);
    expect(fireCalls[0]?.speed).toBeUndefined();
    expect((playCalls[0]?.opts as { timeScale?: number })?.timeScale).toBeUndefined();

    // 2. AI at 2x: waits halved, projectile speed doubled, clip timeScale = 2
    npcSpeed = 2;
    waitLog.length = 0;
    playCalls.length = 0;
    fireCalls.length = 0;
    await presenter.present(makeCast('enemy_ai', 'hero_p'));
    const aiWait2x = waitLog.reduce((a, b) => a + b, 0);
    expect(aiWait2x).toBeCloseTo(aiWait1x / 2, 3);
    expect(fireCalls[0]?.speed).toBeCloseTo(36, 3); // fireBolt base 18 * 2
    expect((playCalls[0]?.opts as { timeScale?: number })?.timeScale).toBe(2);

    // 3. Player at 2x: also accelerated symmetrically (waits halved, projectile doubled, timeScale = 2)
    waitLog.length = 0;
    playCalls.length = 0;
    fireCalls.length = 0;
    await presenter.present(makeCast('hero_p', 'enemy_ai'));
    const playerWaitAt2x = waitLog.reduce((a, b) => a + b, 0);
    expect(playerWaitAt2x).toBeCloseTo(aiWait1x / 2, 3);
    expect(fireCalls[0]?.speed).toBeCloseTo(36, 3);
    expect((playCalls[0]?.opts as { timeScale?: number })?.timeScale).toBe(2);

    // 4. characters.update scales dt * npcSpeed for both moving player and moving AI
    const playerUpdate = vi.fn();
    const aiUpdate = vi.fn();
    const mockLiveSession = {
      ...session,
      live: {
        ...session.live,
        speed: 4.5,
        get: () => ({ pos: { x: 1, y: 0, z: 1 }, facing: 0, moving: true, kind: 'walk' as const, progress: 0.5 }),
      },
      presentation: { ...session.presentation, queued: () => [] },
    } as typeof session;
    const set = createCharacterSet({
      session: mockLiveSession,
      parent: new THREE.Group(),
      auras,
      getNpcSpeed: () => 2,
      create: (c) =>
        ({
          id: c.id,
          key: c.id,
          def: { radius: 0.4 } as never,
          root: new THREE.Group(),
          model: new THREE.Group(),
          animator: {
            state: 'idle',
            baseState: 'idle',
            busy: false,
            locomotionScale: 1,
            has: () => true,
            setBase: vi.fn(),
            setLocomotionScale: vi.fn(),
            play: vi.fn(() => ({ impact: Promise.resolve(), done: Promise.resolve() })),
            update: c.id === 'hero_p' ? playerUpdate : aiUpdate,
            dispose: vi.fn(),
          },
          equipment: null,
          collider: new THREE.Group(),
          meshes: [],
          height: 1.7,
          dispose: vi.fn(),
        }) as unknown as CharacterView,
      presenting: () => false,
    });
    set.snap(state);
    playerUpdate.mockClear();
    aiUpdate.mockClear();
    set.update(0.05, state);
    expect(playerUpdate).toHaveBeenCalledWith(0.1);
    expect(aiUpdate).toHaveBeenCalledWith(0.1);
    const ai = set.get('enemy_ai');
    expect.assert(ai);
    Object.assign(ai.animator, { busy: true });
    set.update(0.05, state);
    expect(aiUpdate).toHaveBeenLastCalledWith(0.05);

    set.dispose();
    auras.clear();
    ps.dispose();
  });

  it('plays VFX for wildShape statusApplied/Removed, moveMoonbeam, revertWildShape, spiritualWeaponStrike, beastBite/direBite & spawn:spawn/despawn', async () => {
    const session = createMockSession('combat');
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const syncEntities = vi.fn();
    const setVisible = vi.fn();
    const played: string[] = [];

    const makeChar = (id: string, key = id) =>
      ({
        id,
        key,
        root: new THREE.Group(),
        height: 1.7,
        equipment: null,
        animator: {
          baseState: 'idle',
          has: () => true,
          setBase: vi.fn(),
          play: (s: string) => {
            played.push(`${id}:${s}`);
            return { impact: Promise.resolve(), done: Promise.resolve() };
          },
        },
      }) as unknown as CharacterView;

    const chars = new Map([
      ['druid', makeChar('druid')],
      ['sw1', makeChar('sw1', 'spiritual-weapon')],
      ['foe', makeChar('foe')],
    ]);

    const api: PresentApi = {
      session,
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
      surfaces: { create: vi.fn(), change: vi.fn(), remove: vi.fn(async () => {}) },
      faceToward: vi.fn(),
      point: (id, where) => new THREE.Vector3(id === 'foe' ? 4 : 1, where === 'feet' ? 0 : 1, 0),
      setVisible,
      syncEntities,
      refreshEquipment: vi.fn(),
      shake: vi.fn(),
      flash: vi.fn(),
      wait: () => Promise.resolve(),
      focus: vi.fn(),
    };

    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1 });
    const fx = ps.combat as AnimeCombat;
    const wildSpy = vi.spyOn(fx, 'wildShapeBurst');
    const moonSpy = vi.spyOn(fx, 'moonbeam');
    const slashSpy = vi.spyOn(fx, 'slash');

    // statusApplied & statusRemoved wildShape
    await presenter.present([
      { seq: 1, t: 'statusApplied', target: 'druid', statusId: 'wildShape', instanceId: 'ws1' },
      { seq: 2, t: 'statusRemoved', target: 'druid', statusId: 'wildShape', instanceId: 'ws1' },
    ] as unknown as GameEvent[]);
    expect(wildSpy).toHaveBeenCalledTimes(2);
    expect(syncEntities).toHaveBeenCalledTimes(2);

    // revertWildShape (without statusRemoved in group)
    await presenter.present([
      { seq: 3, t: 'actionDeclared', actor: 'druid', action: 'revertWildShape', targets: {} },
    ] as unknown as GameEvent[]);
    expect(wildSpy).toHaveBeenCalledTimes(3);

    // moveMoonbeam
    await presenter.present([
      { seq: 4, t: 'actionDeclared', actor: 'druid', action: 'moveMoonbeam', targets: { point: { x: 5, y: 0, z: 3 } } },
    ] as unknown as GameEvent[]);
    expect(moonSpy).toHaveBeenCalledOnce();

    // spiritualWeaponStrike
    vi.mocked(api.flash).mockClear();
    await presenter.present([
      { seq: 5, t: 'actionDeclared', actor: 'sw1', action: 'spiritualWeaponStrike', targets: { entities: ['foe'] } },
      { seq: 6, t: 'roll', roll: { kind: 'attack', who: 'sw1', against: 'foe', outcome: 'success' } },
      { seq: 7, t: 'damage', target: 'foe', source: 'sw1', amount: 9, type: 'force', crit: false, parts: [] },
    ] as unknown as GameEvent[]);
    expect(slashSpy).toHaveBeenCalledWith(expect.any(THREE.Vector3), 'radiant');
    expect(played).toContain('sw1:attack_melee');
    expect(api.flash).toHaveBeenCalledOnce();

    // direBite
    slashSpy.mockClear();
    await presenter.present([
      { seq: 8, t: 'actionDeclared', actor: 'druid', action: 'direBite', targets: { entities: ['foe'] } },
      { seq: 9, t: 'roll', roll: { kind: 'attack', who: 'druid', against: 'foe', outcome: 'success' } },
      { seq: 10, t: 'damage', target: 'foe', source: 'druid', amount: 11, type: 'piercing', crit: false, parts: [] },
    ] as unknown as GameEvent[]);
    expect(slashSpy).toHaveBeenCalledWith(expect.any(THREE.Vector3), 'slashing', 1);
    expect(played).toContain('druid:attack_melee');

    slashSpy.mockClear();
    await presenter.present([
      { t: 'actionDeclared', actor: 'druid', action: 'direWolfBite', targets: { entities: ['foe'] } },
      { t: 'roll', roll: { kind: 'attack', who: 'druid', against: 'foe', outcome: 'success' } },
      { t: 'damage', target: 'foe', source: 'druid', amount: 8, type: 'piercing', crit: false, parts: [] },
    ] as unknown as GameEvent[]);
    expect(slashSpy).toHaveBeenCalledWith(expect.any(THREE.Vector3), 'slashing', 1);

    // spawn:spawn & spawn:despawn flags
    syncEntities.mockClear();
    await presenter.present([
      { seq: 11, t: 'flag', key: 'spawn:spawn:sw1', value: true },
      { seq: 12, t: 'flag', key: 'spawn:despawn:sw1', value: true },
    ] as unknown as GameEvent[]);
    expect(syncEntities).toHaveBeenCalledTimes(2);
    expect(setVisible).toHaveBeenCalledWith('sw1', true);
    expect(setVisible).toHaveBeenCalledWith('sw1', false);

    auras.clear();
    ps.dispose();
  });
});
