import { createMockSession } from '@luprodo/game';
import { createLoop } from '@luprodo/render-core';
import { type AssetLoader, createScene3D } from '@luprodo/scene3d';
import { createEquipmentRig, VISUALS } from '@luprodo/scene3d/src/characters/equipmentVisuals';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { createBoxRenderer } from './fallback/boxRenderer';
import { SKINS } from './skins';

vi.mock('@luprodo/render-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@luprodo/render-core')>();
  return {
    ...core,
    createLoop: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
    createThreeContext: () => {
      const scene = new THREE.Scene();
      return {
        scene,
        canvas: Object.assign(new EventTarget(), { style: {} }),
        renderer: { shadowMap: {}, info: {} },
        setPixelRatio: vi.fn(),
        size: { width: 800, height: 600, pixelRatio: 1 },
        onResize: () => () => {},
        dispose: vi.fn(() => core.disposeObject3D(scene)),
      };
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function context() {
  return {
    session: createMockSession('roll'),
    container: {} as HTMLElement,
    quality: 'low' as const,
    assetsBase: '/assets',
  };
}

it('releases the WebGL context before the asset catalog resolves and never subscribes after abort', async () => {
  const controller = new AbortController();
  const ctx = { ...context(), signal: controller.signal };
  const subscribe = vi.spyOn(ctx.session, 'subscribe');
  const presentation = vi.spyOn(ctx.session.presentation, 'subscribe');
  let finish!: (value: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    ),
  );
  const scene = createScene3D(ctx, { materialMode: 'flat', decorDensity: 0 });
  const init = scene.init();
  expect(fetch).toHaveBeenCalledWith('/assets/catalog.json', { signal: controller.signal });
  controller.abort();
  expect(scene.three.dispose).toHaveBeenCalledOnce();
  finish(Response.json({ models: {}, textures: {}, hdri: {} }));
  await init;
  scene.dispose();
  expect(scene.three.dispose).toHaveBeenCalledOnce();
  expect(scene.assets).toBeNull();
  expect(scene.presentApi).toBeNull();
  expect(subscribe).not.toHaveBeenCalled();
  expect(presentation).not.toHaveBeenCalled();
  expect(createLoop).not.toHaveBeenCalled();
});

it('shows the WebGL recovery banner above the HUD and removes it on disposal', () => {
  const ctx = context();
  const scene = createScene3D(ctx, { materialMode: 'flat', decorDensity: 0 });
  const banner = { style: {}, remove: vi.fn(), setAttribute: vi.fn() };
  vi.stubGlobal('document', { createElement: () => banner });
  ctx.container.appendChild = vi.fn();
  scene.three.canvas.dispatchEvent(new Event('webglcontextlost'));
  expect(ctx.container.appendChild).toHaveBeenCalledWith(banner);
  expect(banner.style).toMatchObject({ zIndex: '55' });
  scene.dispose();
  expect(banner.remove).toHaveBeenCalledOnce();
});

it('settles outstanding fallback beats and releases geometry even after the last entity despawns', async () => {
  vi.useFakeTimers();
  const ctx = context();
  const renderer = createBoxRenderer(ctx, SKINS[0].look);
  const state = ctx.session.getState();
  renderer.sync(state);
  const prop = renderer.three.scene.children.find(
    (o) => o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.geometry instanceof THREE.BoxGeometry,
  );
  expect.assert(prop instanceof THREE.Mesh);
  const disposeProp = vi.spyOn(prop.geometry, 'dispose');
  const disposePropMat = vi.spyOn(prop.material, 'dispose');
  const group = renderer.three.scene.getObjectByName('entities');
  const [body, nose] = group?.children[0]?.children ?? [];
  expect.assert(body instanceof THREE.Mesh && nose instanceof THREE.Mesh);
  const disposeBody = vi.spyOn(body.geometry, 'dispose');
  const disposeNose = vi.spyOn(nose.geometry, 'dispose');
  const disposeMat = vi.spyOn(body.material, 'dispose');
  renderer.sync({ ...state, entities: {} });
  expect(disposeMat).toHaveBeenCalledOnce();
  const hits = [1, 2].map((seq) => renderer.present([{ t: 'healed', amount: 1, target: state.party.leader, seq }]));
  expect(vi.getTimerCount()).toBe(2);
  renderer.dispose();
  renderer.dispose();
  expect(vi.getTimerCount()).toBe(0);
  await Promise.all(hits);
  expect(disposeProp).toHaveBeenCalledOnce();
  expect(disposePropMat).toHaveBeenCalledOnce();
  expect(disposeBody).toHaveBeenCalledOnce();
  expect(disposeNose).toHaveBeenCalledOnce();
  expect(disposeMat).toHaveBeenCalledOnce();
});

it('releases tinted equipment on unequip without disposing the source material or shared texture', () => {
  const model = new THREE.Group();
  const hand = new THREE.Group();
  hand.name = 'handslot.r';
  model.add(hand);
  const map = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ map });
  const source = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const assets = { has: () => true, get: () => ({ scene: source }) } as unknown as AssetLoader;
  const rig = createEquipmentRig(assets, model, { templateId: 'hero' });
  const state = createMockSession('roll').getState();
  const hero = state.entities[state.party.leader];
  expect.assert(hero);
  const item = Object.values(state.items)[0];
  expect.assert(item);
  const original = VISUALS.sword;
  try {
    VISUALS.sword = { ...original, tint: '#aa0000' };
    rig.apply(
      { ...hero, equipment: { mainHand: item.id } },
      { ...state, items: { [item.id]: { ...item, defId: 'longsword' } } },
    );
    const clone = rig.meshes[0]?.material;
    expect.assert(clone instanceof THREE.Material);
    expect(clone).not.toBe(material);
    const dispose = vi.spyOn(clone, 'dispose');
    const disposeShared = vi.spyOn(material, 'dispose');
    const disposeTexture = vi.spyOn(map, 'dispose');
    rig.apply({ ...hero, equipment: {} }, state);
    rig.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(disposeShared).not.toHaveBeenCalled();
    expect(disposeTexture).not.toHaveBeenCalled();
  } finally {
    VISUALS.sword = original;
    rig.dispose();
  }
});
