import { createMockSession } from '@luprodo/game';
import { createCameraController, createOverlayLayer, createThreeContext, type ThreeCtx } from '@luprodo/render-core';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AssetLoader, createAssetLoader } from '../src/assets';
import * as buildMap from '../src/buildMap';
import { WAVE2D_BOSS_DEFS } from '../src/characters/wave2dModels';
import { createScene3D, type Scene3DOptions } from '../src/scene3d';
import { sharedCacheUsers } from '../src/sharedCaches';

// Только границы с браузером и сетью. Персонажи, presenter и очередь сессии настоящие.
vi.mock('../src/assets', () => ({ createAssetLoader: vi.fn() }));
vi.mock('@luprodo/render-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@luprodo/render-core')>();
  return {
    ...core,
    createThreeContext: vi.fn(() => ({
      scene: new THREE.Scene(),
      canvas: { style: {}, addEventListener: vi.fn(), removeEventListener: vi.fn() },
      setPixelRatio: vi.fn(),
      renderer: { shadowMap: {}, info: {} },
      size: { width: 800, height: 600, pixelRatio: 1 },
      onResize: vi.fn(() => vi.fn()),
      dispose: vi.fn(),
    })),
    createCameraController: vi.fn(core.createCameraController),
    createOverlayLayer: vi.fn(() => ({ dispose: vi.fn() })),
    pickMap: (_ctx: ThreeCtx, _map: unknown, _x: number, _y: number, colliders: Map<string, THREE.Object3D>) =>
      colliders.has('skeleton1') ? { entity: 'skeleton1' } : {},
  };
});

