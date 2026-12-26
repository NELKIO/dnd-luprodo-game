import { createMockSession, createSession } from '@luprodo/game';
import type { Creature, GameEvent, GameState, HazardInstance } from '@luprodo/rules';
import { toMeters } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createCharacterSet } from '../src/characters';
import type { CharacterView } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { actionAnimation, createPresenter, type PresentApi } from '../src/present';
import { createSurfaces, DEFAULT_HAZARD_VISUAL, hazardVisual } from '../src/surfaces';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { spellSurfaces } from '../src/vfx/hazards';
import { HIGH_HAZARDS } from '../src/vfx/highHazards';
import { HIGH_SPELLS } from '../src/vfx/highSpells';
import { createParticleSystem } from '../src/vfx/particles';
import { WAVE2D_HAZARDS, wave2dHazard } from '../src/vfx/wave2dHazards';
import { paintWave2dSpell, WAVE2D_SPELLS } from '../src/vfx/wave2dSpells';

const camera = new THREE.PerspectiveCamera();
const from = new THREE.Vector3(0, 1.1, 0);
const p0 = new THREE.Vector3(7, 1.1, 0);
const p1 = new THREE.Vector3(10, 1.1, 3);
const p2 = new THREE.Vector3(11, 1.1, -3);
const p3 = new THREE.Vector3(6, 1.1, 4);

const ALL_EIGHTH_IDS = [
  'powerWordStun',
  'antimagicField',
  'holyAura',
  'mindBlank',
  'dominateMonster',
  'sunburst',
  'befuddlement',
  'maze',
  'incendiaryCloud',
  'earthquake',
  'maddeningDarkness',
  'horridWilting',
] as const;

