import type { CompiledMap } from '@luprodo/rules';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { KitContext } from '../src/buildMap';
import { BESTIARY12_MODELS, createBestiaryCharacter } from '../src/characters/bestiary12Models';
import {
  createProceduralBossCharacter,
  createProceduralFiendCharacter,
  PROCEDURAL_BOSS_DEFS,
  PROCEDURAL_FIEND_DEFS,
} from '../src/characters/highModels';
import type { CharacterView } from '../src/characters/loadCharacter';
import {
  createProceduralBeastCharacter,
  createProceduralSummonCharacter,
  PROCEDURAL_BEAST_DEFS,
  PROCEDURAL_SUMMON_DEFS,
  proceduralSummonIdOf,
} from '../src/characters/proceduralCreatures';
import { createWave2cBossCharacter, WAVE2C_BOSS_DEFS } from '../src/characters/wave2cModels';
import { createWave2dBossCharacter, WAVE2D_BOSS_DEFS } from '../src/characters/wave2dModels';
import { createWave4aCharacter, WAVE4A_MODELS } from '../src/characters/wave4aModels';
import { createMaterialFactory, type MaterialFactory } from '../src/materials/palette';
import { createProp } from '../src/props';

const keys = <T extends object>(table: T) => Object.keys(table) as (keyof T)[];
const cases: [string, (m: MaterialFactory) => CharacterView][] = [];
function roster<T extends string>(ids: T[], build: (m: MaterialFactory, c: { id: string }, id: T) => CharacterView) {
  for (const id of ids) cases.push([id, (m) => build(m, { id }, id)]);
}
roster(keys(WAVE4A_MODELS), createWave4aCharacter);
roster(keys(WAVE2D_BOSS_DEFS), createWave2dBossCharacter);
roster(keys(WAVE2C_BOSS_DEFS), createWave2cBossCharacter);
roster(keys(PROCEDURAL_BOSS_DEFS), createProceduralBossCharacter);
roster(keys(PROCEDURAL_FIEND_DEFS), createProceduralFiendCharacter);
roster(keys(BESTIARY12_MODELS), createBestiaryCharacter);
roster(keys(PROCEDURAL_BEAST_DEFS), createProceduralBeastCharacter);
roster(keys(PROCEDURAL_SUMMON_DEFS), createProceduralSummonCharacter);
for (const form of ['adultGoldDragon', 'adultRedDragon'] as const)
  cases.push([form, (m) => createWave2cBossCharacter(m, { id: form }, 'adultCrimsonDragon', undefined, form)]);

function audit(root: THREE.Object3D) {
  let draws = 0,
    triangles = 0,
    smooth = 0;
  const resources = new Map<THREE.BufferGeometry | THREE.Material | THREE.InstancedMesh, number>();
  function own(resource: THREE.BufferGeometry | THREE.Material | THREE.InstancedMesh) {
    if (resources.has(resource)) return;
    resources.set(resource, 0);
    const observe: { addEventListener(type: 'dispose', handler: () => void): void } = resource;
    observe.addEventListener('dispose', () => resources.set(resource, (resources.get(resource) ?? 0) + 1));
  }
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g: THREE.BufferGeometry = o.geometry;
    own(g);
    if (o instanceof THREE.InstancedMesh) own(o);
    for (const material of [o.material].flat()) own(material);
    const pos = g.getAttribute('position'),
      norm = g.getAttribute('normal');
    expect(pos.count, o.name).toBeGreaterThan(0);
    expect(norm.count, o.name).toBe(pos.count);
    expect(pos.array.every(Number.isFinite), o.name).toBe(true);
    for (let i = 0; i < norm.count; i++) {
      const length = norm.getX(i) ** 2 + norm.getY(i) ** 2 + norm.getZ(i) ** 2;
      if (!(length > 0.98 && length < 1.02)) throw Error(`${o.name}: invalid normal ${i}`);
    }
    if (!o.material.visible) return;
    draws++;
    triangles += ((g.index?.count ?? pos.count) / 3) * (o instanceof THREE.InstancedMesh ? o.count : 1);
    if (g.index && !o.name.startsWith('legendary:')) {
      const n = new THREE.Vector3(),
        m = new THREE.Vector3();
      for (let i = 0; i < g.index.count; i += 3) {
        const dot = n.fromBufferAttribute(norm, g.index.getX(i)).dot(m.fromBufferAttribute(norm, g.index.getX(i + 1)));
        if (dot > 0.45 && dot < 0.999) smooth++;
      }
    }
  });
  return {
    draws,
    triangles,
    smooth,
    clean() {
      for (const [r, n] of resources) expect(n, `${r.type} ${r.name}`).toBe(1);
    },
  };
}

