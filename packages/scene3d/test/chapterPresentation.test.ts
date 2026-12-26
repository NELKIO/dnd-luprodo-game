import { createMockSession } from '@luprodo/game';
import type { Creature, GameEvent, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AssetLoader } from '../src/assets';
import { Animator } from '../src/characters/animator';
import { createEquipmentRig, resetEquipmentProcs } from '../src/characters/equipmentVisuals';
import { clipMapFor, createCharacter } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { actionAnimation, createPresenter, type PresentApi, safeNpcSpeed } from '../src/present';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { createParticleSystem } from '../src/vfx/particles';
import { createProjectiles } from '../src/vfx/projectile';
import { trace } from '../src/vfx/spellShapes';

const session = createMockSession('combat');
const state = session.getState();
const actor = Object.values(state.entities)[0] as Creature;
const origin = new THREE.Vector3();
const aim = new THREE.Vector3(6, 1, 2);

function fixtureRig() {
  const scene = new THREE.Group();
  for (const name of ['head', 'chest', 'handslotr', 'handslotl']) {
    const bone = new THREE.Bone();
    bone.name = name;
    scene.add(bone);
  }
  const assets = { get: () => ({ scene, animations: [] }), has: () => false } as unknown as AssetLoader;
  return { scene, assets };
}

describe('caravan & tournament wardrobe', () => {
  it.each([
    ['royal-guard', 'crested-sallet', 'head'],
    ['royal-guard', 'star-surcoat', 'chest'],
    ['dark-archmage', 'eclipse-circlet', 'head'],
    ['dark-archmage', 'eclipse-collar', 'chest'],
    ['iron-king', 'usurper-crown', 'head'],
    ['iron-king', 'ermine-plate', 'chest'],
    ['spellbreaker-knight', 'inquisitor-visor', 'head'],
    ['spellbreaker-knight', 'inquisition-seal', 'chest'],
    ['bandit-captain', 'brass-command', 'chest'],
    ['scout', 'woodland-quiver', 'chest'],
    ['caravan-guard', 'kettle-coif', 'head'],
    ['caravan-captain', 'wolf-fur', 'chest'],
    ['caravan-mage', 'ember', 'chest'],
    ['caravan-driver', 'fur-cap', 'head'],
    ['rival-archer', 'ranger-cowl', 'chest'],
    ['rival-mage', 'star-pin', 'head'],
    ['rival-captain', 'north-star', 'chest'],
    ['rival-cleric', 'sunburst', 'chest'],
    ['bandit-bruiser', 'iron-crown', 'head'],
    ['horven-dol', 'eyepatch', 'head'],
    ['bandit', 'mask', 'head'],
    ['bandit:b', 'headband', 'head'],
    ['corvin-gast', 'academy-frock', 'chest'],
    ['lissa-magpie', 'magpie', 'head'],
  ])('%s mounts its own batched %s on the %s bone', (modelKey, part, bone) => {
    const mats = createMaterialFactory('toon');
    const { assets, scene } = fixtureRig();
    const view = createCharacter(assets, mats, { ...actor, id: 'sample', modelKey, equipment: {} }, state);
    expect(view.key).toBe(modelKey);
    expect(view.def.base).not.toContain('Barbarian');
    expect(view.model.getObjectByName('appearance:cape')).toBeDefined();
    const accessory = view.meshes.find((m) => m.name === `portrait:${part}`);
    expect.assert(accessory);
    expect(accessory.parent?.name).toBe(bone);
    expect(accessory.geometry.hasAttribute('color')).toBe(true);
    expect(accessory.geometry.boundingSphere?.radius).toBeGreaterThan(0);
    if (part === 'kettle-coif') expect(accessory.geometry.boundingBox?.max.x).toBeGreaterThan(0.75);
    expect(scene.getObjectByName(accessory.name)).toBeUndefined();
    const dispose = vi.spyOn(accessory.geometry, 'dispose');
    view.dispose();
    mats.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });
});

