/** S4 live styles share the scene, camera, passes, animation and input subscriptions. */
import { type OverlayState, type PickResult, readRenderStyle } from '@luprodo/game';
import type { Renderer, RendererContext } from '@luprodo/render-core';
import type { GameEvent, GameState, Vec3 } from '@luprodo/rules';
import { type CharacterAppearance3D, createScene3D, type Scene3D, type Scene3DHooks } from '@luprodo/scene3d';
import * as THREE from 'three';
import { createS4MaterialHook, retuneS4Lighting } from './materials';
import { type ResolvedMood, readSceneMood, resolveMoodProfile, type SceneMood, sceneMoodContext } from './mood';
import type { S4PresetId } from './palette';
import { installS4Post, type S4Post } from './post';
import { buildSakuraTrees, createSakuraPetals, isOutdoorMap } from './sakuraDecor';
import {
  buildScene3DOptions,
  moodBloom,
  overlayFor,
  resolveS4Settings,
  S4_HIDDEN_DECOR,
  type S4Settings,
  type VisualStyleId,
} from './settings';
import {
  createLightStabilizer,
  renderHeightOf,
  type S4LightStabilizer,
  snapOrthoCameraToRenderGrid,
} from './stabilize';

/**
 * Тип карты теней S4. `PCFShadowMap` стабильнее `BasicShadowMap` в пиксельном кадре: тексель тени (≈1 см) мельче
 * пикселя кадра (≈3 см), и без фильтрации край тени при сдвиге камеры выбирает «случайный» тексель — лесенка
 * ползёт. PCF усредняет соседние тексели, а тун-рампа всё равно даёт чёткую ступень тени.
 */
export const S4_SHADOW_MAP_TYPE: THREE.ShadowMapType = THREE.PCFShadowMap;

export interface S4RendererOptions {
  visualStyle?: VisualStyleId;
  mood?: SceneMood;
  appearances?: Record<string, CharacterAppearance3D>;
  settings?: Partial<Omit<S4Settings, 'profile'>>;
  followTurns?: boolean;
  autoStart?: boolean;
}

export interface S4Renderer extends Renderer {
  readonly scene3d: Scene3D;
  /** Wait for outstanding shader work before driving a manual frame. */
  whenReady(): Promise<void>;
  readonly visualStyle: VisualStyleId;
  setVisualStyle(style: VisualStyleId): void;
  readonly mood: SceneMood;
  readonly resolvedMood: ResolvedMood;
  setMood(mood: SceneMood): void;
  readonly preset: S4PresetId;
  setPreset(preset: S4PresetId): void;
  setNpcSpeed(mult: 1 | 1.5 | 2): void;
  readonly settings: S4Settings;
  readonly post: S4Post | null;
  readonly lights: S4LightStabilizer;
}

