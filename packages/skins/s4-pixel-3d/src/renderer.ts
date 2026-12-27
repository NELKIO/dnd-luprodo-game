/**
 * Рендер скина S4 «Пиксель-арт 3D» поверх `@luprodo/scene3d`:
 * низкое внутреннее разрешение (`internalHeight` 450/360) с целочисленным nearest-neighbor апскейлом (`pixelated`),
 * без MSAA (`multisampling: 0`), свободная камера с переменным углом обзора, 4-ступенчатый тун-свет, стабильные PCF-тени, 1px-обводка по глубине и нормалям
 * (t3ssel8r, плавные пороги), сдержанный блум на факелах и 32-цветная палитра пресета с Байером 4×4.
 *
 * Анти-фликер (`settings.antiFlicker`, см. `stabilize.ts`): после `init` скрываем субпиксельный декор и собираем
 * мерцающие огни; в хуке `frame` (после анимации сцены, до рендера) возвращаем огням стабильную яркость и доснапливаем
 * орто-камеру к фактической сетке пикселей кадра.
 */
import type { OverlayState, PickResult } from '@luprodo/game';
import type { Renderer, RendererContext } from '@luprodo/render-core';
import type { GameEvent, GameState, Vec3 } from '@luprodo/rules';
import { type CharacterAppearance3D, createScene3D, type Scene3D, type Scene3DHooks } from '@luprodo/scene3d';
import * as THREE from 'three';
import { createS4MaterialHook, retuneS4Lighting } from './materials';
import type { S4PresetId } from './palette';
import { installS4Post, type S4Post } from './post';
import { buildSakuraTrees, createSakuraPetals, isOutdoorMap } from './sakuraDecor';
import { buildScene3DOptions, resolveS4Settings, S4_PRESETS, type S4Settings } from './settings';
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
  appearances?: Record<string, CharacterAppearance3D>;
  settings?: Partial<S4Settings>;
  followTurns?: boolean;
  autoStart?: boolean;
}

export interface S4Renderer extends Renderer {
  readonly scene3d: Scene3D;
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
  const settings = resolveS4Settings(ctx.quality, { ...opts.settings, preset });
  const materials = createS4MaterialHook(settings.toonSteps, settings.preset);
  let trees: ReturnType<typeof buildSakuraTrees> | undefined;
  let petals: ReturnType<typeof createSakuraPetals> | undefined;
  let ready = false;
  const stabilizer = createLightStabilizer();
  const anti = settings.antiFlicker;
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
      if (anti.stableLights) stabilizer.apply();
      const height = renderHeightOf(s.three.size);
      if (anti.renderGridSnap) snapOrthoCameraToRenderGrid(s.three.camera, height);
      if (petals?.mesh.visible) petals.update(dt, height);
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

  function applyAtmosphere() {
    // The Spire stage grades its own sky and existing three lights. Even a forced
    // spring preset must not replace that rig, scatter petals or grow trees.
    if (spire) return;
    retuneS4Lighting(scene, settings.preset);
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
    get preset() {
      return settings.preset;
    },
    setPreset(next) {
      if (next === settings.preset) return;
      const resolved = resolveS4Settings(ctx.quality, { ...opts.settings, preset: next });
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