describe('combat choreography', () => {
  it('switches grips when the main weapon changes and keeps offhand strikes one-handed', () => {
    const { scene, assets } = fixtureRig();
    const rig = createEquipmentRig(assets, scene, { templateId: actor.templateId });
    for (const defId of ['greatsword', 'greataxe', 'quarterstaff', 'spear', 'warhammer', 'mace']) {
      rig.apply({ ...actor, equipment: { mainHand: 'test' } }, { items: { test: { defId } } } as unknown as GameState);
      expect(actionAnimation('meleeAttack', 'melee', rig.twoHanded)).toBe(
        defId === 'mace' ? 'attack_melee' : 'attack_heavy',
      );
      expect(actionAnimation('offhandAttack', 'melee', rig.twoHanded)).toBe('attack_melee');
    }
    rig.dispose();
    resetEquipmentProcs();
  });
  it('syncs heavy impact with the clip rather than the old 1H frame', async () => {
    const map = clipMapFor('kaykit');
    const names = map.attack_heavy?.clip;
    expect.assert(Array.isArray(names));
    const clips = names.map((name) => new THREE.AnimationClip(name, 1, []));
    for (const [variant, contact] of [0.5, 0.405, 0.32].entries()) {
      const a = new Animator(new THREE.Group(), clips, map);
      const h = a.play('attack_heavy', { variant, timeScale: 2 });
      const onImpact = vi.fn();
      void h.impact.then(onImpact);
      a.update((contact - 0.01) / 2.52);
      await Promise.resolve();
      expect(onImpact).not.toHaveBeenCalled();
      a.update(0.02 / 2.52);
      await Promise.resolve();
      expect(onImpact).toHaveBeenCalledOnce();
      a.dispose();
      await h.done;
    }
  });
  it('keeps combat buffs upright but leaves world interaction alone', () => {
    for (const id of [
      'rage',
      'actionSurge',
      'secondWind',
      'dodge',
      'wildShape',
      'sacredWeapon',
      'innateSorcery',
      'bless',
      'haste',
      'shieldOfFaith',
      'mirrorImage',
      'barkskin',
      'frostArmor',
      'armorOfAgathys',
      'bladeWard',
      'steadyAim',
      'goodberry',
      'magic',
      'bardicInspiration',
      'channelDivinity',
      'recklessAttack',
      'patientDefense',
      'stepOfTheWind',
      'quickenedSpell',
      'empoweredSpell',
      'shillelagh',
      'revertWildShape',
      'layOnHands',
      'preserveLife',
      'divineSpark',
      'turnUndead',
    ])
      expect(['guard', 'rally', 'invoke']).toContain(actionAnimation(id, 'self'));
    expect(actionAnimation('mistyStep', 'self')).toBe('phase_blink');
    expect(actionAnimation('utilize', 'self')).toBe('interact');
  });
  it('changes the actual loop without changing the public downed base', () => {
    const clips = ['Sit_Floor_Idle', 'Lie_Idle', 'Death_A', 'Idle'].map((n) => new THREE.AnimationClip(n, 1, []));
    const a = new Animator(new THREE.Group(), clips, clipMapFor('kaykit'));
    for (const [index, base] of (['downed', 'downed', 'dead', 'idle'] as const).entries()) {
      a.setBase(base, { prone: index === 0 });
      a.update(0.4);
      expect(a.baseState).toBe(base);
      expect(a.mixer.existingAction(clips[index] as THREE.AnimationClip)?.getEffectiveWeight()).toBe(1);
    }
    a.dispose();
  });
});

