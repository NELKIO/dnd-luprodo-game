/**
 * `createScene3D` — общая 3D-сцена среза (эталон для S2/S3/S4), реализует `Renderer` (контракты §7):
 * карта из кита KayKit, декор, пропы, персонажи с анимациями, VFX, атмосфера, оверлеи render-core, камеры,
 * постобработка (postprocessing). Скины подключаются хуками (`Scene3DHooks`), не форкая пакет.
 *
 * Рендер не меняет `GameState`: читает `session.getState()`, `session.live` и `session.vm`, а ввод отдаёт хабу через
 * `pick`. Свой RAF-цикл (`createLoop` из render-core) — `session.live.tick()` каждый кадр.
 */
import type { GameSession, PickResult, PresentationProgress } from '@luprodo/game';
import {
  type AdaptiveResolution,
  type AdaptiveResolutionOptions,
  boundsFromMap,
  type CameraBounds,
  type CameraController,
  type CameraRig,
  createAdaptiveResolution,
  createCameraController,
  createLoop,
  createOrbitRig,
  createOverlayLayer,
  createTacticalRig,
  createThreeContext,
  disposeObject3D as disposeTree,
  mapHeightSamplers,
  type OutlineItem,
  OVERLAY_STYLES,
  type OverlayHints,
  type OverlayLayer,
  type OverlayState,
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
  CopyPass,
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
import { buildArena } from './arena';
import { type AssetLoader, createAssetLoader } from './assets';
import { type Atmosphere, createAtmosphere } from './atmosphere';
import { type Backdrop, buildBackdrop } from './backdrop';
import { type BuiltKit, buildKit, type KitContext } from './buildMap';
import { type CharacterSet, createCharacterSet } from './characters';
import type { CharacterAppearance3D } from './characters/appearance3d';
import { EQUIPMENT_MODELS } from './characters/equipmentVisuals';
import {
  CHARACTER_MODELS,
  type CharacterView,
  characterDefFor,
  createCharacter,
  createWildShapeCharacter,
  proceduralBossIdOf,
  proceduralFiendIdOf,
  proceduralSummonIdOf,
  WILD_SHAPE_DEFS,
  warmCharacterAtlases,
  wave2cBossIdOf,
  wave2dBossIdOf,
} from './characters/loadCharacter';
import { createCombatCamera } from './combatCamera';
import { compileMaterials } from './compileMaterials';
import { generateDecor } from './decor';
import { createFieldLayer, type FieldLayer } from './fieldLayer';
import { createKillBeat } from './killBeat';
import { mapKit } from './kitMapping';
import { createLights, gradientSky, type SceneLights, sunDirection } from './lighting';
import { createLightPool } from './lightPool';
import {
  createMaterialFactory,
  type DetailMaps,
  type MaterialFactory,
  type MaterialHook,
  type MaterialKind,
  type MaterialMode,
  PALETTE,
} from './materials/palette';
import { createOcclusionCutaway, type OcclusionCutaway } from './occlusion';
import { createPresenter, isStealthStatus, type PresentApi, type Presenter, type PresentOverride } from './present';
import { batchArenaProps } from './propBatch';
import { createProp, PROP_MODELS, PROP_PROXY_LAYER, type PropView } from './props';
import { retainSharedCaches } from './sharedCaches';
import { isRigTemplate } from './skinned';
import { createSummonWarmup } from './summonWarmup';
import { createSurfaces, type SurfaceSet } from './surfaces';
import { type AuraSet, createAuras } from './vfx/buff';
import { type FlameHandle, roomFlames } from './vfx/fire';
import { spellSurfaces } from './vfx/hazards';
import { createParticleSystem, type ParticleSystem } from './vfx/particles';
import { createProjectiles, type ProjectileSystem } from './vfx/projectile';

// ─── Хуки скинов ─────────────────────────────────────────────────────────────

/**
 * Что получает `hooks.postprocess`: композер и готовые звенья, которые можно переставить или заменить.
 *
 * Цепочка: `[0] RenderPass` (HDR, HalfFloat) → `[1] EffectPass(контуры подсветки, виньетка, тонмаппинг AgX)`.
 * `composer.addPass(pass)` добавляет проход В КОНЕЦ — после тонмаппинга (годится для LDR-проходов: LUT, пиксельный
 * даунсемпл, сетка). Проходы по HDR-кадру (SSAO, блум, туман по глубине) ставьте перед финальным: `addPass(pass, 1)`,
 * или эффектами в `setEffects([...эффекты, ctx.vignette, ctx.toneMapping])`. Буферов нормалей/глубины сцена не
 * отдаёт: эффекту, которому они нужны (SSAO, чернильные рёбра), — свой `NormalPass`/`DepthDownsamplingPass` у
 * `addPass(…, 1)`. Камера активного рига меняется (свободная ↔ тактическая): сцена вызывает
 * `composer.setMainCamera`, проходы и эффекты получают её сами.
 *
 * Хук НЕ вызывается при `postprocess: false` (кадр идёт прямо в холст с тонмаппингом рендерера).
 */
export interface PostprocessContext {
  scene: THREE.Scene;
  /** Активная камера (меняется при переключении свободная ↔ тактическая — `composer.setMainCamera` делает сцена). */
  readonly camera: THREE.Camera;
  renderer: THREE.WebGLRenderer;
  renderPass: RenderPass;
  /** Последний проход эффектов сцены (контуры подсветки, виньетка, тонмаппинг). Скин может убрать его и собрать свой. */
  readonly effectPass: EffectPass;
  /** Контур подсветки (выделение, цели, союзники); `null` при `highlightOutline: false`. */
  highlightOutline: OutlineEffect | null;
  /** Пульсирующий контур наведённого; `null` при `highlightOutline: false`. */
  highlightHover: OutlineEffect | null;
  toneMapping: ToneMappingEffect;
  vignette: VignetteEffect;
  /**
   * Пересобрать финальный проход из списка эффектов (порядок — как в массиве; тонмаппинг обычно последним).
   * Контуры подсветки, не попавшие в список, просто перестают рисоваться.
   */
  setEffects(effects: Effect[]): EffectPass;
  lights: SceneLights;
}

/** Что получает фабрика ригов камеры. */
export interface CameraRigEnv {
  /** Рамка цели камеры (зона `cameraBounds` карты + 24 м). */
  bounds: CameraBounds;
  /** Высота проходимой поверхности (`NaN` над стенами) — цель камеры и стрела орбитальной камеры (пол). */
  heightAt: (x: number, z: number) => number;
  /** Проходимый пол для стрелы; 0 за картой и на непроходимых клетках. */
  terrainAt: (x: number, z: number) => number;
  reducedMotion?: () => boolean;
  map: CompiledMap;
}

/**
 * Фабрика ригов: свободная камера (обязательна) и тактическая (O; нет — клавиша ничего не переключает).
 * Композер, оверлеи, пикинг и `worldToScreen` берут камеру активного рига (`ctx.camera`), в том числе
 * ортографическую. Пиксельный стиль: `createIsoFixedRig(ctx, { angleDeg, rotateStepDeg: 90, snapPixels })` с
 * `snapPixels` = внутренней высоте кадра (`internalHeight`).
 */
export type CameraRigsFactory = (ctx: ThreeCtx, env: CameraRigEnv) => { free: CameraRig; tactical?: CameraRig };

/** Metres and polar angles from vertical; zoom never drives tilt. */
export const DEFAULT_ORBIT = {
  minDist: 2.2,
  maxDist: 56,
  minPolar: (8 * Math.PI) / 180,
  maxPolar: (82 * Math.PI) / 180,
  initialPolar: 0.88,
  initialDist: 17,
} as const;

/**
 * Риги по умолчанию: орбитальная камера в духе BG3 (`DEFAULT_ORBIT`) + тактическая сверху. Стрела
 * орбитальной камеры огибает только пол (галереи, лестницы) — не колонны и стены.
 */
export const defaultCameraRigs: CameraRigsFactory = (ctx, env) => ({
  free: createOrbitRig(ctx, {
    ...DEFAULT_ORBIT,
    yaw: 0,
    bounds: env.bounds,
    heightAt: env.heightAt,
    terrainAt: env.heightAt,
  }),
  tactical: createTacticalRig(ctx, { bounds: env.bounds, heightAt: env.heightAt, terrainAt: env.terrainAt }),
});

export interface Scene3DHooks {
  /**
   * Постобработка: вызывается один раз в `init` после сборки стандартной цепочки
   * `RenderPass → EffectPass(контур, тонмаппинг, виньетка)`. Скин добавляет проходы (SSAO, туман, блум, LUT,
   * пиксельный даунсемпл) или пересобирает финальный проход через `ctx.setEffects`.
   */
  postprocess(composer: EffectComposer, ctx: PostprocessContext): void;
  /**
   * Каждый материал сцены (по виду поверхности) до использования: изменить на месте или вернуть замену.
   * Мимо фабрики материалов (и этого хука, и `mesh`) идут только объекты с именами: `ground:decals` (декали
   * земли, умножение), `vfx:particles:add|alpha` (частицы, свой шейдер), `sky` (градиентное небо), `backdrop:*`
   * (дальний план: окна, силуэты) — скин находит их через `scene.root.getObjectByName`.
   */
  material: MaterialHook;
  /**
   * Каждый созданный меш (кит, пропы, персонажи, снаряды, лужи, птицы): обводка-оболочка (учтите `InstancedMesh`
   * кита и `SkinnedMesh` персонажей), слои, флаги теней.
   */
  mesh(kind: MaterialKind, mesh: THREE.Mesh): void;
  /** Перехват подачи события (см. `present.ts`; `api.default(e)` — стандартная подача внутри перехвата). */
  presentOverride: PresentOverride;
  /** Compile skin-specific render passes against their own scene state. */
  warmup(renderer: THREE.WebGLRenderer, templates: THREE.Group): Promise<void> | undefined;
  /** Initial snapshot, session publications and explicit seeks. No per-frame polling. */
  state(state: Readonly<GameState>): void;
  /** Каждый кадр после обновления сцены, до рендера. */
  frame(dt: number, scene: Scene3D): void;
}

/** Backwards-compatible points-only targeting clients. Never spend the caster's range-ring slots. */
export function meteorPreview(o: OverlayState, points?: readonly Vec3[]): OverlayState {
  const area = o.aoe;
  if (!area || o.aoes?.length || !points?.length) return o;
  const aoes = [];
  for (const origin of points) {
    if (!Number.isFinite(origin.x + origin.y + origin.z)) continue;
    if (origin.x === area.origin.x && origin.y === area.origin.y && origin.z === area.origin.z) continue;
    aoes.push({ ...area, origin });
    if (aoes.length === 3) break;
  }
  return aoes.length ? { ...o, aoes: [...aoes, area] } : o;
}

/** One presentation subscription for both the scene and its field, including custom layers. */
export function presentField(layer: FieldLayer, session: GameSession, p: PresentationProgress) {
  if (p.phase === 'skipped' || p.phase === 'timeout') layer.sync(session.getState());
  else if (p.phase === 'impact') {
    // Skipped/expired batches get a final sync above, never replay their transient strikes.
    if (p.impactOrigin === 'skip' || p.impactOrigin === 'timeout') return;
    if (p.quick || p.impactOrigin === 'headless') layer.sync(session.getState());
    else layer.onImpact(p.events);
  }
}

export interface Scene3DOptions {
  attachFieldLayer?(args: {
    map: CompiledMap;
    session: GameSession;
    root: THREE.Group;
    quality: RendererContext['quality'];
    reducedMotion: () => boolean;
  }): FieldLayer;
  appearances?: Record<string, CharacterAppearance3D>;
  materialMode: MaterialMode;
  /**
   * Контуры подсветки (OutlineEffect по `onOutline` оверлея: выделение, цели, наведённый). По умолчанию — да.
   * Это не «чернильные» контуры стиля: их делает скин (`hooks.mesh` — оболочка, или проход рёбер в `postprocess`).
   */
  highlightOutline?: boolean;
  /** Плотность декора: 0 — без декора, 1 — норма. */
  decorDensity: number;
  hooks?: Partial<Scene3DHooks>;
  /** Стиль тактических оверлеев (по умолчанию `OVERLAY_STYLES.stylized`). */
  overlayStyle?: OverlayStyle;
  /** Постобработка (по умолчанию — да). Без неё рендер идёт прямо в холст с тонмаппингом рендерера. */
  postprocess?: boolean;
  /** MSAA композера, сэмплов: по умолчанию 2 на `high`, 0 на `low` и в пиксельном стиле (`pixelated`/`internalHeight`). */
  multisampling?: number;
  /** Фиксированный DPR рендера (отключает адаптивное разрешение). Для пиксельного стиля лучше `internalHeight`. */
  pixelRatio?: number;
  /** Верхний предел DPR без адаптивного разрешения (по умолчанию для `high` 1,5, на сенсорном экране 1,25; для `low` 1). */
  maxPixelRatio?: number;
  maxRenderPixels?: number;
  /**
   * Пиксельный стиль: кадр рендерится высотой ≈ столько пикселей (270–360) и растягивается на холст в целое число
   * раз без сглаживания (`k = round(высота·DPR / internalHeight)`, DPR рендера = DPR/k), при любом DPR экрана.
   * Включает `pixelated`, отключает адаптивное разрешение и `pixelRatio`, MSAA по умолчанию 0.
   */
  internalHeight?: number;
  /**
   * Адаптивный DPR (render-core `createAdaptiveResolution` по `loop.stats.frameMs`): по умолчанию на `high` —
   * min 1, max 1,5 (не выше DPR экрана), start 1,25 (сенсорный экран: max 1,25, start 1), цель 16,7 мс,
   * гистерезис 2 мс. `false` — выключить (DPR по `maxPixelRatio`); закрепить на ходу — `scene.resolution?.pin(r)`.
   * На `low`, с `pixelRatio` и `internalHeight` — выключен.
   */
  adaptiveResolution?: false | Partial<Omit<AdaptiveResolutionOptions, 'now' | 'devicePixelRatio'>>;
  /** CSS `image-rendering: pixelated` для холста (с `internalHeight` — по умолчанию да). */
  pixelated?: boolean;
  /** Риги камеры (по умолчанию `defaultCameraRigs`: орбитальная + тактическая). */
  cameraRigs?: CameraRigsFactory;
  fogDensity?: number;
  shadows?: boolean;
  /** Камера следует за тем, чей ход. По умолчанию — да. */
  followTurns?: boolean;
  /** Скорость подачи (1 — норма). */
  presentSpeed?: number;
  /** Запускать кадровый цикл в `init` (по умолчанию — да). */
  autoStart?: boolean;
  /** Native vsync by default; low and software renderers are limited to 30 FPS. */
  maxFps?: number;
  /** Вызывается при потере WebGL-контекста (цикл кадров уже остановлен). */
  onContextLost?: () => void;
  /** Вызывается при восстановлении WebGL-контекста (перед повторным запуском/кадром). */
  onContextRestored?: () => void;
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
  /** Effective budget on this context (software rasterizers always use low). */
  readonly quality: RendererContext['quality'];
  readonly three: ThreeCtx;
  readonly composer: EffectComposer | null;
  /** Live change for fixed resolution skins, including switches before init. */
  setRenderProfile(profile: { internalHeight?: number; pixelated: boolean; multisampling: number }): void;
  readonly overlay: OverlayLayer | null;
  readonly controller: CameraController | null;
  readonly loop: RenderLoop | null;
  readonly stats: Scene3DStats;
  /** Адаптивное разрешение (`null` — выключено). */
  readonly resolution: AdaptiveResolution | null;
  readonly root: THREE.Group;
  readonly materials: MaterialFactory;
  /** Объект существа на сцене. */
  entity(id: EntityId): CharacterView | undefined;
  prop(id: PropId): PropView | undefined;
  /** API подачи (для перехватов скина и тестов). */
  readonly presentApi: PresentApi | null;
  /** Заполненный `init` загрузчик ассетов. */
  readonly assets: AssetLoader | null;
  /** Задать множитель скорости анимаций ходов ИИ (`1 | 1.5 | 2`). */
  setNpcSpeed(mult: 1 | 1.5 | 2): void;
  /** Пересканировать `root` на предмет новых групп-окклюдеров (`userData.occluder = true`). */
  refreshOccluders?(): void;
  warmupMaterials?(): Promise<void>;
  start(): void;
}

// ─── Реализация ──────────────────────────────────────────────────────────────

const FOG_COLOR = '#9b8794';
/** Точечных источников в пуле эффектов (снаряды, вспышки, горящие поверхности; поверхностям — не больше одного). */
const FX_LIGHTS = 3;
/** Задержка после завершения финальной подачи/движения перед мягким снижением FPS позади EndScreen, с. */
const ENDED_SETTLE_SEC = 1.5;
/** Частота обновления фона после стабилизации EndScreen (плавно, без рывков 15 FPS). */
const ENDED_FPS = 30;

/**
 * Адаптивный размер карты теней солнца: в пиксельном HD-2D режиме (`internalHeight > 0`) 4096² — 16× перерасход;
 * 1024² (и 1536² на больших аренах > 36 м при `high`) даёт чистые стабильные PCF-тени при минимальной нагрузке GPU.
 */
export function resolveShadowSize(opts: { high: boolean; internalHeight: number; mapSpan: number }): number {
  if (opts.internalHeight > 0) return opts.high && opts.mapSpan > 36 ? 1536 : 1024;
  return opts.high ? 2048 : 1024;
}

/**
 * Освободить геометрии, материалы и не-общие текстуры поддерева.
 * Текстуры общих модульных кэшей (`userData.shared === true`) пропускаются — их удаляет `retainSharedCaches()`,
 * когда закрыта последняя живая сцена.
 */
export function disposeObject3D(root: THREE.Object3D, seen?: Set<object>): void {
  disposeTree(root, seen, isRigTemplate);
}

export function createScene3D(rctx: RendererContext, opts: Scene3DOptions): Scene3D {
  const session: GameSession = rctx.session;
  const map: CompiledMap = session.map;
  const hooks: Partial<Scene3DHooks> = { ...(opts.hooks ?? {}) };
  const mobile = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;
  const maxDpr = rctx.quality === 'high' ? (mobile ? 1.25 : 1.5) : 1;
  const usePost = opts.postprocess ?? true;
  let internalHeight = Math.max(0, opts.internalHeight ?? 0);
  let pixelated = opts.pixelated ?? internalHeight > 0;

  let ctx: ReturnType<typeof createThreeContext>;
  try {
    ctx = createThreeContext(rctx.container, {
      antialias: !usePost && !pixelated,
      rebuildOnRestore: true,
      ...(opts.pixelRatio !== undefined && !internalHeight ? { pixelRatio: opts.pixelRatio } : {}),
      maxPixelRatio: Math.min(maxDpr, opts.maxPixelRatio ?? maxDpr),
      ...(opts.maxRenderPixels ? { maxRenderPixels: opts.maxRenderPixels } : {}),
      powerPreference: rctx.quality === 'high' ? 'high-performance' : 'default',
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`WebGL unavailable: unable to initialize 3D renderer (${detail})`, { cause: err });
  }
  const high = rctx.quality === 'high' && !ctx.softwareRenderer;
  const quality = high ? 'high' : 'low';
  let samples = high ? (opts.multisampling ?? (pixelated ? 0 : 2)) : 0;
  if (!high) {
    opts.multisampling = 0;
    opts.maxFps = opts.maxFps && opts.maxFps > 0 ? Math.min(30, opts.maxFps) : 30;
    opts.maxPixelRatio = 1;
    opts.shadows = false;
  }
  function applyResolution() {
    ctx.canvas.style.imageRendering = pixelated ? 'pixelated' : 'auto';
    if (high && !internalHeight) return ctx.setPixelRatio(null);
    ctx.setPixelRatio((w, h, dpr) => {
      // A DPR cap alone still leaves millions of fragments per pass on large monitors.
      // Keep picking in CSS pixels and maintain an integer upscale for pixel art.
      const budget = ctx.softwareRenderer ? 640 * 360 : 1280 * 720;
      const cap = high ? (mobile ? maxDpr : dpr) : Math.min(1, Math.sqrt(budget / (w * h)));
      if (!internalHeight) return Math.min(dpr, cap, opts.pixelRatio ?? Infinity);
      return dpr / Math.max(Math.ceil(dpr / cap), Math.round((h * dpr) / internalHeight));
    });
  }
  if (!high || internalHeight || pixelated) applyResolution();
  const resolution: AdaptiveResolution | null =
    opts.adaptiveResolution !== false && high && !internalHeight && opts.pixelRatio === undefined
      ? createAdaptiveResolution(ctx, {
          min: 1,
          max: maxDpr,
          start: mobile ? 1 : 1.25,
          targetMs: 1000 / 60,
          hysteresisMs: 2,
          ...(opts.adaptiveResolution || {}),
        })
      : null;
  let renderer = ctx.renderer;
  const shadows = opts.shadows ?? true;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  renderer.toneMapping = usePost ? THREE.NoToneMapping : THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1;
  const scene = ctx.scene;
  scene.environmentIntensity = 0.32;
  const fogDensity = opts.fogDensity ?? Math.min(0.02, (map.def.lighting.fog ?? 0.012) * 0.9);
  const indoor = map.def.lighting.mood?.includes('indoor') || map.def.brushes.some((b) => b.tags?.includes('indoor'));
  const fogColor = indoor ? (map.def.id === 'throneHall' ? '#422039' : '#513852') : FOG_COLOR;
  const fog = new THREE.FogExp2(fogColor, fogDensity);
  scene.fog = fog;
  scene.background = new THREE.Color(fogColor);
  const root = new THREE.Group();
  root.name = 'scene3d';
  scene.add(root);
  const entitiesGroup = new THREE.Group(),
    surfacesGroup = new THREE.Group();
  entitiesGroup.name = 'entitiesGroup';
  surfacesGroup.name = 'surfacesGroup';
  root.add(entitiesGroup, surfacesGroup);

  const releaseCaches = retainSharedCaches();
  const onMesh = (kind: MaterialKind, mesh: THREE.Mesh) => hooks.mesh?.(kind, mesh);
  const mats = createMaterialFactory(opts.materialMode, () => hooks.material);
  const motionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const motionHost = rctx.container.closest?.('[data-game]') ?? rctx.container.parentElement;
  const reducedMotion = () => !!(motionQuery?.matches || motionHost?.hasAttribute('data-lp-reduced-motion'));
  const ps: ParticleSystem = createParticleSystem(reducedMotion);
  const lightPool = createLightPool(root, FX_LIGHTS, 1);
  const projectiles: ProjectileSystem = createProjectiles(ps, lightPool, { mats, onMesh });
  const auras: AuraSet = createAuras(ps);
  const occlusion: OcclusionCutaway = createOcclusionCutaway(root);
  let summons: ReturnType<typeof createSummonWarmup> | undefined;
  const occTargets: { x: number; y: number; z: number; height: number }[] = [];
  // One predicate for both loader and factory: proc: models never require an asset cache hit.
  const procedural = (c: Creature) =>
    c.modelKey === 'spiritual-weapon' ||
    wave2dBossIdOf(c) ||
    wave2cBossIdOf(c) ||
    proceduralBossIdOf(c) ||
    proceduralFiendIdOf(c) ||
    proceduralSummonIdOf(c);
  root.add(ps.group, projectiles.group);

  let assets: AssetLoader | null = null;
  let presenter: Presenter | null = null;
  let fieldLayer: FieldLayer | undefined;
  let killBeat: ReturnType<typeof createKillBeat> | undefined;
  let contact: ReadonlySet<number> | undefined;
  let packetGeneration: number | undefined;
  const stale = () => 'generation' in session.presentation && packetGeneration !== session.presentation.generation;
  let npcSpeed: 1 | 1.5 | 2 = (session.live as { npcSpeed?: 1 | 1.5 | 2 } | undefined)?.npcSpeed ?? 1;
  const beatBlocked = () =>
    stale() ||
    npcSpeed > 1 ||
    !!session.getState().pendingReaction ||
    !!session.getState().dialogue ||
    session.input.mode.kind === 'targeting' ||
    motionHost?.hasAttribute('data-lp-block-beat');
  let lastOutlineItems: readonly OutlineItem[] = [];
  const characters: CharacterSet = createCharacterSet({
    session,
    parent: entitiesGroup,
    auras,
    particles: ps,
    create: (c, st) => {
      if (c.modelKey === 'spiritual-weapon' && summons) return summons.weapon.create(c.id, onMesh);
      if (procedural(c)) {
        return createCharacter(assets, mats, c, st, onMesh, undefined, hooks.material);
      }
      if (!assets) return undefined;
      const { def } = characterDefFor(c);
      if (!assets.has(def.base)) return undefined;
      const appearance =
        opts.appearances?.[c.id] ?? (session as GameSession & Pick<Scene3DOptions, 'appearances'>).appearances?.[c.id];
      return createCharacter(assets, mats, c, st, onMesh, appearance, hooks.material);
    },
    loadModel: async (c) => {
      if (!assets || procedural(c)) return;
      const { def } = characterDefFor(c);
      if (def.base.startsWith('proc:') || assets.has(def.base)) return;
      await assets.model(def.base);
    },
    createWildShape: (c, form) => {
      const def = WILD_SHAPE_DEFS[form];
      if (def.rig === 'procedural' || def.base.startsWith('proc:')) {
        return createWildShapeCharacter(assets, mats, c, form, onMesh);
      }
      if (!assets?.has(def.base)) return undefined;
      return createWildShapeCharacter(assets, mats, c, form, onMesh);
    },
    loadWildShapeModel: async (form) => {
      const def = WILD_SHAPE_DEFS[form];
      if (!assets || def.rig === 'procedural' || def.base.startsWith('proc:') || assets.has(def.base)) return;
      await assets.model(def.base);
    },
    presenting: () => presenter?.active ?? false,
    getNpcSpeed: () => npcSpeed,
    onViewChanged: () => {
      if (shadows) renderer.shadowMap.needsUpdate = true;
      if (outline && outlineHover) applyOutline(lastOutlineItems);
    },
  });
  const surfaces: SurfaceSet = spellSurfaces(
    surfacesGroup,
    createSurfaces({
      parent: surfacesGroup,
      particles: ps,
      lights: lightPool,
      mats,
      onMesh,
      getSpeed: () => npcSpeed * (opts.presentSpeed ?? 1),
    }),
    mats,
  );
  const props = new Map<PropId, PropView>();
  const propList: PropView[] = [];
  const propColliders = new Map<PropId, THREE.Object3D>();
  let syncProps: (() => void) | undefined;
  const pickOptions = {
    propColliders,
    propProxyLayer: PROP_PROXY_LAYER,
    entityProxy: (id: EntityId) => characters.get(id)?.collider,
  };
  const torchFlames: FlameHandle[] = [];
  const stats: Scene3DStats = { fps: 0, frameMs: 0, calls: 0, triangles: 0, particles: 0 };

  let kc: KitContext | null = null;
  let lights: SceneLights | null = null;
  let backdrop: Backdrop | null = null;
  let atmosphere: Atmosphere | null = null;
  let kits: BuiltKit[] = [];
  let overlay: OverlayLayer | null = null;
  let controller: CameraController | null = null;
  let loop: RenderLoop | null = null;
  let composer: EffectComposer | null = null;
  let blitPass: CopyPass | null = null;
  let endedCachedBuf: THREE.WebGLRenderTarget | null = null;
  let cachedLastPass: { renderToScreen: boolean; enabled: boolean; needsSwap: boolean } | null = null;
  function clearEndedCache(): void {
    endedCachedBuf = null;
    if (cachedLastPass) {
      cachedLastPass.renderToScreen = true;
      cachedLastPass = null;
    }
  }
  let renderPass: RenderPass | null = null;
  let outline: OutlineEffect | null = null;
  let outlineHover: OutlineEffect | null = null;
  let presentApi: PresentApi | null = null;
  let pmrem: THREE.PMREMGenerator | null = null;
  let envRt: THREE.WebGLRenderTarget | null = null;
  let environmentSource: THREE.DataTexture | null = null;
  function updateEnvironment() {
    if (!environmentSource || contextLost) return;
    pmrem ??= new THREE.PMREMGenerator(renderer);
    envRt?.dispose();
    envRt = pmrem.fromEquirectangular(environmentSource);
    scene.environment = envRt.texture;
    // Exposure and IBL strength belong to the skin, including after context restoration.
  }
  let detachInput: (() => void) | null = null;
  let unsubState: (() => void) | null = null;
  let unsubPresentation: (() => void) | null = null;
  let unsubResize: (() => void) | null = null;
  let lastCamera: THREE.Camera | null = null;
  let hitStop = 0;
  let time = 0;
  let endedSettle = 0;
  let endedAcc = 0;
  let endedPrimed = false;
  let initStarted = false;
  let disposed = false;
  let contextLost = false;
  let warmingFrame = false;
  let restartLoop = false;
  let restorePause = false;
  let contextLostBanner: HTMLDivElement | null = null;
  let hoverQueued = false,
    hoverX = 0,
    hoverY = 0;
  // Read only transforms that can move a caster. Never traverse the scene during orbit.
  const trackedCasters = new Set<THREE.Object3D>();
  const casterPose = new WeakMap<THREE.Object3D, THREE.Matrix4>();
  const poseMatrix = new THREE.Matrix4();
  let wasAnimating = false;
  function poseChanged(node: THREE.Object3D) {
    poseMatrix.compose(node.position, node.quaternion, node.scale);
    poseMatrix.elements[15] = Number(node.visible);
    const previous = casterPose.get(node);
    if (!previous) casterPose.set(node, poseMatrix.clone());
    else if (previous.equals(poseMatrix)) return false;
    else previous.copy(poseMatrix);
    return true;
  }
  const hiddenStatus = (s: Creature['statuses'][number]) =>
    isStealthStatus(s.statusId) || s.statusId === 'banished' || s.statusId === 'maze';

  const hideContextLostBanner = () => {
    contextLostBanner?.remove();
    contextLostBanner = null;
  };
  const showContextLostBanner = () => {
    if (contextLostBanner || typeof document === 'undefined') return;
    const isEn = document.documentElement?.lang === 'en';
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('data-webgl-context-lost', '1');
    el.textContent = isEn
      ? 'WebGL context lost — waiting for graphics recovery…'
      : 'Контекст WebGL потерян — ожидание восстановления графики…';
    Object.assign(el.style, {
      position: 'absolute',
      left: '50%',
      bottom: '24px',
      transform: 'translateX(-50%)',
      zIndex: '55',
      maxWidth: 'min(90vw, 480px)',
      padding: '10px 16px',
      border: '1px solid #977144',
      background: 'rgba(20, 16, 13, 0.92)',
      color: '#f5ebd7',
      fontFamily: '"Golos Text", system-ui, sans-serif',
      fontSize: '13px',
      textAlign: 'center',
      pointerEvents: 'none',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.65)',
    });
    rctx.container.appendChild(el);
    contextLostBanner = el;
  };
  const onContextLost = (e: Event) => {
    e.preventDefault();
    if (disposed || contextLost) return;
    contextLost = true;
    restartLoop = loop?.running ?? opts.autoStart ?? true;
    restorePause = loop?.paused ?? false;
    loop?.stop();
    pmrem?.dispose();
    pmrem = null;
    if (opts.onContextLost) opts.onContextLost();
    else showContextLostBanner();
  };
  const onContextRestored = () => {
    if (disposed || !contextLost) return;
    contextLost = false;
    renderer = ctx.renderer;
    hideContextLostBanner();
    clearEndedCache();
    endedPrimed = false;
    endedSettle = 0;
    endedAcc = 0;
    if (shadows) {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      if (lights) lights.sun.shadow.needsUpdate = true;
    }
    updateEnvironment();
    composer?.setRenderer(renderer);
    opts.onContextRestored?.();
    if (loop) {
      if (restartLoop) loop.start();
      if (restorePause) loop.pause();
      if (!loop.hidden && !loop.paused) frame(0);
    }
  };
  const contextCanvas = renderer.domElement ?? ctx.canvas;
  contextCanvas?.addEventListener?.('webglcontextlost', onContextLost);
  contextCanvas?.addEventListener?.('webglcontextrestored', onContextRestored);

  // ─── Постобработка ───────────────────────────────────────────────────────

  function buildComposer() {
    composer = new EffectComposer(renderer, {
      multisampling: Math.max(0, Math.floor(samples)),
      frameBufferType: THREE.HalfFloatType,
    });
    renderPass = new RenderPass(scene, ctx.camera);
    composer.addPass(renderPass);
    const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const vignette = new VignetteEffect({ offset: 0.28, darkness: 0.42 });
    const effects: Effect[] = [];
    if (opts.highlightOutline ?? true) {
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
      get renderer() {
        return renderer;
      },
      renderPass,
      get effectPass() {
        return effectPass;
      },
      highlightOutline: outline,
      highlightHover: outlineHover,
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
    blitPass = new CopyPass(null as unknown as THREE.WebGLRenderTarget, false);
    blitPass.renderToScreen = true;
    (blitPass.fullscreenMaterial as THREE.ShaderMaterial).defines.FRAMEBUFFER_PRECISION_HIGH = '1';
  }

  /** Контуры подсветки: наведённый — отдельным пульсирующим эффектом, остальные — общим. */
  function applyOutline(items: readonly OutlineItem[]) {
    lastOutlineItems = items;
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

  /**
   * Повторно вывести уже готовый финальный кадр чистым fullscreen quad copy (1 draw call):
   * без пересчёта 3D-сцены, без теней, без повторного `PaletteDitherEffect` и без `TeamInk.update()`.
   */
  function blitCachedComposerFrame(): boolean {
    if (!composer || !blitPass || !endedCachedBuf) return false;
    blitPass.render(renderer, endedCachedBuf, null, 0, false);
    return true;
  }

  /** Отрендерить композер с сохранением финального пост-кадра в свободный RT и вывести его чистым CopyPass. */
  function renderComposerAndCache(dt: number): void {
    if (!composer) return;
    const last = composer.passes.findLast((p) => p.enabled);
    if (!last || !blitPass) {
      clearEndedCache();
      composer.render(dt);
      return;
    }
    if (cachedLastPass && cachedLastPass !== last) {
      cachedLastPass.renderToScreen = true;
      cachedLastPass = null;
    }
    if (!cachedLastPass && !last.renderToScreen) {
      endedCachedBuf = null;
      composer.render(dt);
      return;
    }
    let swapsBeforeLast = 0;
    for (const pass of composer.passes) {
      if (pass === last) break;
      if (pass.enabled && pass.needsSwap) swapsBeforeLast++;
    }
    // Переключаем `renderToScreen = false` только один раз при входе в кэшируемый режим (без повторных needsUpdate).
    if (!cachedLastPass) {
      last.renderToScreen = false;
      cachedLastPass = last;
    }
    composer.render(dt);
    const writeToOutput = last.needsSwap;
    endedCachedBuf = (swapsBeforeLast % 2 === 0) === writeToOutput ? composer.outputBuffer : composer.inputBuffer;
    blitPass.render(renderer, endedCachedBuf, null, 0, false);
  }

  const frameListeners = new Set<() => void>();
  function frame(dt: number) {
    if (!Number.isFinite(dt) || dt < 0) return;
    if (disposed || contextLost || warmingFrame) return;
    const state = session.getState();
    // Финальный удар, взрыв, падение последнего врага, частицы и пауза 1.5 с перед EndScreen идут на полной частоте
    // с живыми тенями; только после полного затухания мягко снижаем шаг до 30 FPS и блитим кэш чистым CopyPass.
    const endedBusy =
      state.mode === 'ended' &&
      (!session.presentation.isIdle() || session.live.isMoving() || (presenter?.active ?? false));
    if (state.mode === 'ended') {
      if (endedBusy) {
        endedSettle = 0;
        endedAcc = 0;
        clearEndedCache();
        if (endedPrimed) {
          endedPrimed = false;
          if (shadows) renderer.shadowMap.needsUpdate = true;
        }
      } else if (endedPrimed) {
        endedAcc += dt;
        if (endedAcc < 1 / ENDED_FPS) {
          if (blitCachedComposerFrame()) return;
        }
        dt = endedAcc;
        endedAcc = 0;
      } else {
        endedSettle += dt;
        endedAcc = 0;
      }
    } else if (endedPrimed || endedAcc > 0 || endedSettle > 0 || endedCachedBuf || cachedLastPass) {
      endedAcc = 0;
      endedSettle = 0;
      endedPrimed = false;
      clearEndedCache();
      if (shadows) renderer.shadowMap.needsUpdate = true;
    }
    // Композер рендерит несколько проходов; статистика — за весь кадр.
    renderer.info.reset();
    time += dt;
    session.live.tick();
    if (killBeat?.active && (controller?.freeFly || beatBlocked())) killBeat.cancel();
    killBeat?.beforeUpdate(dt);
    // A few frames of contact hold. Never suspend the camera, VFX, live movement or input.
    if (hitStop && reducedMotion()) hitStop = 0;
    const held = Math.min(hitStop, dt);
    hitStop -= held;
    characters.update(dt - held, state);
    for (let i = 0; i < propList.length; i++) (propList[i] as PropView).update(dt);
    for (let i = 0; i < torchFlames.length; i++) (torchFlames[i] as FlameHandle).update(time);
    surfaces.update(time, dt);
    auras.update(time);
    atmosphere?.update(time, dt);
    fieldLayer?.update(dt);
    if (lights) backdrop?.setDaylight?.(lights.sun.color);
    projectiles.update(dt);
    lightPool.update(dt);
    controller?.update(dt);
    killBeat?.afterCamera();
    if (ctx.camera !== lastCamera) {
      lastCamera = ctx.camera;
      // Орто-камера стоит в 80–120 м от сцены: экспоненциальный туман по глубине съел бы кадр. Плотность 0 вместо
      // `scene.fog = null` — без перекомпиляции шейдеров при переключении.
      if ((ctx.camera as THREE.OrthographicCamera).isOrthographicCamera) fog.density = 0;
      else if (!fog.density) fog.density = fogDensity;
      composer?.setMainCamera(ctx.camera);
    }
    if (hoverQueued) {
      hoverQueued = false;
      const pick = self.pick(hoverX, hoverY);
      session.input.pointerMove(pick);
      const kind = session.input.mode.kind;
      if ((kind === 'select' || kind === 'move') && pick.point && !pick.entity && !pick.prop)
        overlay?.moveReticle(pick.point);
    }
    let dirty = false;
    let animating = false;
    if (shadows) for (const node of trackedCasters) if (poseChanged(node)) dirty = true;
    // Прозрачный вырез препятствий (арки, стены, колонны, кроны сакуры) — ноль аллокаций в кадре.
    const charEntries = characters.entries;
    let occCount = 0;
    for (let i = 0; i < charEntries.length; i++) {
      const entry = charEntries[i] as (typeof charEntries)[number];
      if (shadows) {
        if (poseChanged(entry.view.root)) dirty = true;
        if (entry.view.model && poseChanged(entry.view.model)) dirty = true;
      }
      if (!entry.view.root.visible) continue;
      const animator = entry.view.animator;
      if (animator.busy || animator.state === 'walk' || animator.state === 'run') animating = true;
      const c = state.entities[entry.id];
      if (!c || c.life.state === 'dead' || c.statuses.some(hiddenStatus)) continue;
      const p = entry.view.root.position;
      let slot = occTargets[occCount];
      if (!slot) {
        slot = { x: 0, y: 0, z: 0, height: 1.7 };
        occTargets[occCount] = slot;
      }
      slot.x = p.x;
      slot.y = p.y;
      slot.z = p.z;
      slot.height = entry.view.height;
      occCount++;
    }
    occlusion.update(dt, ctx.camera, occTargets, occCount);
    syncProps?.();
    ps.update(dt, ctx.camera, ctx.size.height * ctx.size.pixelRatio);
    if (resolution && dt > 0) resolution.update(dt * 1000);
    overlay?.update(dt);
    hooks.frame?.(dt, self);
    if (shadows && lights) {
      const shadow = lights.sun.shadow;
      shadow.autoUpdate = false;
      if (!shadow.map || shadow.needsUpdate || renderer.shadowMap.needsUpdate || dirty || animating || wasAnimating) {
        shadow.needsUpdate = renderer.shadowMap.needsUpdate = true;
      }
      wasAnimating = animating;
    }
    const readyToPrimeEnded =
      state.mode === 'ended' &&
      !endedBusy &&
      endedSettle >= ENDED_SETTLE_SEC &&
      session.presentation.isIdle() &&
      !session.live.isMoving() &&
      !(presenter?.active ?? false);
    if (composer) {
      if (endedPrimed || readyToPrimeEnded) renderComposerAndCache(dt);
      else composer.render(dt);
    } else {
      ctx.render();
    }
    for (const listener of frameListeners) listener();
    if (readyToPrimeEnded && !endedPrimed) {
      endedPrimed = true;
    }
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

  // ─── Освобождение ────────────────────────────────────────────────────────

  /**
   * Освободить всё, что создано к этому моменту (повторный вызов освобождает то, что успело появиться после
   * прошлого: `init`, прерванный `dispose`, зовёт его после каждого `await`). Контекст WebGL — отдельно.
   */
  function teardown(seen = new Set<object>()) {
    presenter?.cancel();
    killBeat?.cancel();
    killBeat = undefined;
    fieldLayer?.dispose();
    fieldLayer = undefined;
    unsubPresentation?.();
    unsubPresentation = null;
    unsubState?.();
    unsubState = null;
    unsubResize?.();
    unsubResize = null;
    loop?.stop();
    loop = null;
    detachInput?.();
    detachInput = null;
    occlusion.dispose();
    controller?.dispose();
    controller = null;
    overlay?.dispose();
    overlay = null;
    auras.clear();
    characters.dispose();
    summons?.dispose();
    summons = undefined;
    for (const f of torchFlames) f.stop();
    torchFlames.length = 0;
    surfaces.dispose();
    // Пропы и кит остаются в сцене: их геометрии и материалы освободит `ctx.dispose` (`disposeObject3D`).
    syncProps = undefined;
    trackedCasters.clear();
    props.clear();
    propList.length = 0;
    propColliders.clear();
    atmosphere?.group.removeFromParent();
    atmosphere?.dispose();
    atmosphere = null;
    backdrop?.group.removeFromParent();
    backdrop?.dispose();
    backdrop = null;
    lights?.group.removeFromParent();
    lights?.dispose();
    lights = null;
    clearEndedCache();
    blitPass?.dispose();
    blitPass = null;
    composer?.dispose();
    composer = null;
    outline = null;
    outlineHover = null;
    if (envRt && scene.environment === envRt.texture) scene.environment = null;
    envRt?.dispose();
    envRt = null;
    environmentSource = null;
    pmrem?.dispose();
    pmrem = null;
    for (const k of kits) {
      // Собранный, но не добавленный в сцену (`dispose` посреди `init`) — освободить здесь.
      if (!k.group.parent) disposeObject3D(k.group, seen);
    }
    kits = [];
    assets?.dispose(seen);
    assets = null;
  }

  // ─── Renderer ────────────────────────────────────────────────────────────

  const self: Scene3D = {
    hooks,
    options: opts,
    quality,
    three: ctx,
    get composer() {
      return composer;
    },
    setRenderProfile(profile) {
      if (disposed || resolution) return;
      clearEndedCache();
      internalHeight = Math.max(0, profile.internalHeight ?? 0);
      pixelated = profile.pixelated;
      samples = high ? profile.multisampling : 0;
      opts.internalHeight = profile.internalHeight;
      opts.pixelated = pixelated;
      opts.multisampling = samples;
      applyResolution();
      if (composer && composer.multisampling !== samples) composer.multisampling = samples;
      if (lights && shadows) {
        renderer.shadowMap.needsUpdate = true;
        const shadow = lights.sun.shadow;
        const size = resolveShadowSize({ high, internalHeight, mapSpan: Math.max(map.def.size.w, map.def.size.d) });
        if (shadow.mapSize.x !== size) {
          shadow.mapSize.set(size, size);
          shadow.map?.dispose();
          shadow.map = null;
        }
        shadow.needsUpdate = true;
      }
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
    resolution,
    root,
    materials: mats,
    get presentApi() {
      return presentApi;
    },
    get assets() {
      return assets;
    },
    start() {
      if (disposed || !loop) return;
      if (contextLost) restartLoop = true;
      else loop.start();
    },
    async warmupMaterials() {
      if (disposed || contextLost || !renderer.compileAsync) return;
      warmingFrame = true;
      try {
        // Software rasterizers JIT each variant even with a tiny scissor. Limit
        // them to the visible scene, but still submit it offscreen: presenting
        // a cold canvas can block the browser compositor for several seconds.
        const batch = summons?.batch;
        if (batch) {
          const previous = renderer.getRenderTarget();
          // Compile hidden materials for the composer's linear HDR destination.
          let programs: Promise<unknown>;
          try {
            if (composer) renderer.setRenderTarget(composer.inputBuffer);
            ps.combat?.warmup();
            programs = Promise.all([
              compileMaterials(renderer, scene, ctx.camera),
              compileMaterials(renderer, batch, ctx.camera, scene),
              occlusion.warmup(renderer, ctx.camera, scene),
              hooks.warmup?.(renderer, batch),
            ]);
          } finally {
            renderer.setRenderTarget(previous);
          }
          await programs;
          if (disposed || contextLost || rctx.signal?.aborted) return;
          // Three defers driver diagnostics and uniform reflection until first use.
          for (const program of renderer.info.programs ?? []) program.getUniforms();
        }
        // ANGLE/Metal and software drivers can defer work until first draw.
        // Only attach the templates for this offscreen pass; never to gameplay or picking.
        const gl = renderer.getContext();
        if (!composer || !('fenceSync' in gl)) return;
        const target = renderer.getRenderTarget();
        try {
          // Submit the real draw calls without shading another full-screen
          // battle on every preset switch. Keep the centre triangle in view.
          const buffer = composer.inputBuffer;
          const scissor = buffer.scissor.clone();
          const clipped = buffer.scissorTest;
          buffer.scissor.set(Math.max(0, (buffer.width >> 1) - 4), Math.max(0, (buffer.height >> 1) - 4), 8, 8);
          buffer.scissorTest = true;
          if (batch) {
            ctx.camera.getWorldDirection(batch.position).multiplyScalar(5).add(ctx.camera.position);
            scene.add(batch);
          }
          try {
            renderer.setRenderTarget(buffer);
            renderer.render(scene, ctx.camera);
          } finally {
            batch?.removeFromParent();
            buffer.scissor.copy(scissor);
            buffer.scissorTest = clipped;
          }
        } finally {
          renderer.setRenderTarget(target);
        }
        const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (!fence) return;
        try {
          gl.flush();
          // A stalled driver must not hold up initialization indefinitely.
          const deadline = performance.now() + 10_000;
          while (!disposed && !contextLost && !rctx.signal?.aborted && performance.now() < deadline) {
            if (gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) break;
            await new Promise((resolve) => setTimeout(resolve, 16));
          }
        } finally {
          gl.deleteSync(fence);
        }
      } finally {
        warmingFrame = false;
      }
    },
    refreshOccluders() {
      // The optional spring grove uses courtyard coordinates. Root it on the outer masonry abutment piers,
      // never over the open chasm and never on walkable bridge tiles. Refit before taking the cutaway bounds.
      if (map.def.id === 'astralBridge') {
        const grove = root.getObjectByName('s4:sakura-trees');
        const footholds = [
          [0.6, 4.2],
          [0.6, 10.4],
          [0.6, 29.8],
          [43.4, 4.2],
          [43.4, 23.6],
          [43.4, 29.8],
        ] as const;
        grove?.children.forEach((tree, i) => {
          const at = footholds[i];
          if (at) tree.position.set(at[0], 0, at[1]);
        });
      }
      occlusion.refresh();
      if (shadows) renderer.shadowMap.needsUpdate = true;
    },
    entity: (id) => characters.get(id),
    prop: (id) => props.get(id),

    async init() {
      if (disposed || initStarted) return;
      initStarted = true;
      // The host can disappear while the asset loader or shader compilation is still pending.
      if (rctx.signal?.aborted) return self.dispose();
      rctx.signal?.addEventListener('abort', self.dispose, { once: true });
      // После каждого `await`: `dispose` мог прийти посреди загрузки — освободить то, что успело появиться.
      const gone = () => {
        if (!disposed) return false;
        teardown();
        return true;
      };
      // После dispose может отклониться запрос каталога или сборка кита из уже очищенного кэша.
      const loadError = (err: unknown) => {
        if (!disposed) throw err;
        return null;
      };
      const fetchCatalog: typeof fetch = (url, init) => fetch(url, { ...init, signal: rctx.signal });
      assets = await createAssetLoader(rctx.assetsBase, fetchCatalog).catch(loadError);
      if (!assets || gone()) return;
      const loader = assets;
      // Детализация камня (только pbr).
      let detail: DetailMaps | null = null;
      const rich = high && opts.materialMode === 'pbr';
      if (rich) {
        try {
          const set = await loader.pbr('dirt');
          if (gone()) return;
          detail = {
            albedo: set.map,
            normal: set.normalMap,
            arm: set.arm,
            scale: 2.45,
            strength: 0.32,
            normalStrength: 0.38,
          };
          mats.setTerrainDetail?.(detail);
        } catch (err) {
          if (!disposed) console.warn('scene3d.detail', err);
        }
        if (gone()) return;
      }
      kc = { assets: loader, mats, detail, onMesh };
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
      const results = await Promise.allSettled([...needed].map((k) => loader.model(k)));
      if (gone()) return;
      for (const r of results) if (r.status === 'rejected') console.warn('scene3d.asset', r.reason);
      warmCharacterAtlases(loader);

      if (rich) {
        try {
          const hdr = await loader.hdri('qwantani_dusk_2_puresky_2k');
          if (!disposed) {
            environmentSource = hdr;
            updateEnvironment();
          }
        } catch (err) {
          if (!disposed) console.warn('scene3d.hdri', err);
        }
        if (gone()) return;
      }

      // Карта и декор (куски загружены — сборка без сети).
      const kit = await buildKit(placements, kc, 'kit').catch(loadError);
      if (!kit) return;
      kits.push(kit);
      if (gone()) return;
      const deco = await buildKit(decor.placements, kc, 'decor').catch(loadError);
      if (!deco) return;
      kits.push(deco);
      if (gone()) return;

      // Дальше — синхронно до конца `init`.
      // Небо, туман, свет.
      const sky = gradientSky();
      const skyMat = sky.material as THREE.ShaderMaterial;
      // A dark ceiling rather than blue daylight in the gaps above the outer galleries.
      sky.userData.indoor = indoor;
      if (indoor) {
        (skyMat.uniforms.sunDir as THREE.IUniform).value.set(0, 0, 0);
        (skyMat.uniforms.top as THREE.IUniform).value.set('#120f21');
        (skyMat.uniforms.mid as THREE.IUniform).value.set(fogColor).multiplyScalar(0.45);
        (skyMat.uniforms.horizon as THREE.IUniform).value.set(fogColor);
      } else {
        (skyMat.uniforms.sunDir as THREE.IUniform).value = sunDirection(map);
        (skyMat.uniforms.horizon as THREE.IUniform).value = new THREE.Color(FOG_COLOR).lerp(
          new THREE.Color(PALETTE.skyHorizon),
          0.45,
        );
      }
      sky.position.set(map.def.size.w / 2, 0, map.def.size.d / 2);
      root.add(sky);
      const mapSpan = Math.max(map.def.size.w, map.def.size.d);
      lights = createLights(map, {
        shadows,
        shadowSize: resolveShadowSize({ high, internalHeight, mapSpan }),
      });
      root.add(lights.group);
      root.add(kit.group, deco.group, buildArena(map, kc));
      backdrop = buildBackdrop(map, mats);
      root.add(backdrop.group);

      // Пропы.
      const st = session.getState();
      const fixtures: THREE.Vector3[] = [];
      for (const p of map.def.props) {
        try {
          const view = createProp(kc, map, p, st.props[p.id]);
          root.add(view.root);
          props.set(p.id, view);
          propList.push(view);
          if (shadows)
            for (const mesh of view.meshes) {
              if (!mesh.castShadow) continue;
              for (let n: THREE.Object3D | null = mesh; n && n !== root; n = n.parent) trackedCasters.add(n);
            }
          propColliders.set(p.id, view.collider);
          if (view.torch) fixtures.push(view.torch.flame);
        } catch (err) {
          console.warn('scene3d.prop', p.id, err);
        }
      }
      syncProps = batchArenaProps(root, propList, kit.group, deco, kc, opts.highlightOutline === false || !usePost);
      const academy = map.def.id === 'academyHall';
      for (const f of roomFlames(ps, fixtures, academy ? 4 : Infinity)) {
        if (f.light) root.add(f.light);
        torchFlames.push(f);
      }
      atmosphere = createAtmosphere(
        ps,
        mats,
        decor,
        { w: map.def.size.w, d: map.def.size.d },
        { lights: !academy, onMesh },
      );
      root.add(atmosphere.group);
      const attachFieldLayer = opts.attachFieldLayer ?? (map.def.field ? createFieldLayer : undefined);
      fieldLayer = attachFieldLayer?.({ map, session, root, quality, reducedMotion });
      fieldLayer?.sync(st);
      hooks.state?.(st);

      // Существа и опасности.
      if (!ctx.softwareRenderer) summons = createSummonWarmup(mats);
      characters.syncEntities(st, true);
      for (const h of st.hazards) surfaces.create(h);
      if (gone()) return;
      unsubState = session.subscribe((s) => {
        const dirty = characters.syncEntities(s, false);
        if (dirty && shadows) renderer.shadowMap.needsUpdate = true;
        hooks.state?.(s);
      });

      // Оверлеи и камеры.
      overlay = createOverlayLayer(ctx, map, opts.overlayStyle ?? OVERLAY_STYLES.stylized, {
        resolveEntity: (id) => {
          const p = session.live.get(id);
          const v = characters.get(id);
          return p && !characters.hidden(id) ? { pos: p.pos, radius: (v?.def.radius ?? 0.38) + 0.02 } : undefined;
        },
        onOutline: applyOutline,
        targeting: session,
        reducedMotion,
        parent: root,
      });
      const { heightAt, terrainAt } = mapHeightSamplers(map);
      const rigs = (opts.cameraRigs ?? defaultCameraRigs)(ctx, {
        bounds: boundsFromMap(map, 24),
        reducedMotion,
        heightAt,
        terrainAt,
        map,
      });
      // gradientSky projects to p.xyww, independent of the far plane.
      for (const r of [rigs.free, rigs.tactical]) {
        if (!r || r.camera.far >= 380) continue;
        r.camera.far = 380;
        r.camera.updateProjectionMatrix();
      }
      // Rendered roots include procedural movement (notably the jump arc).
      const position = (id: EntityId) => characters.get(id)?.root.position ?? session.live.get(id)?.pos;
      const center = { x: map.def.size.w / 2, y: 0, z: map.def.size.d / 2 };
      const resolveHome = () => {
        const actor = session.input.actor ?? session.getState().combat?.turn.actorId;
        return (actor ? position(actor) : undefined) ?? center;
      };
      controller = createCameraController(ctx, {
        resolveHome,
        reducedMotion,
        free: rigs.free,
        ...(rigs.tactical ? { tactical: rigs.tactical } : {}),
        resolveEntity: position,
      });
      const actor =
        session.input.actor ?? (opts.followTurns !== false ? session.getState().combat?.turn.actorId : undefined);
      const focus = (actor ? position(actor) : undefined) ?? center;
      controller.focus({ point: focus }, { instant: true });
      detachInput = controller.attach(ctx.canvas);

      // Постобработка.
      if (usePost) buildComposer();
      unsubResize = ctx.onResize((s) => {
        endedPrimed = false;
        endedSettle = 0;
        clearEndedCache();
        composer?.setSize(s.width, s.height, false);
      });

      // Подача.
      presentApi = {
        ...createCombatCamera(ctx, controller, position, reducedMotion),
        reducedMotion,
        session,
        character: (id) => characters.get(id),
        prop: (id) => props.get(id),
        particles: ps,
        projectiles,
        auras,
        surfaces,
        faceToward: (id, p) => characters.faceToward(id, p),
        point: (id, where) => characters.point(id, where),
        jump: (id, from, to, o) => characters.playJump(id, from, to, o),
        setVisible: (id, v) => characters.setVisible(id, v),
        syncEntities() {
          if (characters.syncEntities(session.getState(), false) && shadows) renderer.shadowMap.needsUpdate = true;
        },
        refreshEquipment(id) {
          const s = session.getState();
          const c = s.entities[id];
          if (c) characters.get(id)?.equipment?.apply(c, s);
        },
        killBeat(plan) {
          if (controller?.freeFly || !contact?.has(plan.anchorSeq) || beatBlocked()) return;
          const stop = killBeat?.start(plan);
          if (stop) {
            hitStop = 0;
            controller?.shake(0, 0);
          }
          return stop;
        },
        hitStop(seconds) {
          if (!killBeat?.active && !reducedMotion() && Number.isFinite(seconds))
            hitStop = Math.max(hitStop, Math.min(0.075, seconds));
        },
        shake(k, duration = 0.32 / npcSpeed) {
          if (killBeat?.active || reducedMotion() || !Number.isFinite(k)) return;
          const cam = ctx.camera;
          const extent =
            cam instanceof THREE.OrthographicCamera
              ? (cam.top - cam.bottom) / cam.zoom
              : controller
                ? cam.position.distanceTo(controller.rig.target)
                : 15;
          controller?.shake(k * 0.38 * THREE.MathUtils.clamp(extent / 15, 0.35, 1.3), duration);
        },
        flash(at, color, intensity = 6, seconds = 0.35) {
          lightPool.flash(at, color, intensity, seconds);
        },
        wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      };
      killBeat = createKillBeat(ctx, controller, root, presentApi);
      presenter = createPresenter(
        presentApi,
        {
          get presentOverride() {
            return hooks.presentOverride;
          },
        },
        {
          followTurns: opts.followTurns ?? true,
          speed: opts.presentSpeed ?? 1,
          getNpcSpeed: () => npcSpeed,
          onImpact: (events) => session.presentation.notifyImpact?.(events),
        },
      );
      // Пакет, просроченный очередью или пропущенный (`skipAll`), прерывается: подача не трогает сцену после.
      if (gone()) return;
      unsubPresentation = session.presentation.subscribe((p) => {
        if (fieldLayer) presentField(fieldLayer, session, p);
        if (p.phase === 'start') packetGeneration = p.generation;
        contact =
          p.phase === 'impact' && p.impactOrigin === 'contact' && !p.quick && p.generation === packetGeneration
            ? new Set(p.events.map((e) => e.seq))
            : undefined;
        if (p.phase === 'timeout' || p.phase === 'skipped') {
          presenter?.cancel();
          hitStop = 0;
          characters.cancelJump();
        }
        if (p.phase !== 'start' && p.phase !== 'impact') characters.revealSettledSpawns();
      });

      if (gone()) return;
      occlusion.refresh();
      loop = createLoop({ frame }, { maxDelta: 0.1, maxFps: opts.maxFps ?? 0 });
      if (opts.autoStart ?? true) self.start();
    },

    sync(state) {
      if (disposed) return;
      endedPrimed = false;
      endedSettle = 0;
      endedAcc = 0;
      clearEndedCache();
      if (shadows) renderer.shadowMap.needsUpdate = true;
      presenter?.cancel();
      killBeat?.cancel();
      contact = undefined;
      fieldLayer?.sync(state);
      hooks.state?.(state);
      controller?.stopFollow();
      hitStop = 0;
      // Snap also restores status auras after a seek or skipped presentation.
      characters.snap(state);
      for (const [id, p] of props) {
        const s = state.props[id];
        p.setState(s ?? {}, true);
      }
      syncProps?.();
      const ids = new Set(state.hazards.map((h) => h.id));
      for (const id of surfaces.ids()) if (!ids.has(id)) void surfaces.remove({ id } as HazardInstance);
      for (const h of state.hazards) surfaces.create(h);
    },

    stagesMovement: true,
    async present(events: GameEvent[]) {
      if (!presenter || disposed) return;
      await presenter.present(events);
    },

    setOverlay(o: OverlayState) {
      // Keep bell, chalk, and the previous timeline independent of movement reach hints.
      const mode = session.input.mode;
      if (mode.kind === 'targeting' && mode.choice.action === 'meteorSwarm' && o.aoe) {
        o = meteorPreview(o, o.aoe.points);
      }
      overlay?.set(o, hintsFromVm());
    },

    queueHover(x, y) {
      hoverQueued = true;
      hoverX = x;
      hoverY = y;
    },
    cancelHover() {
      hoverQueued = false;
    },
    pick(x: number, y: number): PickResult {
      return pickMap(ctx, map, x, y, characters.colliders(), pickOptions);
    },

    onRenderedFrame(listener) {
      frameListeners.add(listener);
      return () => frameListeners.delete(listener);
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

    setNpcSpeed(mult) {
      npcSpeed = mult;
    },

    resize(w, h) {
      ctx.resize(w, h);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      rctx.signal?.removeEventListener('abort', self.dispose);
      presentApi = null;
      frameListeners.clear();
      contextCanvas?.removeEventListener?.('webglcontextlost', onContextLost);
      contextCanvas?.removeEventListener?.('webglcontextrestored', onContextRestored);
      hideContextLostBanner();
      const seen = new Set<object>();
      teardown(seen);
      ps.group.removeFromParent();
      projectiles.group.removeFromParent();
      ps.dispose();
      projectiles.dispose();
      // Kit meshes may alias the loader's geometry and the material factory's textures.
      disposeObject3D(scene, seen);
      mats.dispose(seen);
      scene.clear();
      releaseCaches();
      ctx.dispose();
      resolution?.dispose();
    },
  };
  return self;
}