it.each(cases)('%s has finite sculpted surfaces, a bounded rig and per-view ownership', (id, build) => {
  const mats = createMaterialFactory('pbr');
  const view = build(mats);
  try {
    const result = audit(view.root);
    expect(result.draws).toBeLessThanOrEqual(20);
    if (id in PROCEDURAL_BEAST_DEFS) {
      expect(result.draws).toBeLessThanOrEqual(10);
      expect(result.triangles).toBeGreaterThanOrEqual(800);
      expect(result.triangles).toBeLessThanOrEqual(2500);
    }
    expect(result.triangles).toBeLessThanOrEqual(6000);
    expect(result.smooth).toBeGreaterThan(0);
    const box = new THREE.Box3().setFromObject(view.collider);
    expect(box.max.y).toBeCloseTo(view.height, 4);
    expect(box.max.x).toBeCloseTo(view.def.radius, 4);
    const meshes = view.model.getObjectsByProperty('type', 'Mesh');
    if (id === 'abyssalHydra') expect(meshes.filter((o) => o.name.includes(':fanged-head:'))).toHaveLength(5);
    if (id === 'starspawnBeholder') {
      const eyes = meshes.filter((o) => o.name.includes(':stalk-eye-'));
      expect(new Set(eyes.map((o) => o.parent)).size).toBe(10);
      const poses = eyes.map((o) => o.parent?.quaternion.clone());
      view.animator.update(0.23);
      for (const [i, eye] of eyes.entries()) expect(eye.parent?.quaternion).not.toEqual(poses[i]);
    }
    if (/Dragon|Wyrm|draconicSpirit/.test(id)) {
      expect(result.draws).toBeLessThanOrEqual(15);
      expect(meshes.filter((o) => o.name.includes(':wing-veins:'))).toHaveLength(2);
      const jaw = meshes.find((o) => o.name.endsWith(':jaw'))?.parent;
      expect.assert(jaw);
      const before = jaw.rotation.x;
      view.animator.play('beast_roar');
      view.animator.update(0.23);
      expect(jaw.rotation.x).toBeGreaterThan(before + 0.2);
    }
    view.animator.update(0.17);
    view.root.updateMatrixWorld(true);
    for (const o of meshes) expect(o.matrixWorld.elements.every(Number.isFinite), o.name).toBe(true);
    view.dispose();
    view.dispose();
    result.clean();
  } finally {
    view.dispose();
    mats.dispose();
  }
});

it('resolves both obsidian names to the live legendary rig', () => {
  for (const modelKey of ['obsidianDragon', 'proc:obsidianDragon', 'proc:dragonObsidian'])
    expect(proceduralSummonIdOf({ modelKey })).toBe('youngObsidianDragon');
});

it.each([
  'spireChest',
  'spireBrazier',
  'spireVat',
  'spireCrystal',
  'spireShrine',
  'spireObelisk',
  'barrel_oil',
  'ladder',
  'arch',
  'brazier',
])('%s keeps its batches across state changes and releases its resources', (kind) => {
  const mats = createMaterialFactory('pbr');
  const kc = { mats, assets: { has: () => false } } as unknown as KitContext;
  const map = { def: { brushes: [] } } as unknown as CompiledMap;
  const view = createProp(kc, map, { kind, id: kind, pos: { x: 0, y: 0, z: 0 }, rotY: 0 }, {});
  const result = audit(view.root);
  expect(result.draws).toBeLessThanOrEqual(kind === 'arch' || kind === 'ladder' ? 1 : 3);
  const resources = view.meshes.map((m) => [m.geometry, m.material] as const);
  view.setState({ destroyed: true });
  if (kind.startsWith('spire') || kind === 'barrel_oil') expect(view.collider.visible).toBe(false);
  view.setState({ destroyed: false, open: true }, true);
  expect(view.collider.visible).toBe(true);
  view.update(0.25);
  view.meshes.forEach((m, i) => {
    expect(m.geometry).toBe(resources[i]?.[0]);
    expect(m.material).toBe(resources[i]?.[1]);
  });
  view.dispose();
  // Ordinary props leave geometry to the scene teardown. Spire props detach and clear their roots.
  view.root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
  mats.dispose();
  result.clean();
});

it('shares two curved, vertex-tinted batches across the grove and releases every instance', async () => {
  // Avoid a scene3d -> skin project reference cycle.
  const skin = new URL('../../skins/s4-pixel-3d/src/sakuraDecor.ts', import.meta.url).href;
  const { buildSakuraTrees } = await import(skin);
  const trees: THREE.Group & { dispose(): void } = buildSakuraTrees(undefined, undefined, () => {});
  const result = audit(trees);
  const geometries = new Set<THREE.BufferGeometry>();
  trees.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh)) return;
    expect(o.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(o.geometry.hasAttribute('color')).toBe(true);
    expect(o.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    expect(o.boundingSphere?.radius).toBeGreaterThan(0);
    geometries.add(o.geometry);
  });
  expect(geometries.size).toBe(2);
  expect(result.draws).toBe(12);
  expect(result.triangles).toBeLessThan(70000);
  expect(result.smooth).toBeGreaterThan(500);
  trees.dispose();
  trees.dispose();
  result.clean();
});
