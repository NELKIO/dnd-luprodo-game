/** S4 live styles share the scene, camera, passes, animation and input subscriptions. */
import type { OverlayState, PickResult } from '@luprodo/game';
import type { Renderer, RendererContext } from '@luprodo/render-core';
import type { GameEvent, GameState, Vec3 } from '@luprodo/rules';
import { type CharacterAppearance3D, createScene3D, type Scene3D, type Scene3DHooks } from '@luprodo/scene3d';
import * as THREE from 'three';
import { createS4MaterialHook, retuneS4Lighting } from './materials';
import type { S4PresetId } from './palette';
import { installS4Post, type S4Post } from './post';
import { buildSakuraTrees, createSakuraPetals, isOutdoorMap } from './sakuraDecor';
import { buildScene3DOptions, resolveS4Settings, S4_PRESETS, type S4Settings, type VisualStyleId } from './settings';
import {
  createLightStabilizer,
  hideMicroDecor,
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
  appearances?: Record<string, CharacterAppearance3D>;
  settings?: Partial<S4Settings>;
  followTurns?: boolean;
  autoStart?: boolean;
}

export interface S4Renderer extends Renderer {
  readonly scene3d: Scene3D;
  readonly visualStyle: VisualStyleId;
  setVisualStyle(style: VisualStyleId): void;
  readonly preset: S4PresetId;
  setPreset(preset: S4PresetId): void;
  setNpcSpeed(mult: 1 | 1.5 | 2): void;
  readonly settings: S4Settings;
  readonly post: S4Post | null;
  readonly lights: S4LightStabilizer;
}

function preferredStyle(): VisualStyleId {
  const valid = (value: string | null) =>
    value === 'classic' || value === 'astral' || value === 'ink' || value === 'monolith' || value === 'hd2d'
      ? value
      : undefined;
  const preview = valid(new URLSearchParams(globalThis.location?.search).get('style'));
  if (preview) return preview;
  try {
    return valid(globalThis.localStorage?.getItem('luprodo.visualStyle.v1')) ?? 'astral';
  } catch {
    return 'astral';
  }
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
  const visualStyle = opts.visualStyle ?? opts.settings?.visualStyle ?? preferredStyle();
  const settings = resolveS4Settings(ctx.quality, { ...opts.settings, preset, visualStyle });
  const materials = createS4MaterialHook(settings.toonSteps, settings.preset, visualStyle);
  let trees: ReturnType<typeof buildSakuraTrees> | undefined;
  let petals: ReturnType<typeof createSakuraPetals> | undefined;
  let ready = false;
  const stabilizer = createLightStabilizer();
  let disposed = false;
  let post: S4Post | null = null;

  const hooks: Partial<Scene3DHooks> = {
    material: materials.hook,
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
      if (petals?.mesh.visible) petals.update(dt, renderHeightOf(s.three.size));
    },
  };

  const options = buildScene3DOptions(settings, {
    hooks,
    ...(opts.followTurns !== undefined ? { followTurns: opts.followTurns } : {}),
    ...(opts.autoStart !== undefined ? { autoStart: opts.autoStart } : {}),
  });
  // Ground scatter assumes a continuous courtyard; otherwise tufts hang in the rifts.
  if (spire || overVoid) options.decorDensity = 0;
  if (opts.appearances) options.appearances = opts.appearances;
  const scene = createScene3D(ctx, options);
  // The actual WebGL backend is known only after creating the drawing context.
  // Resolve before init builds materials and passes, and retain the budget on live switches.
  if (scene.quality === 'low') {
    if (settings.quality !== 'low') {
      Object.assign(settings, resolveS4Settings('low', { ...opts.settings, preset, visualStyle }));
      if (!spire && !overVoid) options.decorDensity = settings.decorDensity;
      scene.setRenderProfile(settings);
    }
    settings.shadows = scene.three.renderer.shadowMap.enabled;
  }

  function applyAtmosphere() {
    // The Spire stage grades its own sky and existing three lights. Even a forced
    // spring preset must not replace that rig, scatter petals or grow trees.
    if (spire) return;
    retuneS4Lighting(scene, settings.preset, settings.visualStyle);
    const spring = settings.preset === 'sakura';
    const outdoor = isOutdoorMap(mapDef) && !overVoid;
    // The trade road has its own groves. The courtyard layout would put a
    // decorative tree through the western approach and two under the ridges.
    const showSakura =
      spring && outdoor && ctx.session.map.def.id !== 'provincialRoad' && ctx.session.map.def.id !== 'caravanAmbush';
    if (showSakura && !trees) {
      const size = ctx.session.map.def.size;
      trees = buildSakuraTrees(size, materials.toonRamp);
      petals = createSakuraPetals(size);
      scene.root.add(trees, petals.mesh);
      scene.refreshOccluders?.();
    }
    if (trees) trees.visible = showSakura;
    if (petals) petals.mesh.visible = showSakura;
  }

  // Стабильные тени без «ползущей» лесенки (задаём до `init` и компиляции материалов).
  scene.three.renderer.shadowMap.type = S4_SHADOW_MAP_TYPE;

  return {
    get scene3d() {
      return scene;
    },
    settings,
    get visualStyle() {
      return settings.visualStyle;
    },
    setVisualStyle(next) {
      if (disposed || next === settings.visualStyle) return;
      const resolved = resolveS4Settings(settings.quality, {
        ...opts.settings,
        preset: settings.preset,
        visualStyle: next,
        shadows: settings.shadows,
      });
      Object.assign(settings, resolved);
      scene.setRenderProfile(settings);
      materials.setVisualStyle(next, settings.toonSteps);
      trees?.traverse((node) => {
        if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshToonMaterial)
          node.material.gradientMap = materials.toonRamp;
      });
      post?.applyPreset(settings);
      if (ready) applyAtmosphere();
    },
    get preset() {
      return settings.preset;
    },
    setPreset(next) {
      if (disposed || next === settings.preset) return;
      const resolved = resolveS4Settings(settings.quality, {
        ...opts.settings,
        preset: next,
        visualStyle: settings.visualStyle,
      });
      settings.preset = next;
      settings.outline = resolved.outline;
      settings.paletteDither = resolved.paletteDither;
      settings.bloom = resolved.bloom;
      materials.setPreset(next);
      // До init стиль прочитает сама сцена; после — меняем уже созданный слой без пересборки.
      options.overlayStyle = S4_PRESETS[next].overlay;
      scene.overlay?.setStyle(options.overlayStyle);
      post?.applyPreset(settings);
      if (ready) applyAtmosphere();
    },
    get post() {
      return post;
    },
    lights: stabilizer,

    async init() {
      await scene.init();
      if (!scene.presentApi) return; // освобождён посреди загрузки (F9)
      ready = true;
      applyAtmosphere();
      const anti = settings.antiFlicker;
      hideMicroDecor(scene.root, anti.hiddenDecor);
      if (anti.stableLights) {
        stabilizer.collect(scene.root);
        stabilizer.apply();
      }
    },
    sync: (state: GameState) => scene.sync(state),
    stagesMovement: scene.stagesMovement,
    present: (events: GameEvent[]) => scene.present(events),
    setOverlay: (o: OverlayState) => scene.setOverlay(o),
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
