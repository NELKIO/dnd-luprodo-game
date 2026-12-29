import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createSession } from '@luprodo/game';
import type { Creature, TargetSpec } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { characterDefFor, createCharacter, proceduralBossIdOf } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { createPresenter, type PresentApi } from '../src/present';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { HIGH_SPELLS } from '../src/vfx/highSpells';
import { createParticleSystem } from '../src/vfx/particles';

const monsters = [
  'orcBerserker',
  'cultistPyromancer',
  'minotaurCharger',
  'wraithReaper',
  'stoneGargoyle',
  'manticoreHunter',
  'flameElemental',
  'trollRegenerator',
  'boneGolem',
  'abyssalHydra',
  'deathKnightMarshal',
  'chronoArchon',
];
const effects = [
  'minotaurGore',
  'wraithLifeDrain',
  'wraithShadowStep',
  'gargoyleSwoop',
  'manticoreTailSpikes',
  'flameElementalTouch',
  'flameElementalFlare',
  'boneShardsVolley',
  'hydraAcidBreath',
  'deathKnightHellfireOrb',
  'chronoTimeBolt',
  'chronoTemporalStasis',
  'chronoRewind',
];
const actions = [
  ...effects,
  'orcGreataxe',
  'orcAggressive',
  'cultistFireWave',
  'minotaurGreataxe',
  'gargoyleClaws',
  'manticoreBite',
  'trollClaws',
  'trollBite',
  'boneColossusSlam',
  'hydraMultiBite',
  'deathKnightRuneblade',
  'deathKnightParry',
];

it('resolves all painterly portraits and action icons before the art index loads', async () => {
  const modulePath = new URL('../../ui/src/art.tsx', import.meta.url).href;
  const { createArt } = await import(modulePath);
  const art = createArt({}, '/assets', 'painted');
  const decode = spawnSync('dwebp', ['-version']).status === 0;
  function read(url: string) {
    const bytes = readFileSync(new URL(`../../../apps/web/public${url}`, import.meta.url));
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    return bytes;
  }
  for (const id of monsters) {
    const url = art.portrait(id);
    expect(url?.split('?')[0]).toBe(`/assets/portraits/${id}.webp`);
    const bytes = read(url);
    expect(bytes.toString('ascii', 12, 16)).toBe('VP8 ');
    expect(bytes.toString('hex', 23, 26)).toBe('9d012a');
    expect([bytes.readUInt16LE(26), bytes.readUInt16LE(28)]).toEqual([512, 512]);
    if (decode) {
      const image = spawnSync('dwebp', ['-quiet', '-ppm', '-o', '-', '--', '-'], { input: bytes });
      expect(image.status, `${id}: ${image.stderr}`).toBe(0);
      expect(image.stdout.length).toBeGreaterThan(512 * 512 * 3);
    }
  }
  for (const id of actions) {
    const url = art.icon(id);
    expect(url, id).toMatch(/^\/assets\/icons\/\w+\.webp$/);
    expect(art.icon(id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))).toBe(url);
    read(url);
  }
});

type Resource = THREE.BufferGeometry | THREE.Material | THREE.Texture;
function audit() {
  const counts = new Map<Resource, number>();
  function track(r: Resource) {
    if (counts.has(r)) return;
    counts.set(r, 0);
    r.addEventListener('dispose', () => counts.set(r, (counts.get(r) ?? 0) + 1));
  }
  function inspect(root: THREE.Object3D) {
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes.push(o);
      track(o.geometry);
      const g: THREE.BufferGeometry = o.geometry;
      expect(g.attributes.position?.count, o.name).toBeGreaterThan(0);
      for (const attr of Object.values(g.attributes)) expect(attr.array.every(Number.isFinite), o.name).toBe(true);
      for (const mat of [o.material].flat()) {
        track(mat);
        for (const value of Object.values(mat)) if (value instanceof THREE.Texture) track(value);
      }
    });
    expect(meshes.length).toBeGreaterThan(1);
    return meshes;
  }
  function clean() {
    for (const [r, n] of counts) expect(n, `${r.type} ${r.name}`).toBe(1);
  }
  return { track, inspect, counts, clean };
}
function finite(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    expect(o.matrixWorld.elements.every(Number.isFinite), o.name).toBe(true);
    if (o instanceof THREE.Mesh)
      for (const m of [o.material].flat()) {
        expect(m.opacity, o.name).toBeGreaterThanOrEqual(0);
        expect(m.opacity, o.name).toBeLessThanOrEqual(1);
      }
  });
}

