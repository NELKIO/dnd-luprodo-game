import { createSession } from '@luprodo/game';
import type { Creature, GameEvent, HazardInstance } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { AssetLoader } from '../src/assets';
import { createCharacter } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { createPresenter, type PresentApi } from '../src/present';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { spellSurfaces } from '../src/vfx/hazards';
import { HIGH_SPELLS } from '../src/vfx/highSpells';
import { createParticleSystem } from '../src/vfx/particles';

const from = new THREE.Vector3(-3, 1, 1);
const at = new THREE.Vector3(2, 0, 2);
const second = new THREE.Vector3(2, 1, -5);
const targets = [at, second, new THREE.Vector3(0, 1, -4)];
const camera = new THREE.PerspectiveCamera();
camera.position.set(1, 7, 5);
camera.lookAt(at);

type Resource = THREE.BufferGeometry | THREE.Material;
function track(root: THREE.Object3D) {
  const resources = new Map<Resource, number>();
  function own(r: Resource) {
    if (resources.has(r)) return;
    resources.set(r, 0);
    r.addEventListener('dispose', () => resources.set(r, (resources.get(r) ?? 0) + 1));
  }
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    own(o.geometry);
    for (const material of [o.material].flat()) own(material);
    for (const attr of Object.values(o.geometry.attributes) as THREE.BufferAttribute[])
      expect(attr.array.every(Number.isFinite), o.name).toBe(true);
    const n = o.geometry.getAttribute('normal');
    if (n)
      for (let i = 0; i < n.count; i++) {
        if (n.getX(i) ** 2 + n.getY(i) ** 2 + n.getZ(i) ** 2 < 1e-10) throw new Error(`Degenerate normal: ${o.name}`);
      }
  });
  expect(resources.size).toBeGreaterThan(0);
  return () => {
    for (const [r, count] of resources) expect(count, `${r.type} ${r.name}`).toBe(1);
  };
}
function finite(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    expect(o.matrixWorld.elements.every(Number.isFinite), o.name).toBe(true);
    if (o instanceof THREE.Mesh) {
      for (const mat of [o.material].flat()) {
        expect(mat.opacity, o.name).toBeGreaterThanOrEqual(0);
        expect(mat.opacity, o.name).toBeLessThanOrEqual(1);
      }
    }
  });
}

