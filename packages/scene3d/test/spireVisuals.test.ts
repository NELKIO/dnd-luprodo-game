import { createSession, generateSpireMap } from '@luprodo/game';
import { compileMap, type MapProp } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildArena } from '../src/arena';
import { createAtmosphere } from '../src/atmosphere';
import { buildBackdrop } from '../src/backdrop';
import type { KitContext } from '../src/buildMap';
import { generateDecor } from '../src/decor';
import * as scene3d from '../src/index';
import { mapKit, spireBiome } from '../src/kitMapping';
import { createLights, gradientSky } from '../src/lighting';
import { createMaterialFactory } from '../src/materials/palette';
import { createProp } from '../src/props';
import { disposeObject3D } from '../src/scene3d';
import { spireAtmospheres } from '../src/spireSetDressing';
import { createParticleSystem } from '../src/vfx/particles';

const floors = [
  ['spire_vault_1_f1', 'spireVault'],
  ['spire_catwalks_1_f2', 'spireCatwalks'],
  ['spire_crucible_1_f3', 'spireCrucible'],
  ['spire_prism_1_f5', 'spirePrism'],
  ['spire_pinnacle_1_f7', 'spirePinnacle'],
] as const;
const kinds = ['spireShrine', 'spireChest', 'spireObelisk', 'spireVat', 'spireBrazier', 'spireCrystal'];
const v = (x: number, y: number, z: number) => ({ x, y, z });
function floor(id: string) {
  const props: MapProp[] = kinds.map((kind, i) => ({
    id: `device${i}`,
    kind,
    pos: v(4 + i * 4, 0, 6),
    rotY: 0,
    ...(kind === 'spireCrystal' ? { blocks: { min: v(-0.75, 0, -0.5), max: v(0.75, 3.2, 0.5) } } : {}),
  }));
  return compileMap({
    id,
    name: id,
    props,
    cell: 0.5,
    size: { w: 32, d: 24 },
    spawns: [],
    zones: [],
    lighting: { timeOfDay: 'day', mood: 'outdoor' },
    brushes: [
      { id: 'south', kind: 'floor', material: 'spireStone', min: v(0, -0.8, 0), max: v(32, 0, 10) },
      { id: 'gap', kind: 'wall', material: 'void', min: v(0, -0.8, 10), max: v(12, 0.01, 14) },
      { id: 'bridge', kind: 'floor', material: 'brass', min: v(12, -0.8, 10), max: v(32, 0, 14) },
      { id: 'north', kind: 'floor', material: 'arcaneTile', min: v(0, -0.8, 14), max: v(32, 0, 24) },
      { id: 'column', kind: 'pillar', material: 'crystal', min: v(10, 0, 15), max: v(11, 3, 16) },
      { id: 'wall', kind: 'wall', material: 'basalt', min: v(14, 0, 20), max: v(28, 3, 21) },
    ],
  });
}

function checkGeometry(mesh: THREE.Mesh) {
  const g = mesh.geometry;
  for (const attr of ['position', 'normal', 'color']) {
    const buffer = g.getAttribute(attr);
    expect(buffer.count, mesh.name).toBeGreaterThan(0);
    expect(buffer.array.every(Number.isFinite), `${mesh.name}:${attr}`).toBe(true);
  }
  expect(mesh.matrixWorld.elements.every(Number.isFinite)).toBe(true);
}

