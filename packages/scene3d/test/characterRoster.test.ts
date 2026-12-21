import { createSession } from '@luprodo/game';
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AssetLoader } from '../src/assets';
import { pieceInfo } from '../src/buildMap';
import { createCharacterSet } from '../src/characters';
import {
  CHARACTER_DEFS,
  characterDefFor,
  createCharacter,
  createWildShapeCharacter,
  SPIRITUAL_WEAPON_DEF,
} from '../src/characters/loadCharacter';
import { createMaterialFactory } from '../src/materials/palette';
import { disposeObject3D } from '../src/scene3d';

// The live session loads STAGE0_PACKS, unlike the reduced mock/checkpoint bundle.
function buildDefaultBundle() {
  const session = createSession({ autoAi: false });
  const bundle = session.content;
  session.dispose();
  return bundle;
}

it('resolves every default creature and second-spawn variant without the rogue fallback', () => {
  const bundle = buildDefaultBundle();
  for (const creature of Object.values(bundle.creatures)) {
    const { modelKey } = creature;
    for (const id of ['first', 'second2']) {
      const { key, def } = characterDefFor({ id, modelKey });
      const alt = `${modelKey}:b`;
      expect(key, creature.id).toBe(id === 'second2' && CHARACTER_DEFS[alt] ? alt : modelKey);
      expect(def, creature.id).toBe(key === 'spiritual-weapon' ? SPIRITUAL_WEAPON_DEF : CHARACTER_DEFS[key]);
    }
  }
});

function rig() {
  const scene = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = 'head';
  const chest = new THREE.Bone();
  chest.name = 'chest';
  chest.add(bone);
  scene.add(chest);
  const geometry = new THREE.BoxGeometry();
  const n = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(
      Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
      4,
    ),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.name = 'skin';
  mesh.bind(new THREE.Skeleton([bone]));
  scene.add(mesh);
  const assets = { get: () => ({ scene, animations: [] }), has: () => false } as unknown as AssetLoader;
  return { scene, mesh, assets };
}

function trackSkin(root: THREE.Object3D) {
  const mesh = root.getObjectByName('skin') as THREE.SkinnedMesh;
  const sk = mesh.skeleton;
  sk.computeBoneTexture();
  expect.assert(sk.boneTexture);
  return { skeleton: vi.spyOn(sk, 'dispose'), texture: vi.spyOn(sk.boneTexture, 'dispose') };
}

describe('skinned resource lifetime', () => {
  it.each(['remove', 'teardown'])('frees only the outgoing form on swap and both remaining rigs on %s', (end) => {
    const session = createSession({ autoAi: false });
    const { scene, assets, mesh } = rig();
    const source = vi.spyOn(mesh.skeleton, 'dispose');
    const mats = createMaterialFactory('toon');
    const actor = structuredClone(session.getState().entities.kairen as Creature);
    actor.equipment = {};
    const state = { ...session.getState(), entities: { [actor.id]: actor } };
    const characters = createCharacterSet({
      session,
      parent: new THREE.Group(),
      presenting: () => false,
      auras: { add: vi.fn(), remove: vi.fn(), removeAll: vi.fn(), clear: vi.fn(), update: vi.fn() },
      create: (c, state) => createCharacter(assets, mats, c, state),
      createWildShape: (c, form) => createWildShapeCharacter(assets, mats, c, form),
    });
    const sync = () => {
      characters.syncEntities(state, true);
      const view = characters.get(actor.id);
      expect.assert(view);
      return trackSkin(view.model);
    };
    const human = sync();
    const shape = {
      id: 'shape',
      statusId: 'wildShape',
      sourceId: actor.id,
      appliedSeq: 1,
      duration: 'permanent',
    } as const;
    actor.statuses = [{ ...shape, params: { form: 'wolf' } }];
    const wolf = sync();
    actor.statuses = [{ ...shape, params: { form: 'direWolf' } }];
    const dire = sync();
    expect(wolf.texture).toHaveBeenCalledOnce();
    expect(human.skeleton).not.toHaveBeenCalled();
    expect(dire.skeleton).not.toHaveBeenCalled();
    if (end === 'remove') characters.syncEntities({ ...state, entities: {} }, true);
    characters.dispose();
    for (const form of [human, wolf, dire]) {
      expect(form.skeleton).toHaveBeenCalledOnce();
      expect(form.texture).toHaveBeenCalledOnce();
    }
    expect(source).not.toHaveBeenCalled();
    mats.dispose();
    disposeObject3D(scene);
    session.dispose();
  });
  it('disposes a shared prop skeleton once and computes safe bounds with and without a rig', () => {
    const { scene, mesh } = rig();
    scene.add(mesh.clone());
    const tracked = trackSkin(scene);
    expect(pieceInfo(scene).box.isEmpty()).toBe(false);
    expect(mesh.boundingSphere?.radius).toBeGreaterThan(0);
    disposeObject3D(scene);
    expect(tracked.skeleton).toHaveBeenCalledOnce();
    expect(tracked.texture).toHaveBeenCalledOnce();
    const unbound = new THREE.SkinnedMesh(new THREE.BoxGeometry());
    expect(pieceInfo(unbound).box.isEmpty()).toBe(false);
    disposeObject3D(unbound);
  });
});
