import { readFileSync } from 'node:fs';
import { createMockSession } from '@luprodo/game';
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { AssetLoader } from '../src/assets';
import { createCharacterSet } from '../src/characters';
import { Animator } from '../src/characters/animator';
import { createCharacter, createWildShapeCharacter } from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { disposeObject3D } from '../src/scene3d';

let assets: AssetLoader;
beforeAll(async () => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }));
  const file = readFileSync(new URL('../../../apps/web/public/assets/oga-animated-wolf/wolf.glb', import.meta.url));
  const wolf = await loader.parseAsync(new Uint8Array(file).buffer, '');
  const human = { scene: new THREE.Group(), animations: [] };
  assets = {
    get: (key: string) => (key === 'oga-animated-wolf/wolf' ? wolf : human),
    has: () => false,
    dispose: () => disposeObject3D(wolf.scene),
  } as unknown as AssetLoader;
});
afterAll(() => assets.dispose());

it.each(['wolf', 'dire-wolf', 'wildShape:wolf', 'wildShape:direWolf'])(
  '%s gallops on walk and dash immediately after spawn and again after stopping',
  (key) => {
    const session = createMockSession('combat');
    const wildShape = key.startsWith('wildShape:');
    const actor = structuredClone(session.getState().entities[wildShape ? 'kairen' : 'wolf'] as Creature);
    if (wildShape) {
      actor.classes = [{ classId: 'druid', level: 4 }];
      actor.equipment = {};
      actor.statuses = [
        {
          id: 'shape',
          statusId: 'wildShape',
          sourceId: actor.id,
          appliedSeq: 1,
          duration: 'permanent',
          params: { form: key.slice('wildShape:'.length) },
        },
      ];
    } else {
      actor.templateId = key === 'wolf' ? 'wolf' : 'direWolf';
      actor.modelKey = key;
    }
    const state = { ...session.getState(), entities: { [actor.id]: actor } };
    const mats = createMaterialFactory('toon');
    const characters = createCharacterSet({
      session,
      parent: new THREE.Group(),
      auras: { add: vi.fn(), remove: vi.fn(), removeAll: vi.fn(), clear: vi.fn(), update: vi.fn() },
      presenting: () => false,
      create: (c, s) => createCharacter(assets, mats, c, s),
      createWildShape: (c, form) => createWildShapeCharacter(assets, mats, c, form),
    });
    const live = vi.spyOn(session.live, 'get');
    try {
      characters.syncEntities(state, false);
      const view = characters.get(actor.id);
      expect.assert(view);
      expect(view.key).toBe(key);
      const skin = view.meshes.find((m): m is THREE.SkinnedMesh => m instanceof THREE.SkinnedMesh);
      const fore = skin?.skeleton.getBoneByName('epaule_L');
      const hind = skin?.skeleton.getBoneByName('hanche_R');
      expect.assert(fore && hind);
      for (const kind of ['walk', 'dash'] as const) {
        live.mockReturnValue({ pos: actor.pos, facing: 0, moving: true, kind, progress: 0.3 });
        characters.update(0.2, state);
        const shoulder = fore.quaternion.clone();
        const hip = hind.quaternion.clone();
        characters.update(0.16, state);
        expect(shoulder.angleTo(fore.quaternion)).toBeGreaterThan(0.3);
        expect(hip.angleTo(hind.quaternion)).toBeGreaterThan(0.3);
        expect(view.animator.state).toBe(kind === 'walk' ? 'walk' : 'run');
        live.mockReturnValue({ pos: actor.pos, facing: 0, moving: false, progress: 1 });
        characters.update(0.2, state);
        expect(view.animator.state).toBe('idle');
      }
      const standing = view.model.position.clone();
      const scale = view.model.scale.clone();
      actor.statuses.push({ id: 'trip', statusId: 'prone', sourceId: actor.id, appliedSeq: 2, duration: 'permanent' });
      characters.snap(state);
      const prone = view.model.position.clone();
      expect(view.model.rotation.z).toBeGreaterThan(1);
      for (let i = 0; i < 20; i++) characters.update(0.05, state);
      characters.snap(state);
      expect(view.model.scale.equals(scale)).toBe(true);
      expect(view.model.position.distanceTo(prone)).toBeLessThan(1e-6);
      actor.statuses.pop();
      characters.snap(state);
      expect(view.model.position.distanceTo(standing)).toBeLessThan(1e-6);
      expect(view.model.rotation.z).toBe(0);
    } finally {
      characters.dispose();
      mats.dispose();
      live.mockRestore();
    }
  },
);

it('keeps aliased one-shots independent from base loops and preserves stride across walk/run', async () => {
  const idle = new THREE.AnimationClip('Idle', 1, []);
  const stride = new THREE.AnimationClip('Stride', 1, []);
  const animator = new Animator(new THREE.Group(), [idle, stride], {
    idle: { clip: 'Idle' },
    spawn: { clip: 'Idle' },
    walk: { clip: 'Stride' },
    run: { clip: 'Stride', timeScale: 2 },
    jump: { clip: 'Stride' },
  });
  animator.setBase('idle');
  const spawn = animator.play('spawn');
  animator.update(0.5);
  animator.setBase('walk');
  animator.update(0.6);
  expect(animator.busy).toBe(false);
  await spawn.done;
  animator.update(0.2);
  const loop = animator.mixer.existingAction(stride);
  expect.assert(loop);
  expect(loop.getEffectiveWeight()).toBe(1);
  animator.setBase('run');
  animator.update(0.05);
  expect(loop.time).toBeCloseTo(0.9);
  const jump = animator.play('jump');
  animator.update(1.1);
  expect(animator.busy).toBe(false);
  await jump.done;
  animator.update(0.2);
  expect(loop.isRunning()).toBe(true);
  expect(loop.getEffectiveWeight()).toBe(1);

  // The inverse order must also work: a new base matches a one-shot already in flight.
  animator.setBase('idle');
  animator.update(0.2);
  const landing = animator.play('jump');
  animator.update(0.25);
  animator.setBase('walk');
  animator.update(0.8);
  expect(animator.busy).toBe(false);
  await landing.done;
  expect(animator.state).toBe('walk');
  animator.dispose();
});