describe('spell layers', () => {
  it('batches the new FX and releases shared and private GPU buffers exactly once', () => {
    for (const early of [false, true]) {
      const fx = new AnimeCombat();
      fx.thunder(origin, 2, 2);
      fx.dawn(origin, 3, 2);
      fx.crit(aim, 2);
      fx.cast(origin, 'primal', 2);
      fx.rageBurst(origin, 2);
      fx.slash(aim, 'radiant', 2);
      fx.eldritchImpact(aim, 2);
      for (const kind of [
        'web',
        'grease',
        'entangle',
        'hailOfThorns',
        'thornWhip',
        'acidSplash',
        'chillTouch',
      ] as const)
        fx.burst(kind, origin, 1.5, 2);
      for (const kind of ['secondWind', 'actionSurge', 'sacredWeapon', 'innateSorcery'] as const)
        fx.empower(kind, origin, 2);
      for (const kind of ['thornWhip', 'eldritchBlast', 'chromaticOrb'] as const) fx.link(kind, origin, aim, 0.25);
      const layers = fx.vfxGroup.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
      expect(layers.length).toBeGreaterThan(24);
      const resources = new Set(layers.flatMap((m) => [m.geometry, m.material]));
      const spies = [...resources].map((r) => vi.spyOn(r, 'dispose'));
      fx.tick(0.09);
      for (const m of layers) {
        m.geometry.computeBoundingSphere();
        expect(m.geometry.boundingSphere?.radius).toBeGreaterThan(0);
      }
      if (!early) {
        fx.tick(0.35);
        expect(layers).toHaveLength(0);
      }
      fx.dispose();
      expect(layers).toHaveLength(0);
      for (const d of spies) expect(d).toHaveBeenCalledOnce();
    }
  });
  it('moves the column from the previous moonbeam center, not from the caster', () => {
    const fx = new AnimeCombat();
    fx.moonbeam(aim, 1.5, 2, origin);
    fx.tick(0.085);
    for (const m of fx.vfxGroup.children) {
      expect(m.position.x).toBeCloseTo(3);
      expect(m.position.y).toBeGreaterThan(0.5);
      expect(m.position.y).toBeLessThan(1);
    }
    fx.tick(0.09);
    for (const m of fx.vfxGroup.children) expect(m.position.x).toBeCloseTo(6);
    fx.dispose();
  });
  it('does not accumulate vertical offsets on a stationary moonbeam', () => {
    const fx = new AnimeCombat();
    fx.moonbeam(aim);
    for (let i = 0; i < 30; i++) fx.tick(0.01);
    expect(fx.vfxGroup.children[1]?.position.y).toBeCloseTo(aim.y + 0.05);
    fx.dispose();
  });
  it('retains a three-dimensional curve even for a vertical whip', () => {
    const geometry = trace(new THREE.Vector3(0, 6, 0), 'thornWhip', '#ffffff', 0);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox?.getSize(new THREE.Vector3());
    expect(size?.x).toBeGreaterThan(0.3);
    expect(size?.z).toBeGreaterThan(0.3);
    geometry.dispose();
  });
  it('rejects invalid animation multipliers', () => {
    for (const n of [Number.NaN, Number.POSITIVE_INFINITY, -1, 0, 0.5]) expect(safeNpcSpeed(n)).toBe(1);
    expect(safeNpcSpeed(1.5)).toBe(1.5);
  });
  it('deduplicates and removes moving status glyphs and stops the particle emitters', () => {
    const ps = createParticleSystem(),
      auras = createAuras(ps),
      root = new THREE.Group();
    const emit = vi.spyOn(ps, 'emit');
    for (const id of [
      'faerieFire',
      'hypnotized',
      'holdPerson',
      'paralyzed',
      'stunned',
      'sacredWeapon',
      'shillelagh',
      'frightened',
    ]) {
      for (let i = 0; i < 2; i++) auras.add(`actor:${id}`, id, root, 1.7);
    }
    expect(emit).toHaveBeenCalledTimes(3);
    expect(root.children).toHaveLength(5);
    auras.update(0.28);
    const disposals = (root.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]).flatMap((m) => {
      expect(m.rotation.y).not.toBe(0);
      return [vi.spyOn(m.geometry, 'dispose'), vi.spyOn(m.material, 'dispose')];
    });
    const stops = emit.mock.results.map((r) => vi.spyOn(r.value, 'stop'));
    auras.remove('actor:stunned');
    auras.removeAll('actor:');
    auras.clear();
    expect(root.children).toHaveLength(0);
    for (const d of [...disposals, ...stops]) expect(d).toHaveBeenCalledOnce();
    ps.dispose();
  });
  it('chains two elemental contacts from one cast, honors AI speed and accents the crit', async () => {
    const ps = createParticleSystem();
    const fx = ps.combat as AnimeCombat;
    const fire = vi.fn(async () => {}),
      play = vi.fn(() => ({ impact: Promise.resolve(), done: Promise.resolve() }));
    const link = vi.spyOn(fx, 'link'),
      hitStop = vi.fn();
    const api = {
      particles: ps,
      projectiles: { fire },
      session: {
        getState: () => ({ entities: { caster: { controller: 'ai' } } }),
        content: {
          actions: {
            chromaticOrb: {
              targeting: { type: 'creature' },
              tags: ['spell'],
              resolution: { kind: 'attack', attack: 'rangedSpell' },
              outcomes: {},
            },
          },
        },
      },
      character: (id: string) => (id === 'caster' ? { animator: { play } } : undefined),
      faceToward: vi.fn(),
      wait: async () => {},
      shake: vi.fn(),
      flash: vi.fn(),
      hitStop,
      point: (id: string) =>
        id === 'caster' ? origin.clone() : id === 'one' ? aim.clone() : new THREE.Vector3(8, 1, 0),
    } as unknown as PresentApi;
    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1, getNpcSpeed: () => 2 });
    await presenter.present([
      { t: 'actionDeclared', actor: 'caster', action: 'chromaticOrb', targets: { entities: ['one'] } },
      ...['one', 'two'].flatMap((target) => [
        {
          t: 'roll',
          roll: {
            kind: 'attack',
            who: 'caster',
            against: target,
            outcome: target === 'one' ? 'critSuccess' : 'success',
          },
        },
        { t: 'damage', target, source: 'caster', type: 'cold', amount: 3 },
      ]),
    ] as unknown as GameEvent[]);
    expect(play).toHaveBeenCalledOnce();
    expect(fire).toHaveBeenCalledTimes(2);
    expect(fire).toHaveBeenLastCalledWith('frost', aim, new THREE.Vector3(8, 1, 0), { speed: 36, orb: true });
    expect(link).toHaveBeenCalledOnce();
    expect(link.mock.calls[0]?.[3]).toBeCloseTo(0.12);
    expect(hitStop).toHaveBeenCalledWith(0.045);
    ps.dispose();
  });
  it('releases the chromatic orbit geometry even when a flight is interrupted', async () => {
    const ps = createParticleSystem(),
      projectiles = createProjectiles(ps);
    const flight = projectiles.fire('acid', origin, aim, { orb: true });
    const orb = projectiles.group.getObjectByName('vfx:chromaticOrb');
    expect.assert(orb);
    expect(orb.children).toHaveLength(2);
    const dispose = vi.spyOn((orb.children[0] as THREE.Mesh).geometry, 'dispose');
    projectiles.update(0.1);
    projectiles.dispose();
    await flight;
    expect(dispose).toHaveBeenCalledOnce();
    ps.dispose();
  });
});
