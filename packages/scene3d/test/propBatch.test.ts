import { readFileSync } from 'node:fs';
import { createSession } from '@luprodo/game';
import { disposeObject3D } from '@luprodo/render-core';
import { compileMap } from '@luprodo/rules';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createAssetLoader } from '../src/assets';
import { buildKit } from '../src/buildMap';
import { generateDecor } from '../src/decor';
import { mapKit } from '../src/kitMapping';
import { createMaterialFactory } from '../src/materials/palette';
import { createOcclusionCutaway } from '../src/occlusion';
import { batchArenaProps } from '../src/propBatch';
import { createProp, PROP_PROXY_LAYER } from '../src/props';

const session = createSession({ checkpoint: 'combat', autoAi: false });
const base = new URL('../../../apps/web/public/assets/', import.meta.url);
beforeAll(() => {
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async function (this: GLTFLoader, url) {
    const glb = readFileSync(new URL(url.replace(/^\/assets\//, ''), base));
    this.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }));
    const model = await this.parseAsync(new Uint8Array(glb).buffer, '');
    model.scene.traverse((m) => {
      if (m instanceof THREE.Mesh && !url.includes('Prop_Vine')) for (const mat of [m.material].flat()) mat.map = null;
    });
    return model;
  });
});
afterAll(() => {
  session.dispose();
  vi.restoreAllMocks();
});

async function arena(id: string) {
  const def = session.content.maps[id];
  if (!def) throw new Error(id);
  const map = compileMap(def);
  const assets = await createAssetLoader(
    '/assets',
    async () => new Response(readFileSync(new URL('catalog.json', base), 'utf8')),
  );
  const kc = { assets, mats: createMaterialFactory('pbr') };
  await Promise.all(['kaykit-dungeon/box_small', 'kaykit-dungeon/torch_mounted'].map((name) => assets.model(name)));
  const root = new THREE.Group();
  const kit = await buildKit(
    mapKit(map).filter((p) => p.piece.includes('/wall')),
    kc,
  );
  const decor = await buildKit(
    generateDecor(map, 1).placements.filter((p) => p.piece.includes('/Prop_Vine')),
    kc,
    'decor',
  );
  root.add(kit.group, decor.group);
  const props = def.props
    .filter((p) => ['crate', 'torch', 'desk', 'bookshelf', 'barrel_oil', 'brazier', 'banner_royal'].includes(p.kind))
    .map((p) => createProp(kc, map, p, {}));
  for (const p of props) root.add(p.root);
  const before = decor.meshes.length;

  const sync = batchArenaProps(root, props, kit.group, decor, kc, true);
  const cuts = createOcclusionCutaway(root);
  cuts.refresh();
  return {
    props,
    cuts,
    root,
    decor,
    sync,
    before,
    dispose() {
      cuts.dispose();
      const seen = new Set<object>();
      disposeObject3D(root, seen);
      kc.mats.dispose(seen);
      assets.dispose(seen);
    },
  };
}

it('academyHall instances solid props but retains each pick and fades just the intervening shelf', async () => {
  const { root, props, sync, cuts, dispose } = await arena('academyHall');
  try {
    for (const kind of ['bookshelf', 'desk', 'torch', 'brazier']) {
      const entries = props.filter((p) => p.kind === kind);
      expect(entries.length, kind).toBeGreaterThan(1);
      for (const p of entries)
        for (const mesh of p.meshes) expect(mesh.layers.isEnabled(PROP_PROXY_LAYER), mesh.name).toBe(true);
    }
    const shelves = props.filter((p) => p.kind === 'bookshelf');
    const first = shelves[0];
    const draw = root.getObjectByName('props:bookshelf:carved:bookshelf');
    if (!first || !(draw instanceof THREE.InstancedMesh)) throw new Error('No shelves');
    const at = first.root.position;
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(at.x, 5, at.z);
    cuts.update(0, cam, [at], 1);
    sync();
    expect(draw.count).toBe(shelves.length - 1);
    expect(first.collider.layers.isEnabled(0)).toBe(true);
    cuts.update(0, cam, [], 0);
    sync();
    expect(draw.count).toBe(shelves.length);
    first.setState({ destroyed: true });
    sync();
    expect(draw.count).toBe(shelves.length - 1);
    expect(first.collider.layers.mask).toBe(0);
    first.setState({}, true);
    sync();
    expect(draw.count).toBe(shelves.length);
    expect(first.collider.layers.isEnabled(PROP_PROXY_LAYER)).toBe(true);
  } finally {
    dispose();
  }
});

it('trialCourtyard merges actual vine GLBs by cutaway and removes only the broken barrel from the batch', async () => {
  const { root, props, sync, decor, before, dispose } = await arena('trialCourtyard');
  try {
    const ivy = decor.group.getObjectsByProperty('name', 'decor:ivy');
    expect(ivy.length).toBeGreaterThan(0);
    for (const mesh of ivy) {
      expect(mesh).toBeInstanceOf(THREE.Mesh);
      expect((mesh as THREE.Mesh).material).toMatchObject({ map: expect.any(THREE.Texture), alphaTest: 0.5 });
    }
    expect(ivy.length + decor.meshes.length).toBeLessThan(before);
    expect(new Set(ivy.map((m) => m.parent)).size).toBe(ivy.length);
    const barrels = props.filter((p) => p.kind === 'barrel_oil');
    const draw = root.getObjectByName('props:barrel_oil:barrel:staves');
    if (!(draw instanceof THREE.InstancedMesh)) throw new Error('No barrel batch');
    expect(draw.count).toBe(barrels.length);
    barrels[0]?.setState({ destroyed: true });
    sync();
    expect(draw.count).toBe(barrels.length - 1);
    barrels[0]?.setState({}, true);
    sync();
    expect(draw.count).toBe(barrels.length);
    for (const p of props)
      for (const mesh of p.meshes) expect(mesh.layers.isEnabled(PROP_PROXY_LAYER), `${p.id}:${mesh.name}`).toBe(true);
  } finally {
    dispose();
  }
});

it('throneHall south banners inherit the exact cutaway of their supporting wall', async () => {
  const { props, cuts, dispose } = await arena('throneHall');
  try {
    const south = props.filter((p) => p.id.startsWith('banner_s_'));
    expect(south.length).toBe(2);
    for (const p of south) {
      const wall = p.root.parent;
      expect(wall?.name).toContain('kit:occluder:wall_s_');
      const cam = new THREE.PerspectiveCamera();
      cam.position.set(p.root.position.x, 1, -3);
      cuts.update(0, cam, [{ x: cam.position.x, y: 0, z: 3 }], 1);
      const cloth = p.meshes[0]?.material as THREE.Material;
      expect(cloth.opacity).toBeCloseTo(0.28);
      expect(cloth.depthWrite).toBe(false);
    }
  } finally {
    dispose();
  }
});
