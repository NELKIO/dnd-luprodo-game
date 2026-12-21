import { createMockSession } from '@luprodo/game';
import type { ActionDef, Creature, GameEvent, GameState, HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterSet } from '../src/characters';
import type { CharacterView } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { actionDamageType, createPresenter, type PresentApi, projectileFor, resolveVariantDef } from '../src/present';
import { createSurfaces, DEFAULT_HAZARD_VISUAL, hazardVisual } from '../src/surfaces';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { fireball } from '../src/vfx/fire';
import { spellSurfaces } from '../src/vfx/hazards';
import { healBurst } from '../src/vfx/heal';
import { createParticleSystem } from '../src/vfx/particles';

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

    // Remove stealth: original material, scale, and castShadow restored.
    (state.entities[aId] as Creature).statuses = [];
    chars.update(0.016, state);
    expect(meshA.material).toBe(sharedMat);
    expect(meshA.castShadow).toBe(true);
    expect(viewA.model.scale.y).toBeCloseTo(1, 5);

    chars.dispose();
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

    auras.clear();
    ps.dispose();
  });
});