describe('Wave 3 combat signatures', () => {
  it('covers the actual V–VIII spell catalog', () => {
    const session = createSession({ autoAi: false });
    try {
      const spells = Object.values(session.content.actions).filter(
        (a) => a.spell && a.spell.level >= 5 && a.spell.level <= 8,
      );
      expect(spells.length).toBeGreaterThan(50);
      expect(spells.filter((a) => !HIGH_SPELLS.has(a.id)).map((a) => a.id)).toEqual([]);
    } finally {
      session.dispose();
    }
  });
  it.each([
    'steelWindStrike',
    'trueStrike',
    'wallOfStone',
    'sunburst',
    'chainLightning',
    'coneOfCold',
    'earthquake',
    'powerWordStun',
    'holyAura',
    'maddeningDarkness',
    'incendiaryCloud',
    'dominateMonster',
    'maze',
    'destructiveWave',
    'synapticStatic',
    'divineSmite',
    'crit',
  ])('%s: finite, bounded, and releases every batch on expiry and cancellation', (action) => {
    for (const early of [false, true]) {
      const fx = new AnimeCombat();
      if (action === 'crit') fx.crit(at);
      else if (action === 'divineSmite' && early) fx.smite(at, false, 1.5);
      else fx.highSpell({ action, from, at, targets, radius: 18, speed: early ? 1.5 : 1 });
      const clean = track(fx.vfxGroup);
      expect(fx.vfxGroup.children.length).toBeLessThanOrEqual(16);
      for (const dt of [0, 1 / 60, 0.07, 0.11]) {
        fx.tick(dt, camera);
        finite(fx.vfxGroup);
      }
      if (!early) {
        fx.tick(1.3, camera);
        expect(fx.vfxGroup.children).toHaveLength(0);
        if (action !== 'crit') clean(); // crit's ring is also used by other effects until scene teardown
      }
      fx.dispose();
      fx.dispose();
      expect(fx.vfxGroup.children).toHaveLength(0);
      clean();
    }
  });
  it('chains ordered dashes, including the legacy per-roll link, without recolouring real blasts', () => {
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'steelWindStrike', from, at, targets });
    const part = (s: string) => fx.vfxGroup.getObjectByName(`vfx:steelWindStrike:${s}`);
    expect(part('dash:1')?.position.equals(at)).toBe(true);
    expect(part('dash:1')?.visible).toBe(false);
    fx.tick(0.13, camera);
    expect(part('dash:1')?.visible).toBe(true);
    expect(part('finish')?.visible).toBe(false);
    fx.tick(0.17, camera);
    expect(part('finish')?.visible).toBe(true);
    fx.dispose();
    fx.link('eldritchBlast', from, at, 0.09, 0, 'force');
    fx.link('eldritchBlast', from, at, 0.12);
    expect(part('finish')).toBeUndefined();
    fx.cast(from, 'force', 2);
    fx.link('eldritchBlast', from, at, 0.09 / 2, 1);
    expect(part('dash:1')).toBeDefined();
    fx.tick(0.06, camera);
    expect(part('finish')?.visible).toBe(true);
    fx.dispose();
  });
  it('routes actual attack packets through the presenter and leaves the runic stone wall in play', async () => {
    const session = createSession({ autoAi: false });
    const before = structuredClone(session.getState().rng);
    const particles = createParticleSystem();
    const auras = createAuras(particles);
    const root = new THREE.Group();
    const noop = () => {};
    const surfaces = spellSurfaces(root, {
      create: noop,
      change: noop,
      remove: async () => {},
      update: noop,
      has: () => false,
      ids: () => [],
      size: 0,
      dispose: noop,
    });
    const api: PresentApi = {
      session,
      particles,
      auras,
      surfaces,
      character: () => undefined,
      prop: () => undefined,
      projectiles: { group: new THREE.Group(), fire: async () => {}, update: noop, dispose: noop },
      point: (id) => (id === 'kairen' ? from : id === 'first' ? at : second).clone(),
      faceToward: noop,
      setVisible: noop,
      refreshEquipment: noop,
      shake: noop,
      flash: noop,
      wait: async () => {},
      focus: noop,
    };
    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1.5 });
    try {
      const actor = 'kairen';
      const ids = ['first', 'second'];
      const attack = (against: string, seq: number) =>
        ({ seq, t: 'roll', roll: { kind: 'attack', who: actor, against, outcome: 'success' } }) as GameEvent;
      const rolls = ids.map((against, i) => attack(against, 2 + i));
      await presenter.present([
        { seq: 1, t: 'actionDeclared', actor, action: 'steelWindStrike', slotLevel: 5, targets: { entities: ids } },
        ...rolls,
      ]);
      const fx = particles.combat?.vfxGroup;
      expect(fx?.getObjectByName('vfx:steelWindStrike:dash:1')?.position.equals(at)).toBe(true);
      await presenter.present([
        { seq: 4, t: 'actionDeclared', actor, action: 'trueStrike', targets: { entities: ['first'] } },
        attack('first', 5),
      ]);
      expect(fx?.getObjectByName('vfx:cast:sight')).toBeDefined();
      const hazard: HazardInstance = {
        id: 'stone',
        hazard: 'wallOfStone',
        shape: 'line',
        center: at,
        end: { x: 2, y: 0, z: -4 },
        radius: 6,
        width: 0.3,
      };
      await presenter.present([
        { seq: 6, t: 'actionDeclared', actor, action: 'wallOfStone', slotLevel: 5, targets: { point: at } },
        { seq: 7, t: 'hazard', op: 'created', hazard },
      ]);
      expect(fx?.getObjectByName('vfx:wallOfStone:slab:2')).toBeDefined();
      particles.combat?.tick(2, camera);
      const wall = root.getObjectByName('vfx:wallOfStone');
      expect.assert(wall);
      expect(wall.children).toHaveLength(1);
      const clean = track(wall);
      expect(new THREE.Box3().setFromObject(wall).getSize(new THREE.Vector3()).z).toBeCloseTo(6);
      surfaces.change({ ...hazard, end: { x: 8, y: 0, z: 2 } });
      expect(surfaces.center?.(hazard.id)).toEqual(new THREE.Vector3(5, 0, 2));
      await surfaces.remove(hazard);
      clean();
      expect(session.getState().rng).toEqual(before);
    } finally {
      presenter.cancel();
      surfaces.dispose();
      auras.clear();
      particles.dispose();
      session.dispose();
    }
  });
  it('only lights secondary targets after the advancing bolt touches them', () => {
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'chainLightning', from, at, targets });
    const contact = fx.vfxGroup.getObjectByName('vfx:chainLightning:contact:1');
    fx.tick(0.08, camera);
    expect(contact?.visible).toBe(false);
    fx.tick(0.17, camera);
    expect(contact?.visible).toBe(true);
    fx.dispose();
  });
  it.each(['sunburst', 'holyAura'])('%s keeps its gold shaft narrow at maximum radius', (action) => {
    const fx = new AnimeCombat();
    fx.highSpell({ action, from, at, radius: 60 });
    fx.tick(0.45, camera);
    const shaft = fx.vfxGroup.getObjectByName(`vfx:${action}:shaft`) as THREE.Mesh;
    expect(new THREE.Box3().setFromObject(shaft).getSize(new THREE.Vector3()).x).toBeLessThan(3);
    expect((shaft.material as THREE.Material).opacity).toBeLessThan(0.4);
    const dials = fx.vfxGroup.children.filter((o) => o.name.includes('astrolabe'));
    expect(dials).toHaveLength(2);
    expect(dials.map((o) => Math.sign(o.rotation.y)).sort()).toEqual([-1, 1]);
    fx.dispose();
  });
});

