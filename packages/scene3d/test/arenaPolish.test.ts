import { createSession } from '@luprodo/game';
import { compileMap } from '@luprodo/rules';
import * as THREE from 'three';
import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';
import { buildArena } from '../src/arena';
import { buildBackdrop } from '../src/backdrop';
import type { KitContext } from '../src/buildMap';
import { createMaterialFactory } from '../src/materials/palette';
import { createProp } from '../src/props';
import { disposeObject3D } from '../src/scene3d';

const session = createSession({ checkpoint: 'combat', autoAi: false });
const root = new THREE.Group();
let kc: KitContext;
beforeEach(() => {
  kc = { mats: createMaterialFactory('toon') } as KitContext;
});
afterEach(() => {
  const seen = new Set<object>();
  disposeObject3D(root, seen);
  root.clear();
  kc.mats.dispose(seen);
});
afterAll(() => session.dispose());

function arena(id: string) {
  const def = session.content.maps[id];
  if (!def) throw new Error(id);
  const map = compileMap(def);
  root.add(buildArena(map, kc));
  return map;
}

it('academy rays dissolve at all four edges while the exterior seals stay dimmer than the dais', () => {
  const map = arena('academyHall');
  const rays = root.getObjectByName('academy:rays') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  const uv = rays.geometry.getAttribute('uv'),
    rgba = rays.geometry.getAttribute('color');
  expect(rgba.itemSize).toBe(4);
  expect(rays.material.depthWrite).toBe(false);
  let peak = 0;
  for (let i = 0; i < uv.count; i++) {
    if ([0, 1].includes(uv.getX(i)) || [0, 1].includes(uv.getY(i))) expect(rgba.getW(i)).toBe(0);
    peak = Math.max(peak, rgba.getW(i));
  }
  expect(peak).toBeGreaterThan(0.8);
  const stage = buildBackdrop(map, kc.mats);
  const pos = stage.windows.geometry.getAttribute('position'),
    colors = stage.windows.geometry.getAttribute('color');
  let sealBlue = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < -9) sealBlue = Math.max(sealBlue, colors.getZ(i));
  expect(sealBlue).toBeGreaterThan(0);
  expect(sealBlue).toBeLessThanOrEqual(0.61);
  stage.dispose();
});

it('both forge grates leave openings above the quenchable pools in the single inlay batch', () => {
  const map = arena('eclipseForge');
  const grate = root.getObjectByName('inlays:eclipseForge') as THREE.Mesh;
  for (const z of [-1.5, map.def.size.d + 1.5]) {
    const height = (x: number) =>
      new THREE.Raycaster(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0)).intersectObject(grate)[0]?.point.y;
    expect(height(map.def.size.w / 2)).toBeGreaterThan(0);
    expect(height(map.def.size.w / 2 + 0.38)).toBeLessThan(-1);
  }
});

it('prism fans vary by prop ID, reproduce on load, and stay fitted to the same blocker', () => {
  const map = session.map;
  const fan = (id: string) => {
    const view = createProp(
      kc,
      map,
      {
        kind: 'spireCrystal',
        id,
        rotY: 0,
        pos: { x: 0, y: 0, z: 0 },
        blocks: { min: { x: -0.7, y: 0, z: -0.7 }, max: { x: 0.7, y: 2.7, z: 0.7 } },
      },
      {},
    );
    const size = new THREE.Box3().setFromObject(view.collider).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(1.4);
    expect(size.y).toBeCloseTo(2.7);
    expect(size.z).toBeCloseTo(1.4);
    const positions = view.meshes[0]?.geometry.getAttribute('position').array.slice();
    view.dispose();
    return positions;
  };
  expect(fan('first')).toEqual(fan('first'));
  expect(fan('first')).not.toEqual(fan('second'));
});

it.each(['provincialRoad', 'caravanAmbush'])(
  '%s keeps tree roots centred while the layered canopy overhangs its blocker',
  (id) => {
    const map = arena(id);
    const tree = map.def.props.find((p) => p.kind === 'tree');
    expect.assert(tree?.blocks);
    const view = createProp(kc, map, tree, {});
    root.add(view.root);
    const mesh = view.meshes[0];
    expect.assert(mesh);
    expect(mesh.position.x).toBeCloseTo(0);
    expect(mesh.position.z).toBeCloseTo(0);
    const size = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(tree.blocks.max.x - tree.blocks.min.x);
    expect(size.y).toBeCloseTo(tree.blocks.max.y - tree.blocks.min.y);
    expect(view.root.userData.occluder).toBe(true);
  },
);