function setup(quality: 'low' | 'high' = 'low', options: Partial<Scene3DOptions> = {}) {
  const session = createMockSession('roll');
  const stateSub = vi.spyOn(session, 'subscribe');
  const presentationSub = vi.spyOn(session.presentation, 'subscribe');
  const model = (key: string) => ({ key, scene: new THREE.Group(), animations: [] });
  const loader: AssetLoader = {
    catalog: { models: {}, textures: {}, hdri: {} },
    url: (file) => file,
    has: () => true,
    model: vi.fn(async (key) => model(key)),
    get: model,
    pbr: vi.fn(),
    texture: vi.fn(),
    hdri: vi.fn(),
    dispose: vi.fn(),
  };
  const scene = createScene3D(
    { session, container: {} as HTMLElement, quality, assetsBase: '/assets' },
    {
      materialMode: 'flat',
      decorDensity: 0,
      postprocess: false,
      autoStart: false,
      ...options,
    },
  );
  return { session, scene, loader, stateSub, presentationSub };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('Scene3D без WebGL', () => {
  it('passes bell, chalk and ghost overlays to the live layer without changing picks', async () => {
    const { session, scene, loader } = setup();
    const core = await vi.importActual<typeof import('@luprodo/render-core')>('@luprodo/render-core');
    vi.mocked(createOverlayLayer).mockImplementationOnce(core.createOverlayLayer);
    vi.mocked(createAssetLoader).mockResolvedValueOnce(loader);
    try {
      await scene.init();
      const pick = scene.pick(10, 10);
      const overlay = session.input.snapshot().overlay;
      const center = { x: 4, y: 0, z: 4 },
        from = { x: 2, y: 0, z: 4 };
      scene.setOverlay({
        ...overlay,
        bellZone: { center, radius: 3, controller: 'unknown' },
        chalkMarks: [{ kind: 'go', initial: 'А', from, to: center }],
        forkGhostPath: [from, center],
      });
      const names = ['overlay.bellZone', 'overlay.chalkMarks', 'overlay.forkGhostPath'];
      const visibility = () => names.map((name) => scene.three.scene.getObjectByName(name)?.visible);
      expect(visibility()).toEqual([true, true, true]);
      expect(scene.pick(10, 10)).toEqual(pick);
      scene.setOverlay(overlay);
      expect(visibility()).toEqual([false, false, false]);
    } finally {
      scene.dispose();
    }
    expect(scene.overlay).toBeNull();
  });

  it('mounts all Wave 2D bosses with visible geometry and pickable colliders without cached GLBs', async () => {
    const { session, scene, loader } = setup();
    const state = structuredClone(session.getState());
    const base = Object.values(state.entities)[0];
    expect.assert(base);
    for (const [i, templateId] of Object.keys(WAVE2D_BOSS_DEFS).entries()) {
      state.entities[templateId] = {
        ...base,
        id: templateId,
        templateId,
        modelKey: `proc:${templateId}`,
        pos: { x: i * 4, y: 0, z: 2 },
        statuses: [],
      };
    }
    vi.spyOn(session, 'getState').mockReturnValue(state);
    loader.has = (key) => !key.startsWith('proc:');
    vi.mocked(createAssetLoader).mockResolvedValueOnce(loader);
    try {
      await scene.init();
      for (const id of Object.keys(WAVE2D_BOSS_DEFS)) {
        const v = scene.entity(id);
        expect.assert(v);
        expect(scene.three.scene.getObjectById(v.root.id)).toBe(v.root);
        v.root.updateMatrixWorld(true);
        const chest = scene.presentApi?.point(id, 'chest');
        expect.assert(chest);
        const ray = new THREE.Raycaster(chest.clone().add(new THREE.Vector3(0, 0, 10)), new THREE.Vector3(0, 0, -1));
        expect(ray.intersectObject(v.collider).length, id).toBeGreaterThan(0);
        const visible: THREE.Mesh[] = [];
        v.root.traverseVisible((m) => {
          if (m instanceof THREE.Mesh && m.material.visible && m.material.opacity > 0.1) visible.push(m);
        });
        expect(ray.intersectObjects(visible, false).length, id).toBeGreaterThan(0);
      }
      expect(loader.model).not.toHaveBeenCalledWith(expect.stringMatching(/^proc:/));
    } finally {
      scene.dispose();
    }
  });

  it.each([true, false])('DPR на старте и при целочисленном апскейле, coarse=%s', (coarse) => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: coarse)' && coarse }));
    vi.stubGlobal('devicePixelRatio', 3);
    const { scene } = setup('high');
    try {
      expect(vi.mocked(createThreeContext).mock.calls[0]?.[1].maxPixelRatio).toBe(coarse ? 1.25 : 1.5);
      expect(scene.resolution?.ratio).toBe(coarse ? 1 : 1.25);
    } finally {
      scene.dispose();
    }
    const { scene: pixel } = setup('high', { internalHeight: 450 });
    try {
      const ratio = vi.mocked(pixel.three.setPixelRatio)?.mock.calls[0]?.[0];
      expect.assert(typeof ratio === 'function');
      expect(ratio(844, 360, 3)).toBe(coarse ? 1 : 1.5);
      expect(ratio(360, 844, 3)).toBe(0.5);
      expect(pixel.resolution).toBeNull();
    } finally {
      pixel.dispose();
    }
  });

  it('skipAll во время подачи: скрытый до spawn персонаж видим и доступен для pick без sync и кадра', async () => {
    vi.useFakeTimers();
    const { session, scene, loader } = setup();
    vi.mocked(createAssetLoader).mockResolvedValueOnce(loader);
    try {
      await scene.init();
      // Проигранная проверка → последняя реплика Корвина → засада.
      session.send({ t: 'dialogueContinue' });
      expect(scene.entity('skeleton1')).toBeUndefined();
      session.presentation.attach(scene);
      let resume!: () => void;
      const pause = new Promise<void>((resolve) => {
        resume = resolve;
      });
      const onSpawn = vi.fn(() => pause);
      scene.hooks.presentOverride = (e) => (e.t === 'flag' && e.key === 'spawned.skeleton1' ? onSpawn() : undefined);
      session.send({ t: 'dialogueContinue' });
      await vi.advanceTimersByTimeAsync(0);
      expect(onSpawn).toHaveBeenCalledOnce();
      const api = scene.presentApi;
      expect.assert(api);
      const setVisible = vi.spyOn(api, 'setVisible');
      const skeleton = scene.entity('skeleton1');
      expect.assert(skeleton);
      expect(skeleton.root.visible).toBe(false);
      expect(scene.pick(0, 0).entity).toBeUndefined();

      session.presentation.flush(); // публичный skipAll
      expect(session.presentation.queued()).toHaveLength(0);
      expect(skeleton.root.visible).toBe(true);
      expect(scene.pick(0, 0).entity).toBe('skeleton1');
      resume();
      await vi.runAllTimersAsync();
      expect(setVisible).not.toHaveBeenCalled();
      expect(skeleton.root.visible).toBe(true);
    } finally {
      session.presentation.attach(null);
      scene.dispose();
    }
  });

  it('sync releases the live presentation camera before the interrupted move resolves', async () => {
    const { session, scene, loader } = setup();
    vi.mocked(createAssetLoader).mockResolvedValueOnce(loader);
    try {
      await scene.init();
      const actor = session.getState().party.leader;
      const controller = scene.controller;
      expect.assert(controller);
      let arrive!: () => void;
      vi.spyOn(session.live, 'arrival').mockReturnValue(
        new Promise<void>((resolve) => {
          arrive = resolve;
        }),
      );
      const follow = vi.spyOn(controller, 'follow');
      const stop = vi.spyOn(controller, 'stopFollow');
      const packet = scene.present([
        {
          t: 'moved',
          actor,
          path: [
            { x: 1, y: 0, z: 1 },
            { x: 9, y: 0, z: 1 },
          ],
          seq: 1,
          kind: 'walk',
          cost: 0,
        },
      ]);
      expect(follow).toHaveBeenCalledOnce();
      scene.sync(session.getState());
      expect(stop).toHaveBeenCalled();
      stop.mockClear();
      arrive();
      await packet;
      expect(stop).not.toHaveBeenCalled();
    } finally {
      scene.dispose();
    }
  });

  it('dispose во время init освобождает поздний загрузчик и не подписывается на события', async () => {
    const users = sharedCacheUsers();
    const { scene, loader, stateSub, presentationSub } = setup();
    let finish!: (value: AssetLoader) => void;
    vi.mocked(createAssetLoader).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const init = scene.init();
    expect(createAssetLoader).toHaveBeenCalledOnce();
    scene.dispose();
    finish(loader);
    await expect(init).resolves.toBeUndefined();
    scene.dispose();
    expect(scene.three.dispose).toHaveBeenCalledOnce();
    expect(sharedCacheUsers()).toBe(users);
    expect(loader.dispose).toHaveBeenCalledOnce();
    expect(loader.model).not.toHaveBeenCalled();
    expect(scene.assets).toBeNull();
    expect(scene.loop).toBeNull();
    expect(stateSub).not.toHaveBeenCalled();
    expect(presentationSub).not.toHaveBeenCalled();
    expect(scene.three.onResize).not.toHaveBeenCalled();
    expect(createCameraController).not.toHaveBeenCalled();
  });

  it('dispose во время сборки карты: чтение уже очищенного кэша не роняет init', async () => {
    const { scene, loader, stateSub, presentationSub } = setup();
    vi.mocked(createAssetLoader).mockResolvedValueOnce(loader);
    // buildKit ждёт модели, затем читает их из кэша загрузчика. dispose очищает этот кэш.
    const buildKit = buildMap.buildKit;
    vi.spyOn(buildMap, 'buildKit').mockImplementationOnce((...args) => {
      const kit = buildKit(...args);
      scene.dispose();
      return kit;
    });
    vi.mocked(loader.dispose).mockImplementation(() => {
      loader.get = () => {
        throw new Error('scene3d.modelNotLoaded');
      };
    });
    await expect(scene.init()).resolves.toBeUndefined();
    expect(loader.dispose).toHaveBeenCalledOnce();
    expect(stateSub).not.toHaveBeenCalled();
    expect(presentationSub).not.toHaveBeenCalled();
    expect(scene.three.onResize).not.toHaveBeenCalled();
  });

  it('без отмены init сообщает об ошибке каталога', async () => {
    const { scene } = setup();
    const error = new Error('offline');
    vi.mocked(createAssetLoader).mockRejectedValueOnce(error);
    try {
      await expect(scene.init()).rejects.toBe(error);
    } finally {
      scene.dispose();
    }
  });

  it('ошибка каталога после dispose не роняет отменённый init', async () => {
    const { scene } = setup();
    vi.mocked(createAssetLoader).mockRejectedValueOnce(new Error('offline'));
    const init = scene.init();
    scene.dispose();
    await expect(init).resolves.toBeUndefined();
  });
});