it('all CR 8–16 templates: animated regalia, no gameplay RNG, teardown of per-view and palette resources', () => {
  const session = createSession({ autoAi: false });
  const state = session.getState();
  const before = structuredClone(state.rng);
  // Minimal skeleton for the three KayKit bosses. No geometry borrowed from the asset cache.
  const scene = new THREE.Group();
  const chest = new THREE.Bone();
  chest.name = 'chest';
  const head = new THREE.Bone();
  head.name = 'head';
  scene.add(chest);
  chest.add(head);
  const animations = ['Idle', '1H_Melee_Attack_Slice_Diagonal', 'Death_A'].map(
    (name) => new THREE.AnimationClip(name, 0.5, []),
  );
  const assets = { get: () => ({ scene, animations }), has: () => false } as unknown as AssetLoader;
  try {
    const bosses = Object.values(session.content.creatures).filter(
      (c) => c.cr !== undefined && c.cr >= 8 && c.cr <= 16,
    );
    expect(bosses.length).toBeGreaterThanOrEqual(16);
    for (const boss of bosses) {
      const mats = createMaterialFactory('toon');
      const c = {
        ...state.entities.kairen,
        id: `${boss.id}-1`,
        templateId: boss.id,
        modelKey: boss.modelKey,
        equipment: {},
      } as Creature;
      const view = createCharacter(assets, mats, c, state);
      const clean = track(view.root);
      const aura = view.model
        .getObjectsByProperty('type', 'Mesh')
        .find((o) => o.name.startsWith(`legendary:${boss.id}:`));
      expect.assert(aura, boss.id);
      finite(view.root);
      const initial = aura.matrix.clone();
      view.animator.update(0.31);
      view.animator.update(Number.NaN);
      finite(view.root);
      expect(aura.matrix.equals(initial), boss.id).toBe(false);
      view.animator.play('attack_melee');
      view.animator.update(0.2);
      finite(view.root);
      view.animator.update(1);
      view.animator.setBase('dead', { instant: true });
      view.animator.update(0.05);
      expect(aura.visible, boss.id).toBe(false);
      view.dispose();
      mats.dispose();
      clean();
    }
    expect(state.rng).toEqual(before);
  } finally {
    session.dispose();
  }
});
