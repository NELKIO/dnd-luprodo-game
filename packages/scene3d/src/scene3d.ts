/**
 * `createScene3D` — общая 3D-сцена среза (эталон для S2/S3/S4), реализует `Renderer` (контракты §7):
 * карта из кита KayKit, декор, пропы, персонажи с анимациями, VFX, атмосфера, оверлеи render-core, камеры,
 * постобработка (postprocessing). Скины подключаются хуками (`Scene3DHooks`), не форкая пакет.
 *
 * Рендер не меняет `GameState`: читает `session.getState()`, `session.live` и `session.vm`, а ввод отдаёт хабу через
 * `pick`. Свой RAF-цикл (`createLoop` из render-core) — `session.live.tick()` каждый кадр.
 */
import type { GameSession, OverlayState, PickResult } from '@luprodo/game';
import {
  boundsFromMap,
  type CameraController,
  createCameraController,
  createLoop,
  createOrbitRig,
  createOverlayLayer,
  createTacticalRig,
  createThreeContext,
  mapHeightSamplers,
  type OutlineItem,
  OVERLAY_STYLES,
  type OverlayHints,
  type OverlayLayer,
  type OverlayStyle,
  pickMap,
  type Renderer,
  type RendererContext,
  type RenderLoop,
  type ScreenPoint,
  type ThreeCtx,
  worldToScreen,
} from '@luprodo/render-core';
import type {
  CompiledMap,
  Creature,
  EntityId,
  GameEvent,
  GameState,
  HazardInstance,
  PropId,
  Vec3,
} from '@luprodo/rules';
import {
  BlendFunction,
  type Effect,
  EffectComposer,
  EffectPass,
  KernelSize,
  OutlineEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import * as THREE from 'three';
import { type AssetLoader, createAssetLoader } from './assets';
import { type Atmosphere, createAtmosphere } from './atmosphere';
import { type Backdrop, buildBackdrop } from './backdrop';
import { type BuiltKit, buildKit, type KitContext, resetDungeonAtlas } from './buildMap';
import { EQUIPMENT_MODELS } from './characters/equipmentVisuals';
import {
  CHARACTER_MODELS,
  type CharacterView,
  createCharacter,
  disposeCharacterTextures,
} from './characters/loadCharacter';
import { DECOR_MODELS, generateDecor } from './decor';
import { mapKit } from './kitMapping';
import { createLights, gradientSky, type SceneLights, sunDirection } from './lighting';
import {
  createMaterialFactory,
  type DetailMaps,
  type MaterialFactory,
  type MaterialHook,
  type MaterialKind,
  type MaterialMode,
  PALETTE,
} from './materials/palette';
import { createPresenter, type PresentApi, type Presenter, type PresentOverride, spawnChangeOf } from './present';
import { createProp, PROP_MODELS, type PropView } from './props';
import { type AuraSet, createAuras } from './vfx/buff';
import { type FlameHandle, fireSurface, torchFlame } from './vfx/fire';
import { greaseSurface, type SurfaceHandle } from './vfx/grease';
import { createParticleSystem, type ParticleSystem } from './vfx/particles';
import { createProjectiles, type ProjectileSystem } from './vfx/projectile';

// ─── Хуки скинов ─────────────────────────────────────────────────────────────

/** Что получает `hooks.postprocess`: композер и готовые звенья, которые можно переставить или заменить. */
export interface PostprocessContext {
  scene: THREE.Scene;
  /** Активная камера (меняется при переключении свободная ↔ тактическая — `composer.setMainCamera` делает сцена). */
  readonly camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  renderPass: RenderPass;
  /** Последний проход эффектов сцены (контур, тонмаппинг, виньетка). Скин может убрать его и собрать свой. */
  effectPass: EffectPass;
  outline: OutlineEffect | null;
  toneMapping: ToneMappingEffect;
  vignette: VignetteEffect;
  /** Пересобрать финальный проход из списка эффектов (порядок — как в массиве). */
  setEffects(effects: Effect[]): EffectPass;
  lights: SceneLights;
}

export interface Scene3DHooks {
  /**
   * Постобработка: вызывается один раз в `init` после сборки стандартной цепочки
   * `RenderPass → EffectPass(контур, тонмаппинг, виньетка)`. Скин добавляет проходы (SSAO, туман, блум, LUT,
   * пиксельный даунсемпл) или пересобирает финальный проход через `ctx.setEffects`.
   */
  postprocess(composer: EffectComposer, ctx: PostprocessContext): void;
  /** Каждый материал сцены (по виду поверхности) до использования: изменить на месте или вернуть замену. */
  material: MaterialHook;
  /** Каждый созданный меш (кит, пропы, персонажи): добавить обводку-оболочку, слои, флаги теней. */
  mesh(kind: MaterialKind, mesh: THREE.Mesh): void;
  /** Перехват подачи события (см. `present.ts`). */
  presentOverride: PresentOverride;
  /** Каждый кадр после обновления сцены, до рендера. */
  frame(dt: number, scene: Scene3D): void;
}

export interface Scene3DOptions {
  materialMode: MaterialMode;
  /** Контуры мешей подсветки (OutlineEffect) по `onOutline` оверлея. По умолчанию — да. */
  outline?: boolean;
  /** Плотность декора: 0 — без декора, 1 — норма. */
  decorDensity: number;
  hooks?: Partial<Scene3DHooks>;
  /** Стиль тактических оверлеев (по умолчанию `OVERLAY_STYLES.stylized`). */
  overlayStyle?: OverlayStyle;
  /** Постобработка (по умолчанию — да). Без неё рендер идёт прямо в холст с тонмаппингом рендерера. */
  postprocess?: boolean;
  /** Фиксированный DPR рендера (пиксельный стиль: например 0.25 + `pixelated`). */
  pixelRatio?: number;
  /** Верхний предел DPR (по умолчанию 1,5 для `high`, 1 для `low`). */
  maxPixelRatio?: number;
  /** CSS `image-rendering: pixelated` для холста. */
  pixelated?: boolean;
  shadows?: boolean;
  /** Камера следует за тем, чей ход. По умолчанию — да. */
  followTurns?: boolean;
  /** Скорость подачи (1 — норма). */
  presentSpeed?: number;
  /** Запускать кадровый цикл в `init` (по умолчанию — да). */
  autoStart?: boolean;
}

export interface Scene3DStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  particles: number;
}

