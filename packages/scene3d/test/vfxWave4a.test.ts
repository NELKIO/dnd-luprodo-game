import { createMockSession } from '@luprodo/game';
import type { Creature, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { wildShapeFormOf } from '../src/characters';
import {
  CHARACTER_DEFS,
  characterDefFor,
  createCharacter,
  createWildShapeCharacter,
  proceduralBossIdOf,
  proceduralSummonIdOf,
} from '../src/characters/loadCharacter';
import { setSkinBatch } from '../src/characters/skinBatch';
import { createMaterialFactory } from '../src/materials/palette';
import { createPresenter, type PresentApi } from '../src/present';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { HIGH_SPELLS } from '../src/vfx/highSpells';
import { createParticleSystem } from '../src/vfx/particles';
import { WAVE4A_SPELLS } from '../src/vfx/wave4aSpells';

const fifthCircle = ['dragonCompanion', 'conjureVolley', 'swiftQuiver', 'telekineticMaster', 'seeming'];
const actions = [
  ...fifthCircle,
  'meteorSwarm',
  'timeStop',
  'powerWordKill',
  'powerWordHeal',
  'massHeal',
  'wish',
  'foresight',
  'psychicScream',
  'weird',
  'stormOfVengeance',
  'truePolymorph',
  'bladeOfDisaster',
];
const from = new THREE.Vector3(-3, 1.15, 2);
const at = new THREE.Vector3(2, 0, -1);
const camera = new THREE.PerspectiveCamera();
camera.position.set(1, 7, 5);
camera.lookAt(at);
const targets = Array.from({ length: 12 }, (_, i) => new THREE.Vector3(i - 6, 1.05, 2 + (i % 3)));
const bad = new THREE.Vector3(Number.NaN, 0, Number.POSITIVE_INFINITY);

type Resource = THREE.BufferGeometry | THREE.Material | THREE.Texture;
function audit() {
  const counts = new Map<Resource, number>();
  function own(r: Resource) {
    if (counts.has(r)) return;
    counts.set(r, 0);
    r.addEventListener('dispose', () => counts.set(r, (counts.get(r) ?? 0) + 1));
  }
  function inspect(root: THREE.Object3D) {
    let draws = 0,
      triangles = 0;
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const g: THREE.BufferGeometry = o.geometry;
      own(g);
      if (o.material.visible) draws++;
      const pos = g.getAttribute('position');
      triangles += (g.index?.count ?? pos.count) / 3;
      expect(pos.count, o.name).toBeGreaterThan(0);
      for (const attr of Object.values(g.attributes)) expect(attr.array.every(Number.isFinite), o.name).toBe(true);
      if (g.index)
        expect(
          g.index.array.every((j) => j < pos.count),
          o.name,
        ).toBe(true);
      const n = g.getAttribute('normal');
      for (let i = 0; i < n.count; i++) {
        if (n.getX(i) ** 2 + n.getY(i) ** 2 + n.getZ(i) ** 2 < 1e-8) throw Error(`zero normal on ${o.name}`);
      }
      for (const m of [o.material].flat()) own(m);
    });
    expect(draws).toBeGreaterThan(0);
    expect(draws).toBeLessThanOrEqual(14);
    expect(triangles).toBeLessThan(6000);
  }
  function clean() {
    expect(counts.size).toBeGreaterThan(0);
    for (const [resource, count] of counts) expect(count, `${resource.type} ${resource.name}`).toBe(1);
  }
  return { own, inspect, clean };
}

function finite(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.matrixWorld.elements.every(Number.isFinite)) throw Error(`Non-finite matrix: ${o.name}`);
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat()) {
      if (!(m.opacity >= 0 && m.opacity <= 1)) throw Error(`Opacity: ${o.name}`);
      if (m.transparent && m.depthWrite) throw Error(`Transparent depth write: ${o.name}`);
      if (m.color && !m.color.toArray().every((n: number) => n >= 0 && n <= 1)) throw Error(`HDR: ${o.name}`);
      if (m.emissive && !(m.emissiveIntensity >= 0 && m.emissiveIntensity <= 2)) throw Error(`Glow: ${o.name}`);
    }
  });
}