describe('Spire stage, no renderer or GLB required', () => {
  it('reserves the entire spire_ namespace, without changing ordinary arenas', () => {
    expect(spireBiome('spire_unreleased')).toBe('spireVault');
    expect(spireBiome('spire_prismVariant')).toBe('spirePrism');
    for (const id of [
      'trialCourtyard',
      'academyHall',
      'provincialRoad',
      'throneHall',
      'astralBridge',
      'caravanAmbush',
      'floodedArchive',
      'skyOrrery',
      'eclipseForge',
      'not_spire_prism',
    ])
      expect(spireBiome(id)).toBeUndefined();
  });

  it('builds five different skies, light rigs and geometry batches and releases five complete cycles', () => {
    const rigs = new Set<string>(),
      sets = new Set<string>();
    for (const [id, biome] of floors) {
      const map = floor(id),
        original = JSON.stringify(map.def);
      const mats = createMaterialFactory('toon'),
        kc = { mats } as KitContext;
      const root = new THREE.Group(),
        scene = new THREE.Scene();
      scene.add(root);
      scene.fog = new THREE.FogExp2('#ffffff');
      const lights = createLights(map, { shadows: false, shadowSize: 512 });
      const sky = gradientSky();
      root.add(lights.group, sky);
      const kit = mapKit(map);
      expect(kit.some((p) => p.brush === 'gap' || /weeds|dirt|tree/i.test(p.piece))).toBe(false);
      expect(
        kit
          .filter((p) => p.kind === 'ground')
          .every((p) => p.box.min.x >= 12 || p.box.max.z <= 10 || p.box.min.z >= 14),
      ).toBe(true);
      const backdrop = buildBackdrop(map, mats),
        arena = buildArena(map, kc);
      root.add(arena, backdrop.group);
      expect(backdrop.group.userData.biome).toBe(biome);
      const ps = createParticleSystem();
      const air = createAtmosphere(ps, mats, generateDecor(map, 0), map.def.size, { lights: true });
      root.add(air.group);
      expect(air.group.children).toHaveLength(0);
      expect(backdrop.group.children.length).toBeLessThanOrEqual(4);
      expect(arena.children).toHaveLength(2);
      const orbit = root.getObjectByName(`backdrop:${biome}:orbit`);
      air.update(3, 0.016);
      if (biome === 'spirePrism' || biome === 'spirePinnacle')
        expect(Math.abs(orbit?.rotation.y ?? 0)).toBeGreaterThan(0);
      if (biome === 'spireCatwalks') expect(Math.abs(orbit?.position.y ?? 0)).toBeGreaterThan(0);
      const horizon = (sky.material as THREE.ShaderMaterial).uniforms.horizon?.value;
      expect(scene.fog.color.equals(horizon)).toBe(true);
      rigs.add(
        [lights.sun.color, lights.fill.color, lights.hemi.color, horizon].map((c) => c.getHexString()).join('/'),
      );
      const views = map.def.props.map((p) => createProp(kc, map, p, {}));
      for (const view of views) {
        expect(view.meshes.length).toBeGreaterThanOrEqual(2);
        expect(view.meshes.length).toBeLessThanOrEqual(3);
        expect(view.root.getObjectByName(`carved:${view.kind}`)).toBeDefined();
        root.add(view.root);
        view.update(0.15);
        view.setState({ destroyed: true });
        expect(view.collider.visible).toBe(false);
        view.setState({ destroyed: false });
        expect(view.collider.visible).toBe(true);
      }
      root.updateMatrixWorld(true);
      const alive = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
      function track(item: THREE.BufferGeometry | THREE.Material | THREE.Texture) {
        if (alive.has(item)) return;
        alive.add(item);
        item.addEventListener('dispose', () => alive.delete(item));
      }
      track(mats.toonRamp);
      let triangles = 0;
      backdrop.group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        triangles += o.geometry.index.count / 3;
        expect(o.castShadow).toBe(false);
      });
      expect(triangles).toBeLessThan(55000);
      sets.add(`${triangles}:${backdrop.windows.geometry.getAttribute('position').count}`);
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o === sky) return;
        checkGeometry(o);
        track(o.geometry);
        track(o.material);
        if (o.name.endsWith(':inlays')) {
          expect(o.geometry.boundingBox.min.y).toBeGreaterThanOrEqual(0.015);
          expect(o.material.depthWrite).toBe(false);
        }
      });
      for (const view of views) view.dispose();
      air.dispose();
      backdrop.dispose();
      expect(spireAtmospheres.has(mats)).toBe(false);
      expect(backdrop.group.parent).toBeNull();
      lights.dispose();
      ps.dispose();
      disposeObject3D(root);
      mats.dispose();
      expect(alive.size).toBe(0);
      expect(JSON.stringify(map.def)).toBe(original);
    }
    expect(rigs.size).toBe(5);
    expect(sets.size).toBe(5);
  });

  it('assembles all seven generated floors without consuming the session RNG', () => {
    const session = createSession({ checkpoint: 'combat', autoAi: false });
    const rng = structuredClone(session.getState().rng);
    const seen = new Set<string>();
    try {
      for (let i = 1; i <= 7; i++) {
        const map = compileMap(generateSpireMap('1', i, session.content));
        const mats = createMaterialFactory('toon'),
          kc = { mats } as KitContext;
        const stage = buildBackdrop(map, mats),
          arena = buildArena(map, kc);
        seen.add(stage.group.userData.biome);
        const gaps = new Set(map.def.brushes.filter((b) => b.material === 'void').map((b) => b.id));
        for (const piece of mapKit(map)) {
          expect(gaps.has(piece.brush ?? '')).toBe(false);
          expect(piece.piece).not.toMatch(/weeds|dirt|tree|vine/i);
        }
        for (const p of map.def.props) {
          const view = createProp(kc, map, p, p.state);
          if (p.kind === 'spireCrystal') expect(view.meshes).toHaveLength(2);
          view.dispose();
        }
        stage.dispose();
        disposeObject3D(arena);
        mats.dispose();
      }
      expect(seen).toEqual(new Set(floors.map(([, biome]) => biome)));
      expect(session.getState().rng).toEqual(rng);
    } finally {
      session.dispose();
    }
  });

  it('opens the actual hinged seal, snaps on restore and fits the prism to LOS', () => {
    const map = floor('spire_prism_1_f5'),
      mats = createMaterialFactory('toon');
    const kc = { mats } as KitContext;
    const chest = map.def.props.find((p) => p.kind === 'spireChest');
    const crystal = map.def.props.find((p) => p.kind === 'spireCrystal');
    expect.assert(chest && crystal);
    const view = createProp(kc, map, chest, { open: true });
    const lid = view.root.getObjectByName(`spire:lid:${chest.id}`);
    expect.assert(lid);
    expect(lid.rotation.x).toBeLessThan(-1.5);
    view.setState({ open: false }, true);
    expect(lid.rotation.x).toBe(0);
    view.setState({ open: true });
    view.update(0.15);
    expect(lid.rotation.x).toBeCloseTo(-0.54);
    view.update(1);
    expect(lid.rotation.x).toBeLessThan(-1.5);
    view.setState({}, true);
    expect(lid.rotation.x).toBe(0);
    const prism = createProp(kc, map, crystal, {});
    expect(prism.root.userData.occluder).toBe(true);
    const size = new THREE.Box3().setFromObject(prism.collider).getSize(new THREE.Vector3());
    expect(size.y).toBeCloseTo(3.2);
    expect(size.x).toBeCloseTo(1.5);
    expect(size.z).toBeCloseTo(1);
    const ray = new THREE.Raycaster(new THREE.Vector3(crystal.pos.x, 5, crystal.pos.z), new THREE.Vector3(0, -1, 0));
    prism.setState({ destroyed: true });
    expect(ray.intersectObject(prism.collider)).toHaveLength(0);
    prism.setState({}, true);
    expect(ray.intersectObject(prism.collider).length).toBeGreaterThan(0);
    view.dispose();
    prism.dispose();
    mats.dispose();
  });

  it('S4 rejects spring scatter even on an outdoor tower floor without a void', async () => {
    // Runtime import avoids a reverse TS project reference (S4 depends on scene3d).
    const skin = new URL('../../skins/s4-pixel-3d/src/renderer.ts', import.meta.url).href;
    const { createS4Renderer } = await import(skin);
    const root = new THREE.Group();
    const create = vi.spyOn(scene3d, 'createScene3D').mockReturnValue({
      root,
      three: { scene: new THREE.Scene(), renderer: { shadowMap: {} } },
      presentApi: {},
      init: vi.fn(),
      dispose: vi.fn(),
    } as unknown as scene3d.Scene3D);
    try {
      for (const [id] of floors) {
        const map = floor(id);
        map.def.brushes = map.def.brushes.filter((b) => b.material !== 'void');
        const renderer = createS4Renderer({ quality: 'high', session: { map } }, { settings: { preset: 'sakura' } });
        await renderer.init();
        renderer.setPreset('twilight');
        renderer.setPreset('sakura');
        expect(create.mock.calls.at(-1)?.[1].decorDensity).toBe(0);
        expect(root.getObjectByName('s4:sakura-trees')).toBeUndefined();
        expect(root.getObjectByName('s4:sakura-petals')).toBeUndefined();
        renderer.dispose();
      }
    } finally {
      create.mockRestore();
    }
  });
});