export interface Scene3D extends Renderer {
  /** Хуки скина (можно задать до `init`). */
  readonly hooks: Partial<Scene3DHooks>;
  readonly options: Readonly<Scene3DOptions>;
  readonly three: ThreeCtx;
  readonly composer: EffectComposer | null;
  readonly overlay: OverlayLayer | null;
  readonly controller: CameraController | null;
  readonly loop: RenderLoop | null;
  readonly stats: Scene3DStats;
  readonly root: THREE.Group;
  readonly materials: MaterialFactory;
  /** Объект существа на сцене. */
  entity(id: EntityId): CharacterView | undefined;
  prop(id: PropId): PropView | undefined;
  /** API подачи (для перехватов скина и тестов). */
  readonly presentApi: PresentApi | null;
  /** Заполненный `init` загрузчик ассетов. */
  readonly assets: AssetLoader | null;
}

// ─── Реализация ──────────────────────────────────────────────────────────────

const FOG_COLOR = '#9b8794';

export function createScene3D(rctx: RendererContext, opts: Scene3DOptions): Scene3D {
  const session: GameSession = rctx.session;
  const map: CompiledMap = session.map;
  const hooks: Partial<Scene3DHooks> = { ...(opts.hooks ?? {}) };
  const high = rctx.quality === 'high';
  const usePost = opts.postprocess ?? true;
  const ctx = createThreeContext(rctx.container, {
    antialias: !usePost,
    ...(opts.pixelRatio !== undefined ? { pixelRatio: opts.pixelRatio } : {}),
    maxPixelRatio: opts.maxPixelRatio ?? (high ? 1.5 : 1),
    powerPreference: 'high-performance',
  });
  if (opts.pixelated) ctx.canvas.style.imageRendering = 'pixelated';
  const renderer = ctx.renderer;
  const shadows = opts.shadows ?? true;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  renderer.toneMapping = usePost ? THREE.NoToneMapping : THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1;
  const scene = ctx.scene;
  scene.fog = new THREE.FogExp2(FOG_COLOR, Math.min(0.02, (map.def.lighting.fog ?? 0.012) * 0.9));
  scene.background = new THREE.Color(FOG_COLOR);
  const root = new THREE.Group();
  root.name = 'scene3d';
  scene.add(root);

  const mats = createMaterialFactory(opts.materialMode, () => hooks.material);
  const ps: ParticleSystem = createParticleSystem();
  // Источники для вспышек и снарядов — отдельно от запасных источников огненных поверхностей.
  const fxLights: THREE.PointLight[] = [];
  const fxBusy = new Set<THREE.PointLight>();
  const fxFlashes = new Map<THREE.PointLight, { t: number; dur: number; peak: number }>();
  const fxPool = {
    acquire(): THREE.PointLight | null {
      const l = fxLights.find((x) => !fxBusy.has(x)) ?? null;
      if (l) {
        fxBusy.add(l);
        fxFlashes.delete(l);
      }
      return l;
    },
    release(l: THREE.PointLight) {
      l.intensity = 0;
      l.position.set(-100, -100, -100);
      fxBusy.delete(l);
      fxFlashes.delete(l);
    },
  };
  const projectiles: ProjectileSystem = createProjectiles(ps, fxPool);
  const auras: AuraSet = createAuras(ps);
  root.add(ps.group, projectiles.group);

  const characters = new Map<EntityId, CharacterView>();
  const entityColliders = new Map<EntityId, THREE.Object3D>();
  const props = new Map<PropId, PropView>();
  const propColliders = new Map<PropId, THREE.Object3D>();
  const faceOverride = new Map<EntityId, number>();
  const hidden = new Set<EntityId>();
  const surfaces = new Map<string, { kind: string; flame?: FlameHandle; surface?: SurfaceHandle }>();
  const torchFlames: FlameHandle[] = [];
  const stats: Scene3DStats = { fps: 0, frameMs: 0, calls: 0, triangles: 0, particles: 0 };

  let assets: AssetLoader | null = null;
  let kc: KitContext | null = null;
  let lights: SceneLights | null = null;
  let backdrop: Backdrop | null = null;
  let atmosphere: Atmosphere | null = null;
  let kits: BuiltKit[] = [];
  let overlay: OverlayLayer | null = null;
  let controller: CameraController | null = null;
  let loop: RenderLoop | null = null;
  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let outline: OutlineEffect | null = null;
  let outlineHover: OutlineEffect | null = null;
  let presenter: Presenter | null = null;
  let presentApi: PresentApi | null = null;
  let pmrem: THREE.PMREMGenerator | null = null;
  let envTex: THREE.Texture | null = null;
  let detachInput: (() => void) | null = null;
  let unsubState: (() => void) | null = null;
  let lastCamera: THREE.Camera | null = null;
  let shake = 0;
  let time = 0;
  let disposed = false;
  const spareLights: THREE.PointLight[] = [];
  const shakeOffset = new THREE.Vector3();

  const onMesh = (kind: MaterialKind, mesh: THREE.Mesh) => hooks.mesh?.(kind, mesh);

  // ─── Существа ────────────────────────────────────────────────────────────

  /** Есть ли в непоказанной очереди появление этого существа. */
  const spawnPending = (id: EntityId) =>
    session.presentation.queued().some((e) => {
      const sc = spawnChangeOf(e);
      return sc?.id === id && sc.op === 'spawn';
    });

  function addCharacter(c: Creature, state: GameState, initial: boolean): CharacterView | undefined {
    if (!assets || !kc) return undefined;
    let view: CharacterView;
    try {
      view = createCharacter(assets, mats, c, state, onMesh);
    } catch (err) {
      console.warn('scene3d.character', c.id, err);
      return undefined;
    }
    view.root.position.set(c.pos.x, c.pos.y, c.pos.z);
    view.root.rotation.y = c.facing;
    if (c.life.state === 'dead') view.animator.setBase('dead', { instant: true });
    else if (c.life.state === 'downed' || c.life.state === 'stable') view.animator.setBase('downed', { instant: true });
    for (const s of c.statuses) auras.add(`${c.id}:${s.id}`, s.statusId, view.root, view.height);
    if (c.concentration) auras.add(`${c.id}:conc`, 'concentration', view.root, view.height);
    if (!initial && spawnPending(c.id)) {
      view.root.visible = false;
      hidden.add(c.id);
    }
    view.animator.update(0);
    root.add(view.root);
    characters.set(c.id, view);
    entityColliders.set(c.id, view.root);
    return view;
  }

  function removeCharacter(id: EntityId) {
    const v = characters.get(id);
    if (!v) return;
    auras.removeAll(`${id}:`);
    root.remove(v.root);
    v.dispose();
    characters.delete(id);
    entityColliders.delete(id);
  }

  function reconcile(state: GameState, initial: boolean) {
    for (const c of Object.values(state.entities)) {
      const v = characters.get(c.id);
      if (!v) addCharacter(c, state, initial);
      else v.equipment?.apply(c, state);
    }
    for (const id of [...characters.keys()]) if (!state.entities[id]) removeCharacter(id);
  }

  // ─── Поверхности ─────────────────────────────────────────────────────────

  const acquireLight = (): THREE.PointLight | null => spareLights.find((l) => l.intensity === 0) ?? null;

  const surfaceApi = {
    create(h: HazardInstance) {
      if (surfaces.has(h.id)) return;
      const at = new THREE.Vector3(h.center.x, h.center.y, h.center.z);
      if (h.hazard === 'fire' || h.hazard.includes('fire') || h.hazard.includes('burn')) {
        const f = fireSurface(ps, at, h.radius);
        // Свет — из запасных (без перекомпиляции шейдеров при смене числа источников).
        const spare = acquireLight();
        if (spare && f.light) {
          spare.position.copy(f.light.position);
          spare.color.copy(f.light.color);
          spare.distance = f.light.distance;
          const base = f.light;
          f.light = spare;
          base.dispose();
          spare.intensity = 1;
        } else if (f.light) {
          f.light.dispose();
          f.light = null;
        }
        surfaces.set(h.id, { kind: 'fire', flame: f });
      } else {
        const s = greaseSurface(at, h.radius);
        if (h.hazard !== 'grease') {
          const m = s.mesh.material as THREE.MeshStandardMaterial;
          m.color.set(h.hazard.includes('ice') ? '#bfe4f0' : h.hazard.includes('acid') ? '#5e7a1c' : '#3a2f4a');
        }
        root.add(s.mesh);
        surfaces.set(h.id, { kind: h.hazard, surface: s });
      }
    },
    change(h: HazardInstance) {
      const s = surfaces.get(h.id);
      if (!s) return surfaceApi.create(h);
      if (s.surface)
        s.surface.mesh.scale.setScalar(Math.max(0.1, h.radius / Math.max(0.1, s.surface.mesh.scale.x || 1)));
    },
    async remove(h: HazardInstance) {
      const s = surfaces.get(h.id);
      if (!s) return;
      surfaces.delete(h.id);
      if (s.flame) {
        for (const e of s.flame.emitters) e.stop();
        if (s.flame.light) s.flame.light.intensity = 0;
      }
      if (s.surface) await Promise.race([s.surface.remove(), new Promise((r) => setTimeout(r, 1500))]);
    },
  };

  // ─── Точки на теле, повороты ─────────────────────────────────────────────

  const tmpV = new THREE.Vector3();
  function bodyPoint(id: EntityId, where: 'chest' | 'hand' | 'feet' | 'head'): THREE.Vector3 | null {
    const v = characters.get(id);
    if (!v) {
      const c = session.getState().entities[id];
      if (!c) return null;
      return new THREE.Vector3(c.pos.x, c.pos.y + (where === 'feet' ? 0 : 1.1), c.pos.z);
    }
    const p = v.root.getWorldPosition(new THREE.Vector3());
    if (where === 'feet') return p;
    if (where === 'head') return p.add(tmpV.set(0, v.height * 0.95, 0));
    const chest = p.add(tmpV.set(0, v.height * 0.55, 0));
    if (where === 'chest') return chest;
    const yaw = v.root.rotation.y;
    return chest.add(tmpV.set(Math.sin(yaw) * 0.4, 0.15, Math.cos(yaw) * 0.4));
  }

  // ─── Постобработка ───────────────────────────────────────────────────────

  function buildComposer() {
    composer = new EffectComposer(renderer, {
      multisampling: high ? 4 : 0,
      frameBufferType: THREE.HalfFloatType,
    });
    renderPass = new RenderPass(scene, ctx.camera);
    composer.addPass(renderPass);
    const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const vignette = new VignetteEffect({ offset: 0.28, darkness: 0.42 });
    const effects: Effect[] = [];
    if (opts.outline ?? true) {
      outline = new OutlineEffect(scene, ctx.camera, {
        blendFunction: BlendFunction.SCREEN,
        edgeStrength: 2.2,
        visibleEdgeColor: 0xffffff,
        hiddenEdgeColor: 0x553322,
        kernelSize: KernelSize.VERY_SMALL,
        blur: true,
        xRay: true,
      });
      outlineHover = new OutlineEffect(scene, ctx.camera, {
        blendFunction: BlendFunction.SCREEN,
        edgeStrength: 3.2,
        pulseSpeed: 0.4,
        visibleEdgeColor: 0xffffff,
        hiddenEdgeColor: 0x553322,
        kernelSize: KernelSize.VERY_SMALL,
        blur: true,
        xRay: true,
      });
      effects.push(outline, outlineHover);
    }
    effects.push(vignette, toneMapping);
    let effectPass = new EffectPass(ctx.camera, ...effects);
    composer.addPass(effectPass);
    const post: PostprocessContext = {
      scene,
      get camera() {
        return ctx.camera;
      },
      renderer,
      renderPass,
      get effectPass() {
        return effectPass;
      },
      outline: outline,
      toneMapping,
      vignette,
      setEffects(list) {
        (composer as EffectComposer).removePass(effectPass);
        effectPass.dispose();
        effectPass = new EffectPass(ctx.camera, ...list);
        (composer as EffectComposer).addPass(effectPass);
        return effectPass;
      },
      lights: lights as SceneLights,
    };
    hooks.postprocess?.(composer, post);
    composer.setSize(ctx.size.width, ctx.size.height, false);
  }

  /** Контуры подсветки: наведённый — отдельным пульсирующим эффектом, остальные — общим. */
  function applyOutline(items: readonly OutlineItem[]) {
    if (!outline || !outlineHover) return;
    outline.selection.clear();
    outlineHover.selection.clear();
    let baseColor: THREE.Color | null = null;
    for (const it of items) {
      const meshes = it.entity ? characters.get(it.entity)?.meshes : it.prop ? props.get(it.prop)?.meshes : undefined;
      if (!meshes) continue;
      const target = it.hovered ? outlineHover : outline;
      for (const m of meshes) target.selection.add(m);
      if (it.hovered) outlineHover.visibleEdgeColor.copy(it.color);
      else if (!baseColor || it.kind === 'target') baseColor = it.color;
    }
    if (baseColor) outline.visibleEdgeColor.copy(baseColor);
  }

  // ─── Кадр ────────────────────────────────────────────────────────────────

  const UP_Y = new THREE.Vector3(0, 1, 0);
  void UP_Y;
  function frame(dt: number) {
    if (disposed) return;
    // Композер рендерит несколько проходов; статистика — за весь кадр.
    renderer.info.reset();
    time += dt;
    session.live.tick();
    const state = session.getState();
    for (const [id, v] of characters) {
      const pose = session.live.get(id);
      const c = state.entities[id];
      if (pose) {
        v.root.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
        let goal = pose.facing;
        if (pose.moving) faceOverride.delete(id);
        else goal = faceOverride.get(id) ?? pose.facing;
        let d = goal - v.root.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        v.root.rotation.y += d * Math.min(1, dt * 12);
        const life = c?.life.state ?? 'alive';
        if (v.animator.baseState !== 'dead' && v.animator.baseState !== 'downed' && life === 'alive') {
          if (pose.moving) {
            v.animator.setBase(pose.kind === 'walk' && session.live.speed < 3 ? 'walk' : 'run');
            v.animator.setLocomotionScale(session.live.speed / 4.2);
          } else v.animator.setBase('idle');
        }
      }
      v.animator.update(dt);
    }
    for (const p of props.values()) p.update(dt);
    for (const f of torchFlames) f.update(time);
    for (const s of surfaces.values()) {
      s.flame?.update(time);
      s.surface?.update(time, dt);
    }
    atmosphere?.update(time, dt);
    projectiles.update(dt);
    for (const [l, f] of fxFlashes) {
      f.t += dt;
      if (f.t >= f.dur) fxPool.release(l);
      else l.intensity = f.peak * (1 - f.t / f.dur) ** 2;
    }
    controller?.update(dt);
    if (ctx.camera !== lastCamera) {
      lastCamera = ctx.camera;
      composer?.setMainCamera(ctx.camera);
    }
    if (shake > 0.001) {
      shakeOffset.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      ctx.camera.position.add(shakeOffset);
      ctx.camera.updateMatrixWorld();
      shake *= Math.exp(-dt * 7);
    }
    ps.update(dt, ctx.camera, ctx.size.height * ctx.size.pixelRatio);
    overlay?.update(dt);
    hooks.frame?.(dt, self);
    if (composer) composer.render(dt);
    else ctx.render();
    const info = renderer.info.render;
    stats.calls = info.calls;
    stats.triangles = info.triangles;
    stats.particles = ps.live;
    if (loop) {
      stats.fps = loop.stats.fps;
      stats.frameMs = loop.stats.frameMs;
    }
  }

  // ─── Оверлей ─────────────────────────────────────────────────────────────

  function hintsFromVm(): OverlayHints {
    const h = session.vm.hoverInfo();
    if (!h) return {};
    const out: OverlayHints = {};
    if (h.path && !h.path.reachable && h.path.cost > 0)
      out.reachLength = ((h.path.cost + h.path.remaining) * h.path.length) / h.path.cost;
    const at = h.target.entity ? session.live.get(h.target.entity)?.pos : undefined;
    if (at && h.cover !== 'none') out.cover = { at, level: h.cover };
    if (at && h.highGround) out.highGround = { at };
    return out;
  }

  // ─── Renderer ────────────────────────────────────────────────────────────

  const self: Scene3D = {
    hooks,
    options: opts,
    three: ctx,
    get composer() {
      return composer;
    },
    get overlay() {
      return overlay;
    },
    get controller() {
      return controller;
    },
    get loop() {
      return loop;
    },
    get stats() {
      return stats;
    },
    root,
    materials: mats,
    get presentApi() {
      return presentApi;
    },
    get assets() {
      return assets;
    },
    entity: (id) => characters.get(id),
    prop: (id) => props.get(id),

    async init() {
      assets = await createAssetLoader(rctx.assetsBase);
      if (disposed) return;
      // Детализация камня (только pbr).
      let detail: DetailMaps | null = null;
      if (opts.materialMode === 'pbr') {
        try {
          const set = await assets.pbr('castle_wall_slates');
          const nrm = await assets.pbr('monastery_stone_floor');
          detail = { albedo: set.map, normal: nrm.normalMap, scale: 2.2, strength: 0.32, normalStrength: 0.55 };
        } catch (err) {
          console.warn('scene3d.detail', err);
        }
      }
      kc = { assets, mats, detail, onMesh };
      const placements = mapKit(map);
      const decor = generateDecor(map, opts.decorDensity * (high ? 1 : 0.6));
      const needed = new Set<string>([
        ...placements.map((p) => p.piece).filter((k) => !k.startsWith('proc:')),
        ...decor.placements.map((p) => p.piece),
        'kaykit-dungeon/wall',
        ...PROP_MODELS,
        ...EQUIPMENT_MODELS,
        ...CHARACTER_MODELS,
      ]);
      void DECOR_MODELS;
      const results = await Promise.allSettled([...needed].map((k) => (assets as AssetLoader).model(k)));
      for (const r of results) if (r.status === 'rejected') console.warn('scene3d.asset', r.reason);
      if (disposed) return;

      // Небо, туман, окружение.
      const sky = gradientSky();
      const skyMat = sky.material as THREE.ShaderMaterial;
      (skyMat.uniforms.sunDir as THREE.IUniform).value = sunDirection(map);
      (skyMat.uniforms.horizon as THREE.IUniform).value = new THREE.Color(FOG_COLOR).lerp(
        new THREE.Color(PALETTE.skyHorizon),
        0.45,
      );
      sky.position.set(map.def.size.w / 2, 0, map.def.size.d / 2);
      root.add(sky);
      if (opts.materialMode === 'pbr') {
        try {
          const hdr = await assets.hdri('qwantani_dusk_2_puresky_2k');
          pmrem = new THREE.PMREMGenerator(renderer);
          envTex = pmrem.fromEquirectangular(hdr).texture;
          scene.environment = envTex;
          scene.environmentIntensity = 0.32;
        } catch (err) {
          console.warn('scene3d.hdri', err);
        }
      }
      lights = createLights(map, { shadows, shadowSize: high ? 4096 : 2048 });
      root.add(lights.group);
      // Запасные точечные источники для огня (число источников постоянно — без перекомпиляции).
      // По одному: каждый лишний точечный источник дорог даже с нулевой яркостью.
      for (let i = 0; i < 1; i++) {
        const l = new THREE.PointLight('#ff8a3a', 0, 10, 1.6);
        l.position.set(-100, -100, -100);
        spareLights.push(l);
        root.add(l);
      }
      for (let i = 0; i < 1; i++) {
        const l = new THREE.PointLight('#ff8a3a', 0, 8, 1.6);
        l.position.set(-100, -100, -100);
        l.name = `fx-light-${i}`;
        fxLights.push(l);
        root.add(l);
      }

      // Карта, декор, дальний план.
      const kit = await buildKit(placements, kc, 'kit');
      const deco = await buildKit(decor.placements, kc, 'decor');
      kits = [kit, deco];
      root.add(kit.group, deco.group);
      backdrop = buildBackdrop(map, mats);
      root.add(backdrop.group);

      // Пропы.
      const st = session.getState();
      for (const p of map.def.props) {
        try {
          const view = createProp(kc, map, p, st.props[p.id]);
          root.add(view.root);
          props.set(p.id, view);
          propColliders.set(p.id, view.collider);
          if (view.torch) {
            const f = torchFlame(ps, view.torch.flame, true, torchFlames.length * 2.3);
            // Парные факелы ближе 5 м делят один источник посередине: каждый точечный свет — цикл в шейдере
            // каждого пикселя (замер: −0,3 мс на источник при 1080p).
            const twin = torchFlames.find(
              (o) => o.light && f.light && o.light.position.distanceTo(f.light.position) < 5,
            );
            if (twin?.light && f.light) {
              twin.light.position.lerp(f.light.position, 0.5);
              twin.light.distance = 12;
              twin.light.userData.base = 13;
              f.light.dispose();
              f.light = null;
            }
            if (f.light) root.add(f.light);
            torchFlames.push(f);
          }
        } catch (err) {
          console.warn('scene3d.prop', p.id, err);
        }
      }
      atmosphere = createAtmosphere(ps, mats, decor, { w: map.def.size.w, d: map.def.size.d }, { lights: true });
      root.add(atmosphere.group);

      // Существа и опасности.
      reconcile(st, true);
      for (const h of st.hazards) surfaceApi.create(h);
      unsubState = session.subscribe((s) => reconcile(s, false));

      // Оверлеи и камеры.
      overlay = createOverlayLayer(ctx, map, opts.overlayStyle ?? OVERLAY_STYLES.stylized, {
        resolveEntity: (id) => {
          const p = session.live.get(id);
          const v = characters.get(id);
          return p && !hidden.has(id) ? { pos: p.pos, radius: (v?.def.radius ?? 0.38) + 0.02 } : undefined;
        },
        onOutline: applyOutline,
        parent: root,
      });
      const { heightAt, terrainAt } = mapHeightSamplers(map);
      const bounds = boundsFromMap(map, 2);
      const free = createOrbitRig(ctx, {
        minDist: 6,
        maxDist: 30,
        minPolar: 0.55,
        maxPolar: 1.2,
        initialDist: 16,
        yaw: 0,
        bounds,
        heightAt,
        terrainAt,
      });
      const tactical = createTacticalRig(ctx, { bounds, heightAt, terrainAt });
      controller = createCameraController(ctx, {
        free,
        tactical,
        resolveEntity: (id) => session.live.get(id)?.pos,
      });
      const actor = session.input.actor;
      const focus = (actor ? session.live.get(actor)?.pos : undefined) ?? {
        x: map.def.size.w / 2,
        y: 0,
        z: map.def.size.d / 2,
      };
      controller.focus({ point: focus }, { instant: true });
      detachInput = controller.attach(ctx.canvas);
      ctx.camera.far = 400;
      ctx.camera.updateProjectionMatrix();

      // Постобработка.
      if (usePost) buildComposer();
      ctx.onResize((s) => composer?.setSize(s.width, s.height, false));

      // Подача.
      presentApi = {
        session,
        character: (id) => characters.get(id),
        prop: (id) => props.get(id),
        particles: ps,
        projectiles,
        auras,
        surfaces: surfaceApi,
        faceToward(id, p) {
          const v = characters.get(id);
          if (!v) return;
          const dx = p.x - v.root.position.x;
          const dz = p.z - v.root.position.z;
          if (Math.hypot(dx, dz) > 1e-3) faceOverride.set(id, Math.atan2(dx, dz));
        },
        point: bodyPoint,
        setVisible(id, vis) {
          const v = characters.get(id);
          if (v) v.root.visible = vis;
          if (vis) hidden.delete(id);
          else hidden.add(id);
        },
        refreshEquipment(id) {
          const s = session.getState();
          const c = s.entities[id];
          if (c) characters.get(id)?.equipment?.apply(c, s);
        },
        shake(k) {
          shake = Math.max(shake, k);
        },
        flash(at, color, intensity = 6, seconds = 0.35) {
          const l = fxPool.acquire();
          if (!l) return;
          l.position.copy(at);
          l.color.set(color);
          l.distance = 9;
          l.intensity = intensity;
          fxFlashes.set(l, { t: 0, dur: seconds, peak: intensity });
        },
        wait: (ms) => new Promise((r) => setTimeout(r, ms)),
        focus(id) {
          const p = session.live.get(id)?.pos;
          if (p) controller?.focus({ point: p });
        },
      };
      presenter = createPresenter(
        presentApi,
        {
          get presentOverride() {
            return hooks.presentOverride;
          },
        },
        { followTurns: opts.followTurns ?? true, speed: opts.presentSpeed ?? 1 },
      );

      loop = createLoop({ frame }, { maxDelta: 0.1 });
      if (opts.autoStart ?? true) loop.start();
    },

    sync(state) {
      reconcile(state, true);
      for (const [id, v] of characters) {
        const c = state.entities[id];
        if (!c) continue;
        if (hidden.has(id) && !spawnPending(id)) self.presentApi?.setVisible(id, true);
        v.root.position.set(c.pos.x, c.pos.y, c.pos.z);
        if (c.life.state === 'dead') v.animator.setBase('dead', { instant: true });
        else if (c.life.state === 'downed' || c.life.state === 'stable')
          v.animator.setBase('downed', { instant: true });
        else v.animator.setBase('idle', { instant: true });
      }
      for (const [id, p] of props) {
        const s = state.props[id];
        if (s) p.setState(s, true);
      }
      const ids = new Set(state.hazards.map((h) => h.id));
      for (const [id] of surfaces) if (!ids.has(id)) void surfaceApi.remove({ id } as HazardInstance);
      for (const h of state.hazards) surfaceApi.create(h);
    },

    async present(events: GameEvent[]) {
      if (!presenter || disposed) return;
      await presenter.present(events);
    },

    setOverlay(o: OverlayState) {
      overlay?.set(o, hintsFromVm());
    },

    pick(x: number, y: number): PickResult {
      const visible = new Map<EntityId, THREE.Object3D>();
      for (const [id, obj] of entityColliders) if (!hidden.has(id)) visible.set(id, obj);
      return pickMap(ctx, map, x, y, visible, { propColliders });
    },

    worldToScreen(p: Vec3): ScreenPoint {
      return worldToScreen(ctx.camera, ctx.size, p);
    },

    camera: {
      focus: (t, o) => controller?.focus(t, o),
      setMode: (m) => controller?.setMode(m),
      rotate: (deg) => controller?.rotate(deg),
      zoom: (d) => controller?.zoom(d),
    },

    resize(w, h) {
      ctx.resize(w, h);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      loop?.stop();
      detachInput?.();
      unsubState?.();
      controller?.dispose();
      overlay?.dispose();
      for (const id of [...characters.keys()]) removeCharacter(id);
      for (const f of torchFlames) f.stop();
      atmosphere?.dispose();
      backdrop?.dispose();
      lights?.dispose();
      ps.dispose();
      projectiles.dispose();
      composer?.dispose();
      envTex?.dispose();
      pmrem?.dispose();
      for (const k of kits) for (const m of k.meshes) m.dispose();
      mats.dispose();
      assets?.dispose();
      disposeCharacterTextures();
      resetDungeonAtlas();
      ctx.dispose();
    },
  };
  return self;
}