describe('Wave 4A: real AnimeCombat clock, pooled geometry and cancellation', () => {
  it.each(actions)('%s: expires at scaled speed, cancels cleanly and rejects malformed casts', (action) => {
    expect(WAVE4A_SPELLS.has(action)).toBe(true);
    expect(HIGH_SPELLS.has(action)).toBe(true);
    const fx = new AnimeCombat();
    const resources = audit();
    fx.highSpell({ action, from: bad, at });
    fx.highSpell({ action, from, at: bad });
    expect(fx.vfxGroup.children).toHaveLength(0);
    for (const speed of [1, 1.5, 2]) {
      fx.highSpell({ action, from, at, speed, targets, radius: 90 });
      resources.inspect(fx.vfxGroup);
      expect(fx.vfxGroup.children.every((o) => o.name.startsWith(`vfx:${action}:`))).toBe(true);
      finite(fx.vfxGroup);
      for (let frame = 1; frame <= 90; frame++) {
        fx.tick(1 / (60 * speed), camera);
        finite(fx.vfxGroup);
        if (frame === 30) expect(fx.vfxGroup.children.length).toBeGreaterThan(0);
      }
      expect(fx.vfxGroup.children).toHaveLength(0);
    }
    fx.highSpell({ action, from: at, at, targets: [bad, at], radius: Number.NaN, speed: Number.NaN });
    resources.inspect(fx.vfxGroup);
    for (const dt of [-1, Number.NaN, 0.13]) fx.tick(dt, camera);
    finite(fx.vfxGroup);
    fx.dispose();
    fx.dispose();
    expect(fx.vfxGroup.children).toHaveLength(0);
    resources.clean();
  });

  it('routes Wave 4A action declarations through the generic presenter and the particle clock', async () => {
    const session = createMockSession('combat');
    const particles = createParticleSystem();
    const auras = createAuras(particles);
    const noop = () => {};
    const api: PresentApi = {
      session,
      particles,
      auras,
      character: () => undefined,
      prop: () => undefined,
      point: (id, where) => (id === 'kairen' ? from : at).clone().setY(where === 'feet' ? 0 : 1.05),
      projectiles: { group: new THREE.Group(), fire: async () => {}, update: noop, dispose: noop },
      surfaces: { create: noop, change: noop, remove: async () => {} },
      faceToward: noop,
      setVisible: noop,
      refreshEquipment: noop,
      shake: noop,
      flash: noop,
      wait: async () => {},
      focus: noop,
    };
    const presenter = createPresenter(api, {}, { followTurns: false, speed: 1 });
    try {
      for (const [i, action] of actions.entries()) {
        const self = ['timeStop', 'wish', 'swiftQuiver'].includes(action);
        const zone = [
          'meteorSwarm',
          'stormOfVengeance',
          'weird',
          'bladeOfDisaster',
          'dragonCompanion',
          'conjureVolley',
        ].includes(action);
        await presenter.present([
          {
            seq: i + 1,
            t: 'actionDeclared',
            actor: 'kairen',
            action,
            slotLevel: fifthCircle.includes(action) ? 5 : 9,
            targets: self ? {} : zone ? { point: at } : { entities: ['target'] },
          },
        ]);
        const group = particles.combat?.vfxGroup;
        expect(
          group?.children.some((o) => o.name.startsWith(`vfx:${action}:`)),
          action,
        ).toBe(true);
        particles.update(2, camera, 450);
        expect(group?.children).toHaveLength(0);
      }
      const centers = targets.slice(0, 4);
      await presenter.present([
        {
          seq: actions.length + 1,
          t: 'actionDeclared',
          actor: 'kairen',
          action: 'meteorSwarm',
          slotLevel: 9,
          targets: { points: centers },
        },
      ]);
      particles.update(0.5, camera, 450);
      const bursts = particles.combat?.vfxGroup.children.filter((o) => o.name.startsWith('vfx:meteorSwarm:eruption:'));
      expect(bursts?.map((o) => o.position.toArray())).toEqual(centers.map((p) => p.toArray()));
    } finally {
      presenter.cancel();
      auras.clear();
      particles.dispose();
      session.dispose?.();
    }
  });

  it('lands four meteors together, with one borrowed ring and no early aftershock', () => {
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'meteorSwarm', from, at });
    const parts = (kind: string) => fx.vfxGroup.children.filter((o) => o.name.startsWith(`vfx:meteorSwarm:${kind}:`));
    const meteors = parts('meteor');
    expect(meteors).toHaveLength(4);
    const positions = meteors.map((m) => m.position.clone());
    fx.tick(0.33, camera);
    for (const [i, p] of positions.entries()) {
      const m = meteors[i] as THREE.Mesh;
      expect(m.position.y).toBeLessThan(p.y);
      expect(m.position.x).not.toBe(p.x);
    }
    expect(parts('eruption').some((o) => o.visible)).toBe(false);
    fx.tick(0.16, camera);
    expect(parts('meteor')).toHaveLength(0);
    expect(parts('eruption').filter((o) => o.visible)).toHaveLength(4);
    expect(new Set(parts('shock').map((o) => (o as THREE.Mesh).geometry)).size).toBe(1);
    fx.dispose();
  });

  it('holds both clock hands still for a beat, then releases them', () => {
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'timeStop', from, at });
    const hands = fx.vfxGroup.children.filter((o) => o.name.includes(':hand:'));
    expect(hands).toHaveLength(2);
    fx.tick(0.57, camera);
    const before = hands.map((o) => o.rotation.z);
    fx.tick(0.44, camera);
    expect(hands.map((o) => o.rotation.z)).toEqual(before);
    fx.tick(0.22, camera);
    expect(hands.map((o) => o.rotation.z)).not.toEqual(before);
    fx.dispose();
  });
});