it('loads the live roster without GLTF, articulates the silhouettes and releases all owned and shared resources', () => {
  const session = createSession({ autoAi: false });
  const state = session.getState();
  const resources = audit();
  const mats = createMaterialFactory('toon', () => (_kind, m) => resources.track(m));
  resources.track(mats.toonRamp);
  const silhouettes = new Set<string>();
  try {
    for (const id of monsters) {
      const template = session.content.creatures[id];
      expect.assert(template, id);
      expect(template.portrait).toBe(id);
      const c = { ...state.entities.kairen, id: `${id}-2`, templateId: id, modelKey: template.modelKey } as Creature;
      expect(characterDefFor(c).def.rig, id).toBe('procedural');
      expect(proceduralBossIdOf({ modelKey: `proc:${id}` })).toBe(id);
      const view = createCharacter(null, mats, c, state);
      const meshes = resources.inspect(view.root);
      const visible = meshes.filter((m) => m !== view.collider && !m.name.startsWith('legendary:'));
      silhouettes.add(visible.map((m) => m.geometry.getAttribute('position').count).join(','));
      finite(view.root);
      const initial = visible.map((m) => m.matrixWorld.clone());
      const aura = meshes.find((m) => m.name.startsWith(`legendary:${id}:`));
      if ((template.cr ?? 0) >= 8 || id === 'wraithReaper' || id === 'flameElemental') expect(aura, id).toBeDefined();
      const before = aura?.matrix.clone();
      const necks = visible.filter((m) => m.name.includes(':neck:'));
      if (id === 'abyssalHydra') expect(necks).toHaveLength(3);
      const rings = visible.filter((m) => m.name.includes(':astrolabe:'));
      if (id === 'chronoArchon') expect(rings).toHaveLength(2);
      const pivots = [...necks, ...rings].map((m) => m.parent as THREE.Object3D);
      const poses = pivots.map((o) => o.matrix.clone());
      view.animator.update(0.319);
      view.animator.update(Number.NaN);
      finite(view.root);
      expect(
        visible.some((m, i) => !initial[i]?.equals(m.matrixWorld)),
        id,
      ).toBe(true);
      if (before && aura) expect(aura.matrix.equals(before), id).toBe(false);
      for (const [i, pivot] of pivots.entries()) expect(poses[i]?.equals(pivot.matrix)).toBe(false);
      for (const action of ['walk', 'attack_melee', 'cast', 'death'] as const) {
        view.animator.play(action);
        for (const dt of [0.19, 0.12, 0.65]) {
          view.animator.update(dt);
          finite(view.root);
        }
      }
      if (aura) expect(aura.visible).toBe(false);
      view.dispose();
      view.dispose();
      expect(resources.counts.get(mats.toonRamp)).toBe(0);
    }
    expect(silhouettes.size).toBe(monsters.length);
  } finally {
    mats.dispose();
    session.dispose();
  }
  resources.clean();
});

it('routes save and automatic actions through the live presenter and particle clock', async () => {
  const session = createSession({ autoAi: false });
  const particles = createParticleSystem();
  const auras = createAuras(particles);
  const noop = () => {};
  const api: PresentApi = {
    session,
    particles,
    auras,
    character: () => undefined,
    prop: () => undefined,
    point: (id, where) => new THREE.Vector3(id === 'kairen' ? 0 : 4, where === 'feet' ? 0 : 1, 0),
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
  const camera = new THREE.PerspectiveCamera();
  const point = new THREE.Vector3(4, 0, 0);
  try {
    const casts: [string, TargetSpec][] = [
      ['wraithShadowStep', { point }],
      ['gargoyleSwoop', { entities: ['target'] }],
      ['flameElementalFlare', {}],
      ['boneShardsVolley', {}],
      ['hydraAcidBreath', { direction: new THREE.Vector3(1, 0, 0) }],
      ['deathKnightHellfireOrb', { point }],
      ['chronoTemporalStasis', { entities: ['target'] }],
      ['chronoRewind', { entities: ['target'] }],
    ];
    for (const [i, [action, targets]] of casts.entries()) {
      await presenter.present([{ seq: i + 1, t: 'actionDeclared', actor: 'kairen', action, targets }]);
      const group = particles.combat?.vfxGroup;
      expect(
        group?.children.some((m) => m.name.startsWith(`vfx:${action}:`)),
        action,
      ).toBe(true);
      particles.update(2, camera, 450);
      expect(group?.children).toHaveLength(0);
    }
  } finally {
    presenter.cancel();
    auras.clear();
    particles.dispose();
    session.dispose();
  }
});

describe('Bestiary signatures on the combat clock', () => {
  it.each(effects)('%s moves, expires at scaled speed and cancels without leaks', (action) => {
    expect(HIGH_SPELLS.has(action)).toBe(true);
    const from = new THREE.Vector3(-3, 1, 1);
    const at = new THREE.Vector3(2, 1, -1);
    const camera = new THREE.PerspectiveCamera();
    const fx = new AnimeCombat();
    for (const cancel of [false, true]) {
      const auditFx = audit();
      fx.highSpell({ action, from, at: cancel ? from : at, radius: cancel ? Number.NaN : 6, speed: 2 });
      const meshes = auditFx.inspect(fx.vfxGroup);
      expect(meshes.every((m) => m.name.startsWith(`vfx:${action}:`))).toBe(true);
      if (action === 'manticoreTailSpikes') expect(meshes.filter((m) => m.name.includes(':spike:'))).toHaveLength(3);
      finite(fx.vfxGroup);
      const poses = meshes.map((m) => m.matrix.clone());
      fx.tick(0.09, camera);
      finite(fx.vfxGroup);
      expect(meshes.some((m, i) => m.visible && !poses[i]?.equals(m.matrix))).toBe(true);
      if (cancel) fx.cancel();
      else
        for (let j = 0; j < 36; j++) {
          fx.tick(1 / 60, camera);
          finite(fx.vfxGroup);
        }
      expect(fx.vfxGroup.children).toHaveLength(0);
      auditFx.clean();
    }
    fx.dispose();
    fx.dispose();
  });
});