export function createS4Renderer(ctx: RendererContext, opts: S4RendererOptions = {}): S4Renderer {
  const query = new URLSearchParams(globalThis.location?.search).get('preset');
  const mapDef = ctx.session.map.def;
  const spire = mapDef.id?.startsWith('spire_');
  const overVoid = mapDef.brushes?.some((brush) => brush.material === 'void');
  const timeOfDay = mapDef.lighting?.timeOfDay;
  const isDarkTime = timeOfDay === 'dusk' || timeOfDay === 'night';
  const sunny =
    (mapDef.id === 'trialCourtyard' && timeOfDay !== 'night') ||
    (['provincialRoad', 'caravanAmbush'].includes(mapDef.id) && !isDarkTime);
  const preset =
    opts.settings?.preset ?? (query === 'twilight' || query === 'sakura' ? query : sunny ? 'sakura' : 'twilight');
  const visualStyle = opts.visualStyle ?? opts.settings?.visualStyle ?? readRenderStyle();
  let mood = opts.mood ?? readSceneMood();
  let context = sceneMoodContext(mapDef);
  const profile = resolveMoodProfile(preset, context, mood);
  const settings = resolveS4Settings(ctx.quality, { ...opts.settings, preset, visualStyle, profile });
  const materials = createS4MaterialHook(
    settings.toonSteps,
    settings.preset,
    visualStyle,
    () => settings.quality === 'high',
    profile,
  );
  let trees: ReturnType<typeof buildSakuraTrees> | undefined;
  let petals: ReturnType<typeof createSakuraPetals> | undefined;
  let ready = false;
  const stabilizer = createLightStabilizer();
  let disposed = false;
  let post: S4Post | null = null;

  const hooks: Partial<Scene3DHooks> = {
    material: materials.hook,
    warmup: (renderer, templates) => post?.teamInk?.warmup(renderer, templates),
    state(state) {
      const next = sceneMoodContext(mapDef, state);
      if (next.weather === context.weather && next.pressure === context.pressure) return;
      context = next;
      if (mood === 'auto') updateMood();
    },
    postprocess: (composer, pctx) => {
      post = installS4Post(composer, pctx, settings, {
        session: ctx.session,
        entity: (id) => scene.entity(id),
        prop: (id) => scene.prop(id),
      });
    },
    frame: (dt, s) => {
      const anti = settings.antiFlicker;
      if (anti.stableLights) stabilizer.apply();
      if (anti.renderGridSnap && s.three.camera instanceof THREE.OrthographicCamera)
        snapOrthoCameraToRenderGrid(s.three.camera, renderHeightOf(s.three.size));
      if (trees?.visible) trees.syncBatches();
      if (petals?.mesh.visible) petals.update(dt, renderHeightOf(s.three.size));
    },
  };

  const options = buildScene3DOptions(settings, {
    hooks,
    ...(opts.followTurns !== undefined ? { followTurns: opts.followTurns } : {}),
    autoStart: false,
  });
  // Ground scatter assumes a continuous courtyard; otherwise tufts hang in the rifts.
  if (spire || overVoid) options.decorDensity = 0;
  if (opts.appearances) options.appearances = opts.appearances;
  options.onContextRestored = () => {
    if (ready) refreshStyle();
  };
  const scene = createScene3D(ctx, options);
  // The actual WebGL backend is known only after creating the drawing context.
  // Resolve before init builds materials and passes, and retain the budget on live switches.
  if (scene.quality === 'low') {
    if (settings.quality !== 'low') {
      Object.assign(settings, resolveS4Settings('low', { ...opts.settings, preset, visualStyle, profile }));
      if (!spire && !overVoid) options.decorDensity = settings.decorDensity;
      scene.setRenderProfile(settings);
    }
    settings.shadows = scene.three.renderer.shadowMap.enabled;
  }

  // Serialize rewarms: a rapid sequence of profile switches should never
  // draw a stale batch into a resized target or resume before the last switch.
  let warming: Promise<void> | undefined;
  let requested = false;
  function warm() {
    requested = true;
    warming ??= (async () => {
      while (requested && !disposed && !ctx.signal?.aborted) {
        requested = false;
        await scene.warmupMaterials?.();
      }
    })().finally(() => {
      warming = undefined;
    });
    return warming;
  }
  function refreshStyle() {
    applyAtmosphere();
    void warm().catch((err) => {
      if (!disposed) console.warn('S4 shader warmup', err);
    });
  }

  function updateMood() {
    settings.profile = resolveMoodProfile(settings.preset, context, mood);
    if (settings.visualStyle === 'classic') return;
    if (!opts.settings?.bloom)
      Object.assign(settings.bloom, moodBloom(settings.profile, settings.visualStyle === 'diorama'));
    materials.setPreset(settings.preset, settings.profile);
    post?.applyMood(settings);
    if (ready) retuneS4Lighting(scene, settings.preset, settings.visualStyle, spire, settings.profile);
  }

  function applyAtmosphere() {
    // The Spire stage grades its own sky and existing three lights. Even a forced
    // spring preset must not replace that rig, scatter petals or grow trees.
    for (const name of S4_HIDDEN_DECOR) {
      const obj = scene.root.getObjectByName(name);
      if (obj) obj.visible = !settings.antiFlicker.hiddenDecor.includes(name);
    }
    if (settings.antiFlicker.stableLights) {
      stabilizer.collect(scene.root);
      stabilizer.apply();
    } else stabilizer.clear();
    retuneS4Lighting(scene, settings.preset, settings.visualStyle, spire, settings.profile);
    if (spire) return;
    const spring = settings.preset === 'sakura';
    const outdoor = isOutdoorMap(mapDef) && !overVoid;
    // The trade road has its own groves. The courtyard layout would put a
    // decorative tree through the western approach and two under the ridges.
    const showSakura =
      spring && outdoor && ctx.session.map.def.id !== 'provincialRoad' && ctx.session.map.def.id !== 'caravanAmbush';
    if (showSakura && !trees) {
      const size = ctx.session.map.def.size;
      trees = buildSakuraTrees(size, materials.toonRamp, materials.hook);
      petals = createSakuraPetals(size);
      scene.root.add(trees, petals.mesh);
      scene.refreshOccluders?.();
      trees.syncBatches();
    }
    if (trees && trees.visible !== showSakura) {
      trees.visible = showSakura;
      if (settings.shadows) scene.three.renderer.shadowMap.needsUpdate = true;
    }
    if (petals) petals.mesh.visible = showSakura;
  }

  // Стабильные тени без «ползущей» лесенки (задаём до `init` и компиляции материалов).
  scene.three.renderer.shadowMap.type = S4_SHADOW_MAP_TYPE;

  return {
    get scene3d() {
      return scene;
    },
    settings,
    get mood() {
      return mood;
    },
    get resolvedMood() {
      return settings.profile.mood;
    },
    setMood(next) {
      if (disposed || next === mood) return;
      mood = next;
      updateMood();
    },
    get visualStyle() {
      return settings.visualStyle;
    },
    setVisualStyle(next) {
      if (disposed || next === settings.visualStyle) return;
      const resolved = resolveS4Settings(settings.quality, {
        ...opts.settings,
        preset: settings.preset,
        visualStyle: next,
        profile: settings.profile,
        shadows: settings.shadows,
      });
      Object.assign(settings, resolved);
      scene.setRenderProfile(settings);
      materials.setPreset(settings.preset, settings.profile);
      materials.setVisualStyle(next, settings.toonSteps);
      options.overlayStyle = overlayFor(settings);
      scene.overlay?.setStyle(options.overlayStyle);
      post?.applyPreset(settings);
      if (ready) refreshStyle();
    },
    get preset() {
      return settings.preset;
    },
    setPreset(next) {
      if (disposed || next === settings.preset) return;
      const resolved = resolveS4Settings(settings.quality, {
        ...opts.settings,
        preset: next,
        profile: resolveMoodProfile(next, context, mood),
        visualStyle: settings.visualStyle,
      });
      settings.preset = next;
      settings.profile = resolved.profile;
      settings.outline = resolved.outline;
      settings.paletteDither = resolved.paletteDither;
      settings.bloom = resolved.bloom;
      materials.setPreset(next, settings.profile);
      // До init стиль прочитает сама сцена; после — меняем уже созданный слой без пересборки.
      options.overlayStyle = overlayFor(settings);
      scene.overlay?.setStyle(options.overlayStyle);
      post?.applyPreset(settings);
      if (ready) refreshStyle();
    },
    get post() {
      return post;
    },
    lights: stabilizer,

    whenReady: () => warming ?? Promise.resolve(),
    async init() {
      await scene.init();
      if (disposed || ctx.signal?.aborted || !scene.presentApi) return; // освобождён посреди загрузки (F9)
      ready = true;
      applyAtmosphere();
      await warm();
      if (!disposed && !ctx.signal?.aborted && opts.autoStart !== false) scene.start?.();
    },
    sync: (state: GameState) => scene.sync(state),
    stagesMovement: scene.stagesMovement,
    present: (events: GameEvent[]) => scene.present(events),
    setOverlay: (o: OverlayState) => scene.setOverlay(o),
    queueHover: (x, y) => scene.queueHover?.(x, y),
    cancelHover: () => scene.cancelHover?.(),
    pick: (x: number, y: number): PickResult => scene.pick(x, y),
    worldToScreen: (p: Vec3) => scene.worldToScreen(p),
    onRenderedFrame: scene.onRenderedFrame,
    camera: scene.camera,
    setNpcSpeed: (mult: 1 | 1.5 | 2) => scene.setNpcSpeed(mult),
    resize: (w: number, h: number) => scene.resize(w, h),
    dispose() {
      if (disposed) return;
      disposed = true;
      ready = false;
      trees?.dispose();
      petals?.dispose();
      trees = undefined;
      petals = undefined;
      post?.dispose();
      post = null;
      stabilizer.clear();
      materials.dispose();
      scene.dispose();
    },
  };
}
