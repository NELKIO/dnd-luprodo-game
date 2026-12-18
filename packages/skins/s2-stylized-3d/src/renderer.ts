/**
 * Рендер S2 «Стилизованное 3D»: `createScene3D({ materialMode: 'pbr', decorDensity: 1 })` и только его опции и
 * хуки — материалы сводятся к палитре и получают PCSS-тени (`hooks.material`), постобработка — SSAO, туман у
 * земли, блум, LUT, зерно (`hooks.postprocess`), атмосфера и свет перестраиваются после `init`, лучи и туман
 * живут в `hooks.frame`. Камеры — стандартные scene3d: орбита как в BG3 (Q/E, средняя кнопка, колесо, наклон от
 * зума) и тактический вид сверху (`O`).
 */
import type { OverlayState, PickResult } from '@luprodo/game';
import { mergeOverlayStyle, OVERLAY_STYLES, type Renderer, type RendererContext } from '@luprodo/render-core';
import type { GameEvent, GameState, Vec3 } from '@luprodo/rules';
import { createScene3D, type Scene3D, type Scene3DHooks } from '@luprodo/scene3d';
import * as THREE from 'three';
import { createS2Atmosphere, type LightingReport, retuneLighting, type S2Atmosphere } from './atmosphere';
import { createMaterialPatcher, pcssUniform } from './materials';
import type { SurfaceKind } from './palette';
import { installPost, type S2Post } from './post';
import { resolveSettings, type S2Settings, scene3dOptions } from './settings';

/**
 * Стиль оверлеев S2: как `stylized`, но насыщеннее и чуть ярче — грейд приглушает цвета сцены, а тактические
 * подсказки должны оставаться самыми чистыми цветами кадра.
 */
export const S2_OVERLAY_STYLE = mergeOverlayStyle(OVERLAY_STYLES.stylized, {
  glow: { strength: 0.6, width: 0.22 },
  path: { reachable: '#6fe6ff', unreachable: '#ff4040', width: 0.13 },
  rings: { move: '#6fe6ff', action: '#ffcf4a' },
  aoe: { fill: '#ff7a2a', edge: '#ffc070', fillOpacity: 0.26 },
});

export interface S2RendererOptions {
  /** Правки настроек (dev-страница, замеры). */
  settings?: Partial<S2Settings>;
  followTurns?: boolean;
  autoStart?: boolean;
}

export interface S2Renderer extends Renderer {
  readonly scene3d: Scene3D;
  readonly settings: S2Settings;
  readonly post: S2Post | null;
  readonly atmosphere: S2Atmosphere | null;
  readonly lighting: LightingReport | null;
}

export function createS2Renderer(ctx: RendererContext, opts: S2RendererOptions = {}): S2Renderer {
  const settings = resolveSettings(ctx.quality, opts.settings);
  const map = ctx.session.map;
  const patcher = createMaterialPatcher({
    pcss: settings.softShadows === 'pcss' ? settings.pcss : null,
    palette: settings.palette,
  });
  let post: S2Post | null = null;
  let atmosphere: S2Atmosphere | null = null;
  let lighting: LightingReport | null = null;
  let sweepIn = 0;
  let time = 0;

  // Направление на солнце — как в scene3d (`sunDirection`: высота не ниже ≈ 24°).
  const s = map.def.lighting.sunDir ?? { x: -0.5, y: 0.6, z: -0.4 };
  const h = Math.hypot(s.x, s.z) || 1;
  const el = Math.max(Math.atan2(s.y, h), 0.42);
  const sunDir = new THREE.Vector3((s.x / h) * Math.cos(el), Math.sin(el), (s.z / h) * Math.cos(el)).normalize();

  const hooks: Partial<Scene3DHooks> = {
    material: (kind, mat) => {
      patcher.hook(kind as SurfaceKind, mat);
    },
    postprocess: (composer, pctx) => {
      post = installPost(composer, pctx, settings, sunDir);
    },
    frame: (dt, scene) => {
      time += dt;
      const isOrtho = !!(scene.three.camera as THREE.OrthographicCamera).isOrthographicCamera;
      // scene3d сбрасывает `fog.density` при первой смене камеры — держим разреженный сумеречный туман S2.
      if (lighting && !isOrtho && scene.three.scene.fog instanceof THREE.FogExp2) {
        if (scene.three.scene.fog.density > lighting.fogDensity) scene.three.scene.fog.density = lighting.fogDensity;
      }
      atmosphere?.update(time, isOrtho);
      // Материалы мимо фабрики (снаряды, снаряжение, лужи) — догоняем раз в секунду.
      sweepIn -= dt;
      if (sweepIn <= 0) {
        sweepIn = 1;
        patcher.sweep(scene.root);
      }
    },
  };

  const scene = createScene3D(ctx, {
    ...scene3dOptions(settings, {
      ...(opts.followTurns !== undefined ? { followTurns: opts.followTurns } : {}),
      ...(opts.autoStart !== undefined ? { autoStart: opts.autoStart } : {}),
    }),
    overlayStyle: S2_OVERLAY_STYLE,
    hooks,
  });
  // Тип теней задаётся до первой компиляции материалов (до `init`).
  const shadowMap = scene.three.renderer.shadowMap;
  shadowMap.type =
    settings.softShadows === 'pcss'
      ? THREE.BasicShadowMap
      : settings.softShadows === 'vsm'
        ? THREE.VSMShadowMap
        : THREE.PCFShadowMap;

  const self: S2Renderer = {
    get scene3d() {
      return scene;
    },
    settings,
    get post() {
      return post;
    },
    get atmosphere() {
      return atmosphere;
    },
    get lighting() {
      return lighting;
    },

    async init() {
      await scene.init();
      if (!scene.presentApi) return; // освобождён во время загрузки
      lighting = retuneLighting(scene, settings);
      // PCSS: ширина кадра и глубина ортокамеры теней солнца → юниформы в UV карты.
      let sun: THREE.DirectionalLight | null = null;
      scene.root.getObjectByName('lights')?.traverse((o) => {
        const dl = o as THREE.DirectionalLight;
        if (dl.isDirectionalLight && dl.castShadow) sun = dl;
      });
      const cam = (sun as THREE.DirectionalLight | null)?.shadow.camera;
      if (cam) {
        patcher.uniforms.uS2Pcss.value.copy(pcssUniform(settings.pcss, cam.right - cam.left, cam.far - cam.near));
      }
      atmosphere = createS2Atmosphere(scene, map, settings, sunDir, ctx.quality);
      patcher.sweep(scene.root);
    },
    sync: (state: GameState) => scene.sync(state),
    present: (events: GameEvent[]) => scene.present(events),
    setOverlay: (o: OverlayState) => scene.setOverlay(o),
    pick: (x: number, y: number): PickResult => scene.pick(x, y),
    worldToScreen: (p: Vec3) => scene.worldToScreen(p),
    camera: scene.camera,
    resize: (w: number, hh: number) => scene.resize(w, hh),
    dispose() {
      atmosphere?.dispose();
      atmosphere = null;
      post?.dispose();
      post = null;
      scene.dispose();
    },
  };
  return self;
}