function assertFiniteObject(root: THREE.Object3D, label: string) {
  root.traverse((o) => {
    expect(Number.isFinite(o.position.x), `${label}:pos.x`).toBe(true);
    expect(Number.isFinite(o.position.y), `${label}:pos.y`).toBe(true);
    expect(Number.isFinite(o.position.z), `${label}:pos.z`).toBe(true);
    expect(Number.isFinite(o.scale.x), `${label}:scale.x`).toBe(true);
    expect(Number.isFinite(o.scale.y), `${label}:scale.y`).toBe(true);
    expect(Number.isFinite(o.scale.z), `${label}:scale.z`).toBe(true);
    expect(Number.isFinite(o.rotation.x), `${label}:rot.x`).toBe(true);
    expect(Number.isFinite(o.rotation.y), `${label}:rot.y`).toBe(true);
    expect(Number.isFinite(o.rotation.z), `${label}:rot.z`).toBe(true);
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

describe('Wave 2D WAVE2D_SPELLS VIII-circle 3D VFX, speed scaling & NaN safety', () => {
  it('registers all 12 VIII-circle spells inside WAVE2D_SPELLS and HIGH_SPELLS matching core-srd521 content', () => {
    const session = createSession({ autoAi: false });
    const contentEighth = Object.values(session.content.actions)
      .filter((a) => a.spell?.level === 8)
      .map((a) => a.id);
    for (const id of ALL_EIGHTH_IDS) {
      expect(WAVE2D_SPELLS.has(id), id).toBe(true);
      expect(HIGH_SPELLS.has(id), id).toBe(true);
    }
    for (const id of contentEighth) {
      expect(WAVE2D_SPELLS.has(id), `content:${id}`).toBe(true);
      expect(HIGH_SPELLS.has(id), `high:${id}`).toBe(true);
    }
    expect(WAVE2D_SPELLS.size).toBe(ALL_EIGHTH_IDS.length);
    session.dispose();
  });

  it('renders, animates, and disposes every spell in WAVE2D_SPELLS cleanly with finite geometry', () => {
    const fx = new AnimeCombat();
    for (const action of WAVE2D_SPELLS) {
      const radius =
        action === 'sunburst' || action === 'maddeningDarkness'
          ? toMeters({ ft: 60 })
          : action === 'earthquake'
            ? toMeters({ ft: 40 })
            : action === 'holyAura' || action === 'horridWilting'
              ? toMeters({ ft: 30 })
              : action === 'incendiaryCloud'
                ? toMeters({ ft: 20 })
                : toMeters({ ft: 10 });
      fx.highSpell({ action, from, at: p0, targets: [p0, p1, p2], radius, speed: 1 });
      expect(fx.vfxGroup.children.length, action).toBeGreaterThan(0);
      assertFiniteObject(fx.vfxGroup, action);
      fx.tick(0.25, camera);
      assertFiniteObject(fx.vfxGroup, `${action}:mid`);
      fx.tick(2.0, camera);
      expect(fx.vfxGroup.children.length, `${action} expired`).toBe(0);
    }
    fx.dispose();
  });

  it('builds distinctive, differentiated signatures across all 12 VIII-circle spells', () => {
    const fx = new AnimeCombat();
    const countNormal = () =>
      fx.vfxGroup.children.filter(
        (c) =>
          (c as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material?.blending === THREE.NormalBlending,
      ).length;

    // Sunburst: blinding pillar + dual shock domes + flares + halo + target flashes
    fx.highSpell({ action: 'sunburst', from, at: p0, targets: [p0, p1, p2], radius: 18 });
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(10);
    assertFiniteObject(fx.vfxGroup, 'sunburst');
    fx.tick(2, camera);

    // Incendiary Cloud: soot smoke (NormalBlending) + roaring inner fire & embers (AdditiveBlending)
    fx.highSpell({ action: 'incendiaryCloud', from, at: p0, radius: 6 });
    expect(countNormal()).toBeGreaterThanOrEqual(1);
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(5);
    fx.tick(2, camera);

    // Earthquake: dark canyon fissures + erupting basalt slabs + ochre dust (3 NormalBlending layers)
    fx.highSpell({ action: 'earthquake', from, at: p0, radius: 12 });
    expect(countNormal()).toBeGreaterThanOrEqual(3);
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(6);
    fx.tick(2, camera);

    // Maddening Darkness: pitch-black void dome (NormalBlending) + psychic arcs + eyes
    fx.highSpell({ action: 'maddeningDarkness', from, at: p0, radius: 18 });
    expect(countNormal()).toBeGreaterThanOrEqual(1);
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(5);
    fx.tick(2, camera);

    // Antimagic Field: cool-void null hemisphere (NormalBlending) + meridians
    fx.highSpell({ action: 'antimagicField', from, at: from, radius: 3 });
    expect(countNormal()).toBeGreaterThanOrEqual(1);
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(4);
    fx.tick(2, camera);

    // Horrid Wilting: parched desiccation cube + bone-ash cloud (2 NormalBlending layers) + per-target drains
    fx.highSpell({ action: 'horridWilting', from, at: p0, targets: [p0, p1, p2], radius: 9 });
    expect(countNormal()).toBeGreaterThanOrEqual(2);
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(6);
    fx.tick(2, camera);

    // Holy Aura: massive golden cathedral halo + rays + crown
    fx.highSpell({ action: 'holyAura', from, at: from, radius: 9 });
    expect(fx.vfxGroup.children.length).toBeGreaterThanOrEqual(4);
    fx.tick(2, camera);

    // Maze banish vs return produce distinct durations
    const banishDurs: number[] = [];
    const returnDurs: number[] = [];
    paintWave2dSpell({ action: 'maze', from, at: p0, radius: 2.4 }, (_at, geo, sec) => {
      banishDurs.push(sec);
      geo.dispose();
      return new THREE.MeshBasicMaterial();
    });
    paintWave2dSpell({ action: 'maze', from, at: p0, radius: 2.4, variant: 'return' }, (_at, geo, sec) => {
      returnDurs.push(sec);
      geo.dispose();
      return new THREE.MeshBasicMaterial();
    });
    expect(banishDurs.length).toBeGreaterThanOrEqual(5);
    expect(returnDurs.length).toBe(banishDurs.length);
    expect(returnDurs[0]).not.toBeCloseTo(banishDurs[0] as number, 2);

    // Every spell produces a distinct total vertex signature
    const signatures = new Set<string>();
    for (const action of WAVE2D_SPELLS) {
      let verts = 0;
      let layers = 0;
      paintWave2dSpell({ action, from, at: p0, targets: [p0, p1], radius: 9 }, (_at, geo) => {
        verts += geo.getAttribute('position').count;
        layers++;
        geo.dispose();
        return new THREE.MeshBasicMaterial();
      });
      signatures.add(`${layers}:${verts}`);
    }
    expect(signatures.size).toBe(WAVE2D_SPELLS.size);

    fx.dispose();
  });

  it('scales effect durations inversely for 1.5x and 2x speeds across all 12 Wave 2D spells', () => {
    for (const action of WAVE2D_SPELLS) {
      const durations: Record<number, number[]> = { 1: [], 1.5: [], 2: [] };
      for (const speed of [1, 1.5, 2] as const) {
        paintWave2dSpell({ action, from, at: p0, targets: [p0, p1], radius: 6, speed }, (_at, geo, seconds) => {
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
    fx.highSpell({ action: 'sunburst', from: bad, at: p0 });
    fx.highSpell({ action: 'earthquake', from, at: bad });
    fx.highSpell({ action: 'maze', from: bad, at: bad });
    expect(fx.vfxGroup.children).toHaveLength(0);

    for (const action of WAVE2D_SPELLS) {
      fx.highSpell({
        action,
        from: p0,
        at: p0.clone(),
        targets: [bad, p3],
        radius: Number.NaN,
        speed: Number.NaN,
      });
    }
    expect(fx.vfxGroup.children.length).toBeGreaterThan(0);
    assertFiniteObject(fx.vfxGroup, 'wave2d:nan-guards');

    fx.tick(Number.NaN, camera);
    fx.tick(-1, camera);
    expect(fx.vfxGroup.children.length).toBeGreaterThan(0);
    fx.tick(Number.POSITIVE_INFINITY, camera);
    expect(fx.vfxGroup.children).toHaveLength(0);
    fx.dispose();
  });
});

describe('Wave 2D WAVE2D_HAZARDS persistent 3D zones', () => {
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

  it.each([...WAVE2D_HAZARDS])(
    'registers, builds, updates, moves, and disposes %s cleanly with finite transforms and zero leaks',
    async (hazard) => {
      expect(HIGH_HAZARDS.has(hazard)).toBe(true);
      expect(hazardVisual(hazard)).not.toBe(DEFAULT_HAZARD_VISUAL);
      const { parent, ps, mats, surf } = makeSurfaces();
      const radius =
        hazard === 'maddeningDarkness'
          ? toMeters({ ft: 60 })
          : hazard === 'earthquake'
            ? toMeters({ ft: 40 })
            : toMeters({ ft: 20 });
      const h: HazardInstance = {
        id: `hz-${hazard}`,
        hazard,
        center: { x: 2, y: 0, z: 4 },
        radius,
      };
      surf.create(h);
      const obj = parent.getObjectByName(`vfx:${hazard}`);
      expect(obj).toBeInstanceOf(THREE.Group);
      assertFiniteObject(obj as THREE.Object3D, hazard);

      const seen = new Set<object>();
      const disposals: ReturnType<typeof vi.spyOn>[] = [];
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

      // Verify signature sub-layers
      if (hazard === 'incendiaryCloud') {
        expect(obj?.getObjectByName('incendiaryCloud:smoke')).toBeInstanceOf(THREE.InstancedMesh);
        expect(obj?.getObjectByName('incendiaryCloud:flames')).toBeInstanceOf(THREE.InstancedMesh);
        expect(obj?.getObjectByName('incendiaryCloud:embers')).toBeInstanceOf(THREE.InstancedMesh);
      } else if (hazard === 'earthquake') {
        expect(obj?.getObjectByName('earthquake:fissures')).toBeInstanceOf(THREE.Mesh);
        expect(obj?.getObjectByName('earthquake:magma')).toBeInstanceOf(THREE.Mesh);
        expect(obj?.getObjectByName('earthquake:slabs')).toBeInstanceOf(THREE.InstancedMesh);
      } else {
        expect(obj?.getObjectByName('maddeningDarkness:voidDome')).toBeInstanceOf(THREE.Mesh);
        expect(obj?.getObjectByName('maddeningDarkness:clouds')).toBeInstanceOf(THREE.InstancedMesh);
        expect(obj?.getObjectByName('maddeningDarkness:whispers')).toBeInstanceOf(THREE.Mesh);
        expect(obj?.getObjectByName('maddeningDarkness:eyes')).toBeInstanceOf(THREE.InstancedMesh);
      }

      surf.update(0.35, 0.016);
      surf.change({ ...h, center: { x: 5, y: 0, z: 7 }, radius: radius + 1 });
      surf.update(1.4, 0.016);
      assertFiniteObject(obj as THREE.Object3D, `${hazard}:moved`);

      await surf.remove(h);
      expect(parent.children).toHaveLength(0);
      for (const spy of disposals) expect(spy).toHaveBeenCalledTimes(1);
      surf.dispose();
      mats.dispose();
      ps.dispose();
    },
  );

  it('guards wave2dHazard against NaN center, radius, and update time', () => {
    for (const hazard of WAVE2D_HAZARDS) {
      const hh = wave2dHazard(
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
      assertFiniteObject(hh.mesh, `wave2dHazard:nan:${hazard}`);
      hh.dispose();
    }
  });
});

describe('Wave 2D persistent status auras (10ft null dome, 30ft holy halo, maze vanish)', () => {
  it('builds antimagicField 10ft (3.0m) null dome, holyAura 30ft (9.0m) halo, all status crowns, and omits maze aura', () => {
    const ps = createParticleSystem();
    const auras = createAuras(ps);
    const root = new THREE.Group();

    const visibleStatuses = [
      'antimagicField',
      'holyAura',
      'powerWordStun',
      'wordHalt',
      'sunburst',
      'befuddlement',
      'mindBlank',
    ];
    for (const statusId of visibleStatuses) {
      auras.add(`u:${statusId}`, statusId, root, 1.8);
      expect(root.getObjectByName(`vfx:${statusId}`), statusId).toBeDefined();
    }

    // Maze produces no stray aura mesh (creature vanishes into demiplane labyrinth)
    auras.add('u:maze', 'maze', root, 1.8);
    expect(root.getObjectByName('vfx:maze')).toBeUndefined();

    // Exact 10ft (3.0m) null dome radius and NormalBlending dome check
    const amf = root.getObjectByName('vfx:antimagicField') as THREE.Group;
    const amfDome = amf.getObjectByName('antimagicField:dome') as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.MeshBasicMaterial
    >;
    expect(amfDome.material.blending).toBe(THREE.NormalBlending);
    amf.updateMatrixWorld(true);
    const amfBox = new THREE.Box3().setFromObject(amfDome);
    const amfRadius = (amfBox.max.x - amfBox.min.x) / 2;
    expect(amfRadius).toBeCloseTo(toMeters({ ft: 10 }), 2);
    expect(amfBox.max.y).toBeCloseTo(toMeters({ ft: 10 }), 2);

    // Exact 30ft (9.0m) radiant halo radius check
    const holy = root.getObjectByName('vfx:holyAura') as THREE.Group;
    const holyGround = holy.getObjectByName('holyAura:ground') as THREE.Mesh;
    holy.updateMatrixWorld(true);
    const holyBox = new THREE.Box3().setFromObject(holyGround);
    const holyRadius = (holyBox.max.x - holyBox.min.x) / 2;
    expect(holyRadius).toBeCloseTo(toMeters({ ft: 30 }), 2);

    auras.update(0.6);
    auras.update(Number.NaN);
    auras.update(Number.POSITIVE_INFINITY);
    assertFiniteObject(root, 'wave2d:auras');

    auras.clear();
    expect(root.children).toHaveLength(0);
    ps.dispose();
  });

  it('vanishes creature cleanly on maze status and restores view & colliders when removed', () => {
    const session = createMockSession('combat');
    const state = structuredClone(session.getState()) as GameState;
    const id = Object.keys(state.entities)[0] as string;
    const sharedMat = new THREE.MeshToonMaterial({ color: '#88bbff' });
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
    actor.features = ['auraOfProtection'];
    chars.update(0.016, state);
    expect(view.root.getObjectByName('vfx:auraOfProtection')).toBeDefined();

    actor.statuses = [{ id: 'mz1', statusId: 'maze' }] as never;
    for (let i = 0; i < 30; i++) chars.update(0.03, state);
    expect(view.root.visible).toBe(false);
    expect(chars.hidden(id)).toBe(true);
    expect(chars.colliders().has(id)).toBe(false);
    expect(view.root.getObjectByName('vfx:auraOfProtection')).toBeUndefined();

    actor.statuses = [];
    for (let i = 0; i < 30; i++) chars.update(0.03, state);
    expect(view.root.visible).toBe(true);
    expect(chars.hidden(id)).toBe(false);
    expect(chars.colliders().has(id)).toBe(true);
    expect(view.model.scale.y).toBeCloseTo(1, 3);

    chars.dispose();
    auras.clear();
    ps.dispose();
    sharedMat.dispose();
  });
});

describe('Wave 2D Presenter integration & speed scaling', () => {
  it('routes all 12 VIII-circle spells and maze status transitions through Presenter with 1.5x/2x speed scaling', async () => {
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
    ]);

    let npcSpeed: 1 | 1.5 | 2 = 2;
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
      surfaces: {
        create: vi.fn(),
        change: vi.fn(),
        remove: vi.fn(async () => {}),
      },
      faceToward: vi.fn(),
      point: (id, where) => {
        const coords: Record<string, [number, number]> = { caster: [0, 0], t1: [7, 0], t2: [10, 3] };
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

    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1.25, getNpcSpeed: () => npcSpeed });
    let seq = 1;

    for (const [idx, action] of ALL_EIGHTH_IDS.entries()) {
      npcSpeed = idx % 2 === 0 ? 1.5 : 2;
      const def = session.content.actions[action];
      expect(def, action).toBeDefined();
      const targets =
        def?.targeting.type === 'point' || def?.targeting.type === 'area'
          ? { point: { x: 8, y: 0, z: 2 }, entities: ['t1', 't2'] }
          : def?.targeting.type === 'self'
            ? {}
            : { entities: ['t1'] };
      const group: GameEvent[] = [
        { seq: seq++, t: 'actionDeclared', actor: 'caster', action, targets, slotLevel: 8 } as GameEvent,
      ];
      if (action === 'maze') {
        group.push({
          seq: seq++,
          t: 'statusApplied',
          target: 't1',
          instanceId: 'mz-1',
          statusId: 'maze',
        } as unknown as GameEvent);
      }
      await presenter.present(group);
      const calls = highSpy.mock.calls.filter((c) => c[0].action === action);
      expect(calls, action).toHaveLength(1);
      expect(calls[0]?.[0].speed, `${action}:speed`).toBe(1.25 * npcSpeed);
      if (action === 'antimagicField') expect(calls[0]?.[0].radius).toBeCloseTo(toMeters({ ft: 10 }), 2);
      if (action === 'holyAura') expect(calls[0]?.[0].radius).toBeCloseTo(toMeters({ ft: 30 }), 2);
      if (action === 'sunburst' || action === 'maddeningDarkness')
        expect(calls[0]?.[0].radius).toBeCloseTo(toMeters({ ft: 60 }), 2);
      if (action === 'earthquake') expect(calls[0]?.[0].radius).toBeCloseTo(toMeters({ ft: 40 }), 2);
      if (action === 'incendiaryCloud') expect(calls[0]?.[0].radius).toBeCloseTo(toMeters({ ft: 20 }), 2);
      if (action === 'horridWilting') expect(calls[0]?.[0].radius).toBeCloseTo(toMeters({ ft: 30 }), 2);
    }

    // External maze statusApplied & statusRemoved trigger labyrinth banish/return bursts
    highSpy.mockClear();
    npcSpeed = 1.5;
    await presenter.present([
      { seq: seq++, t: 'statusApplied', target: 't1', instanceId: 'mz-ext', statusId: 'maze' } as unknown as GameEvent,
    ]);
    expect(highSpy).toHaveBeenCalledTimes(1);
    expect(highSpy.mock.calls[0]?.[0].action).toBe('maze');
    expect(highSpy.mock.calls[0]?.[0].variant).toBeUndefined();
    expect(highSpy.mock.calls[0]?.[0].speed).toBe(1.25 * 1.5);

    highSpy.mockClear();
    await presenter.present([
      { seq: seq++, t: 'statusRemoved', target: 't1', instanceId: 'mz-ext', statusId: 'maze' } as unknown as GameEvent,
    ]);
    expect(highSpy).toHaveBeenCalledTimes(1);
    expect(highSpy.mock.calls[0]?.[0].action).toBe('maze');
    expect(highSpy.mock.calls[0]?.[0].variant).toBe('return');
    expect(highSpy.mock.calls[0]?.[0].speed).toBe(1.25 * 1.5);

    const lash = vi.spyOn(combat, 'fireWhip');
    const portal = vi.spyOn(combat, 'portalBlink');
    const stroke = vi.spyOn(combat, 'slash');
    const bell = vi.spyOn(combat, 'tollBell');
    const ring = vi.spyOn(combat, 'wave');
    const chime = vi.spyOn(combat, 'sonicChime');
    for (const action of [
      'seraphGreatsword',
      'seraphFlurry',
      'seraphLongbow',
      'lichTouch',
      'lichBolt',
      'balorLongsword',
      'balorWhip',
      'balorCombo',
      'eclipseGreatsword',
      'eclipseFlurry',
      'searingBurst',
      'disruptLife',
      'eclipseWave',
      'epicTeleport',
    ]) {
      expect(session.content.actions[action], action).toBeDefined();
      const batch: unknown[] = [
        { seq: seq++, t: 'actionDeclared', actor: 'caster', action, targets: { entities: ['t1'] } },
      ];
      const swings = /Flurry|Combo/.test(action) ? 2 : 1;
      if (action === 'epicTeleport')
        batch.push({
          seq: seq++,
          t: 'moved',
          actor: 'caster',
          kind: 'teleport',
          path: [
            { x: 0, y: 0, z: 0 },
            { x: 8, y: 0, z: 0 },
          ],
        });
      else if (!['searingBurst', 'disruptLife', 'eclipseWave'].includes(action))
        for (let i = 0; i < swings; i++) {
          batch.push({
            seq: seq++,
            t: 'roll',
            roll: { kind: 'attack', who: 'caster', against: 't1', outcome: 'success', id: String(seq) },
          });
          for (const type of ['slashing', 'fire'])
            batch.push({ seq: seq++, t: 'damage', target: 't1', source: 'caster', type, amount: 6, crit: false });
        }
      for (const spy of [stroke, lash, portal, bell, ring, chime]) spy.mockClear();
      await presenter.present(batch as GameEvent[]);
      if (action === 'epicTeleport') expect(portal).toHaveBeenCalledTimes(2);
      else if (action.startsWith('lich')) expect(bell).toHaveBeenCalledOnce();
      else if (action === 'seraphLongbow') expect(chime).toHaveBeenCalledOnce();
      else if (batch.length === 1) expect(ring, action).toHaveBeenCalled();
      else expect(stroke, action).toHaveBeenCalledTimes(swings);
      if (action === 'balorWhip' || action === 'balorCombo') expect(lash).toHaveBeenCalledOnce();
    }

    // A forced move must not swallow a later attack, nor attach landing damage to the first swing.
    stroke.mockClear();
    const order: string[] = [];
    vi.spyOn(session.live, 'arrival').mockImplementation(async () => {
      order.push('land');
    });
    const combo = createPresenter(
      api,
      {},
      { speed: 1, followTurns: false, onImpact: (events) => order.push(events.map((e) => e.t).join('+')) },
    );
    const swing = () => ({
      seq: seq++,
      t: 'roll',
      roll: { kind: 'attack', who: 'caster', against: 't1', outcome: 'success', id: String(seq) },
    });
    const damage = () => ({
      seq: seq++,
      t: 'damage',
      source: 'caster',
      target: 't1',
      amount: 6,
      crit: false,
      type: 'fire',
    });
    await combo.present([
      { seq: seq++, t: 'actionDeclared', actor: 'caster', action: 'balorCombo', targets: { entities: ['t1'] } },
      swing(),
      damage(),
      {
        seq: seq++,
        t: 'moved',
        actor: 't1',
        kind: 'forced',
        path: [
          { x: 7, y: 0, z: 0 },
          { x: 2, y: 0, z: 0 },
        ],
      },
      damage(),
      swing(),
      damage(),
    ] as GameEvent[]);
    expect(order).toEqual(['roll+damage', 'moved', 'land', 'damage', 'roll+damage']);
    expect(stroke).toHaveBeenCalledTimes(2);
    const shield = vi.spyOn(combat, 'shield');
    await presenter.present([
      { seq: seq++, t: 'actionDeclared', actor: 'caster', action: 'interposingHand', targets: { entities: ['t1'] } },
    ] as GameEvent[]);
    expect(shield).toHaveBeenCalledOnce();
    expect(actionAnimation('powerWordStun', 'spellTarget')).toBe('channel');
    expect(actionAnimation('maze', 'spellTarget')).toBe('channel');
    expect(actionAnimation('antimagicField', 'self')).toBe('ward_guard');
    expect(actionAnimation('holyAura', 'self')).toBe('ward_guard');
    expect(actionAnimation('sunburst', 'area')).toBe('elemental_burst');
    expect(actionAnimation('earthquake', 'area')).toBe('elemental_burst');
    expect(actionAnimation('incendiaryCloud', 'area')).toBe('elemental_burst');
    expect(actionAnimation('maddeningDarkness', 'area')).toBe('elemental_burst');
    expect(actionAnimation('horridWilting', 'area')).toBe('elemental_burst');

    ps.dispose();
    session.dispose();
  });
});