it.each(['ironGolem', 'stormGiant', 'fireGiant', 'adultGoldDragon', 'adultRedDragon'] as const)(
  'renders the active True Polymorph %s form with its own animated aura',
  (form) => {
    const session = createMockSession('combat');
    const hero = session.getState().entities.kairen;
    expect.assert(hero);
    const creature: Creature = {
      ...hero,
      statuses: [
        {
          id: 'shape',
          statusId: 'polymorph',
          sourceId: hero.id,
          appliedSeq: 1,
          duration: 'concentration',
          params: { form },
        },
      ],
    };
    expect(wildShapeFormOf(creature)).toBe(form);
    const mats = createMaterialFactory('toon');
    const view = createWildShapeCharacter(null, mats, creature, form);
    try {
      expect(view.key).toBe(`beast:${form}`);
      const key = `legendary:poly${form.charAt(0).toUpperCase()}${form.slice(1)}:`;
      const aura = view.model.getObjectsByProperty('type', 'Mesh').find((o) => o.name.startsWith(key));
      expect.assert(aura);
      view.root.updateMatrixWorld(true);
      const before = aura.matrix.clone();
      view.animator.update(0.33);
      view.root.updateMatrixWorld(true);
      expect(aura.matrix.equals(before)).toBe(false);
    } finally {
      view.dispose();
      mats.dispose();
      session.dispose?.();
    }
  },
);

const models = [
  ['bladeOfDisasterToken', 'rift-blade'],
  ['ancientMagmaWyrm', 'horn-crown'],
  ['eclipseArchlich', 'phylactery'],
  ['pitFiendSovereign', 'infernal-maul'],
  ['astralStarTitan', 'star-spear'],
] as const;

it.each(models)(
  '%s: procedural routing, animated signature, death, palette and per-view ownership',
  async (id, signature) => {
    const resolve = id === 'bladeOfDisasterToken' ? proceduralSummonIdOf : proceduralBossIdOf;
    const modelKey = `proc:${id}`;
    expect(resolve({ modelKey: id })).toBe(id);
    expect(resolve({ modelKey })).toBe(id);
    expect(resolve({ templateId: id, modelKey: 'wolf' })).toBe(id);
    if (id === 'bladeOfDisasterToken') expect(resolve({ modelKey: `proc:summon:${id}` })).toBe(id);
    for (const mode of ['flat', 'toon', 'pbr'] as const) {
      const palette = audit();
      const mats = createMaterialFactory(mode, () => (_, material) => palette.own(material));
      palette.own(mats.toonRamp);
      const resources = audit();
      const c = { id, templateId: id, modelKey } as Creature;
      const view = createCharacter(null, mats, c, {} as GameState);
      expect(view.def).toBe(CHARACTER_DEFS[id]);
      expect(view.def).toBe(characterDefFor(c).def);
      expect(view.key).toBe(`summon:${id}`);
      expect(view.model.getObjectByName(`summon:${id}:${signature}`)).toBeDefined();
      const aura = view.model.getObjectsByProperty('type', 'Mesh').find((o) => o.name.startsWith(`legendary:${id}:`));
      expect.assert(aura);
      resources.inspect(view.root);
      finite(view.root);
      setSkinBatch(view.model, false);
      setSkinBatch(view.model, true);
      const initial = aura.matrix.clone();
      view.animator.update(0.33);
      view.animator.update(Number.NaN);
      view.animator.update(Number.POSITIVE_INFINITY);
      finite(view.root);
      expect(aura.matrix.equals(initial)).toBe(false);
      for (const action of ['spawn', 'attack_heavy', 'channel', 'beast_roar', 'death'] as const) {
        const handle = view.animator.play(action);
        for (let i = 0; i < 40; i++) {
          view.animator.update(1 / 60);
          finite(view.root);
        }
        expect(view.animator.busy).toBe(false);
        await Promise.all([handle.impact, handle.done]);
      }
      expect(aura.visible).toBe(false);
      const pending = view.animator.play('spawn');
      view.dispose();
      view.dispose();
      await pending.done;
      resources.clean();
      mats.dispose();
      palette.clean();
    }
  },
);
