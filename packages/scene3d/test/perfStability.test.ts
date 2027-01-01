import { readFileSync } from 'node:fs';
import { createMockSession, createSession, generateSpireMap } from '@luprodo/game';
import { compileMap, type GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setSkinBatch } from '../src/characters/skinBatch';
import { spireBiome } from '../src/kitMapping';
import { createScene3D } from '../src/scene3d';
import { sharedCacheUsers } from '../src/sharedCaches';

// Exercise the real resize/loop/scene lifecycle without requiring a GPU on CI.
// Parse shipped meshopt GLBs (including skin weights, clips and bind poses), not box stand-ins.
vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: class {
    domElement = Object.assign(new EventTarget(), { style: {}, remove() {}, width: 0, height: 0 });
    info = { reset() {}, render: { calls: 0, triangles: 0 } };
    shadowMap = {};
    getContext() {
      return { getExtension: () => null, getParameter: () => 'WebGL' };
    }
    setDrawingBufferSize(w: number, h: number, r: number) {
      this.domElement.width = Math.floor(w * r);
      this.domElement.height = Math.floor(h * r);
    }
    render(scene: THREE.Scene) {
      scene.updateMatrixWorld(true);
    }
    dispose() {}
    forceContextLoss() {}
  },
}));
const assets = new URL('../../../apps/web/public/assets/', import.meta.url);
const contentSession = createSession({ checkpoint: 'combat', autoAi: false });
const models = new Map<string, Promise<GLTF>>();
beforeAll(() => {
  vi.stubGlobal('fetch', async () => new Response(readFileSync(new URL('catalog.json', assets), 'utf8')));
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(function (this: GLTFLoader, url) {
    const cached = models.get(url);
    if (cached) return cached;
    const file = readFileSync(new URL(url.replace(/^\/assets\//, ''), assets));
    // No browser image decoder; leave all geometry/material splits intact.
    this.register(() => ({ name: 'EXT_texture_webp', loadTexture: async () => new THREE.Texture() }));
    const result = this.parseAsync(new Uint8Array(file).buffer, '').then((g) => {
      g.scene.traverse((m) => {
        if (m instanceof THREE.Mesh) for (const mat of [m.material].flat()) mat.map = null;
      });
      return g;
    });
    models.set(url, result);
    return result;
  });
});
afterAll(() => {
  models.clear();
  contentSession.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tower = Array.from({ length: 7 }, (_, i) => generateSpireMap('1', i + 1, contentSession.content));
const stages = [
  ['floodedArchive', 'rain', 155, 165000],
  ['skyOrrery', 'storm', 150, 147000],
  ['eclipseForge', 'eclipse', 148, 140000],
  ['spireVault', null, 175, 170000],
  ['spireCatwalks', null, 153, 162000],
  ['spireCrucible', null, 175, 180000],
  ['spirePrism', null, 200, 165000],
  ['spirePinnacle', null, 158, 145000],
] as const;

function setup(stage: (typeof stages)[number] | readonly ['trialCourtyard' | 'academyHall', null]) {
  const [id, weather] = stage;
  const content = contentSession.content;
  const def = content.maps[id] ?? tower.find((d) => spireBiome(d.id) === id);
  if (!def) throw Error(`Missing stage ${id}`);
  const base = createMockSession('combat');
  const state: GameState = structuredClone(base.getState());
  state.mapId = def.id;
  if (state.combat && def.field && weather) state.combat.field = { weather, warnings: [], usedRound: {}, last20: 0 };
  const session = { ...base, content, map: compileMap(def), getState: () => state };
  const container = { clientWidth: 1600, clientHeight: 900, appendChild() {} } as unknown as HTMLElement;
  const deltas: number[] = [];
  const scene = createScene3D(
    { session, container, assetsBase: '/assets', quality: 'high' },
    {
      materialMode: 'toon',
      internalHeight: 450,
      decorDensity: id === 'academyHall' || id === 'trialCourtyard' ? 1 : 0,
      postprocess: false,
      autoStart: false,
      hooks: { frame: (dt) => deltas.push(dt) },
    },
  );
  return { scene, deltas, base, state };
}

// Count main-pass submissions before frustum culling, not post/shadow GL calls (dev/perf.mjs measures those).
function budget(root: THREE.Object3D) {
  let draws = 0,
    triangles = 0,
    casters = 0,
    skins = 0;
  root.traverseVisible((m) => {
    if (!(m instanceof THREE.Mesh) || !m.layers.isEnabled(0) || m.material.visible === false) return;
    const g = m.geometry;
    const instances =
      m instanceof THREE.InstancedMesh ? m.count : g instanceof THREE.InstancedBufferGeometry ? g.instanceCount : 1;
    const count = Math.min(g.drawRange.count, g.index?.count ?? g.getAttribute('position').count);
    if (!instances || !count) return;
    draws += Array.isArray(m.material) ? g.groups.length : 1;
    triangles += (count * instances) / 3;
    if (m.castShadow) casters++;
    if (m instanceof THREE.SkinnedMesh) skins++;
  });
  return { draws, triangles, casters, skins };
}

function checkPose(model: THREE.Object3D, meshes: THREE.Mesh[]) {
  const skin = meshes.find((m): m is THREE.SkinnedMesh => m instanceof THREE.SkinnedMesh);
  if (!skin) throw Error('Missing Knight');
  const dst = new THREE.Vector3();
  const expected: THREE.Vector3[] = [];
  setSkinBatch(model, false);
  model.updateMatrixWorld(true);
  for (const part of meshes)
    if (part instanceof THREE.SkinnedMesh && part.material === skin.material) {
      for (let i = 0; i < part.geometry.getAttribute('position').count; i++)
        expected.push(part.getVertexPosition(i, new THREE.Vector3()));
    }
  setSkinBatch(model, true);
  model.updateMatrixWorld(true);
  expect(skin.geometry.getAttribute('position').count).toBe(expected.length);
  let error = 0;
  for (const [i, p] of expected.entries()) error = Math.max(error, skin.getVertexPosition(i, dst).distanceTo(p));
  expect(error).toBeLessThan(1e-6);
}

describe('450p render budgets and lifetime', () => {
  it.each(['trialCourtyard', 'academyHall'] as const)('batches repeated architecture on %s', async (id) => {
    const { scene, base } = setup([id, null]);
    const previousDocument = globalThis.document;
    const canvas: object = new Proxy({}, { get: () => (): object => canvas });
    vi.stubGlobal('document', {
      createElement: () => canvas,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    try {
      await scene.init();
      scene.loop?.tick(0);
      const measured = budget(scene.root);
      const lights: THREE.PointLight[] = [];
      scene.root.traverse((node) => {
        if (node instanceof THREE.PointLight) lights.push(node);
      });
      if (id === 'academyHall') expect(lights.length).toBeLessThanOrEqual(7);
      expect(measured.triangles).toBeGreaterThan(260000);
      const walls = scene.root.getObjectByName('kit:atlas:stone');
      expect(walls).toBeInstanceOf(THREE.Mesh);
      expect(new THREE.Box3().setFromObject(walls as THREE.Mesh).getSize(new THREE.Vector3()).x).toBeGreaterThan(20);
      expect(measured.draws).toBeLessThan(150);
    } finally {
      scene.dispose();
      base.dispose?.();
      vi.stubGlobal('document', previousDocument);
    }
  });
  it('updates and disposes ten scenes, covering Wave 3 and all five Spire biomes', async () => {
    const users = sharedCacheUsers();
    for (let cycle = 0; cycle < 10; cycle++) {
      const stage = stages[cycle % stages.length] as (typeof stages)[number];
      const { scene, base, deltas, state } = setup(stage);
      const owned = new Map<object, number>();
      function track(o: { addEventListener(type: 'dispose', fn: () => void): void }) {
        if (owned.has(o)) return;
        owned.set(o, 0);
        o.addEventListener('dispose', () => owned.set(o, (owned.get(o) ?? 0) + 1));
      }
      try {
        await scene.init();
        const { canvas, camera } = scene.three;
        const loop = scene.loop;
        if (!loop) throw Error('No loop');
        expect([canvas.width, canvas.height]).toEqual([800, 450]);
        expect(scene.resolution).toBeNull();
        loop.tick(0);
        scene.resize(0, 0);
        loop.tick(5000);
        expect(deltas).toEqual([0, 0.1]);
        expect([canvas.width, canvas.height]).toEqual([1, 1]);
        expect(camera.projectionMatrix.elements.every(Number.isFinite)).toBe(true);
        const lost = new Event('webglcontextlost', { cancelable: true });
        canvas.dispatchEvent(lost);
        expect(lost.defaultPrevented).toBe(true);
        loop.tick(5001);
        expect(deltas).toHaveLength(2);
        canvas.dispatchEvent(new Event('webglcontextrestored'));
        expect(loop.running).toBe(false);
        expect(deltas.at(-1)).toBe(0);
        scene.root.traverse((o) => {
          if (!o.matrixWorld.elements.every(Number.isFinite)) throw Error(`NaN: ${o.name}`);
          if (o instanceof THREE.InstancedMesh) track(o);
          if (o instanceof THREE.SkinnedMesh && o.visible) {
            o.skeleton.computeBoneTexture();
            o.skeleton.update();
            if (!o.skeleton.boneMatrices?.every(Number.isFinite)) throw Error(`NaN: ${o.name}`);
            if (o.skeleton.boneTexture) track(o.skeleton.boneTexture);
          }
          if (o instanceof THREE.DirectionalLight && o.castShadow) {
            o.shadow.map = new THREE.WebGLRenderTarget(4, 4);
            track(o.shadow.map);
          }
        });
        scene.resize(1600, 900);
        loop.tick(5017);
        const measured = budget(scene.root);
        expect(measured.skins).toBe(14);
        expect(measured.draws, stage[0]).toBeLessThanOrEqual(stage[2]);
        expect(measured.triangles, stage[0]).toBeGreaterThan(125000);
        expect(measured.triangles, stage[0]).toBeLessThanOrEqual(stage[3]);
        // Merged weapon parts share one caster; retain a floor on scene coverage
        // without requiring separate shadow submissions for the same weapon.
        expect(measured.casters, stage[0]).toBeGreaterThan(100);
        expect(measured.casters, stage[0]).toBeLessThanOrEqual(165);
        const knight = scene.entity('kairen');
        if (!knight) throw Error('Missing Kairen');
        if (cycle === 0) {
          checkPose(knight.model, knight.meshes);
          const actor = state.entities.kairen;
          if (!actor) throw Error('Missing Kairen state');
          const original = actor.statuses;
          const parts = knight.meshes.slice();
          actor.statuses = [
            { id: 'hidden-test', statusId: 'invisible', sourceId: actor.id, appliedSeq: 1, duration: { rounds: 1 } },
          ];
          scene.sync(state);
          expect(knight.meshes.length).toBeGreaterThan(parts.length);
          expect(knight.meshes.every((m) => !m.castShadow)).toBe(true);
          actor.statuses = original;
          scene.sync(state);
          expect(knight.meshes).toEqual(parts);
          expect(budget(scene.root).skins).toBe(14);
        }
        for (const m of knight.meshes) if (m instanceof THREE.SkinnedMesh) track(m.geometry);
        expect(owned.size).toBeGreaterThan(15);
      } finally {
        scene.dispose();
        scene.dispose();
        base.dispose?.();
      }
      expect(scene.three.scene.children).toHaveLength(0);
      expect(sharedCacheUsers()).toBe(users);
      expect(new Set(owned.values())).toEqual(new Set([1]));
    }
  }, 30000);
});
