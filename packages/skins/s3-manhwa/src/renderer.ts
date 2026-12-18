/**
 * Рендер скина S3 «Манхва cel-shade + вебтун» поверх `@luprodo/scene3d`:
 * - 3-ступенчатый cel-шейдинг с цветными лиловыми тенями, экранным халфтон-растром и контровым светом (`toon.ts`);
 * - чернильная обводка по глубине и нормалям с толщиной от расстояния (`ink.ts` + `post.ts`);
 * - светлая палитра заката и неба вебтуна (`palette.ts`);
 * - тактические оверлеи `S3_OVERLAY_STYLE` и `highlightOutline: true` (только выделение/наведение).
 */
import type { OverlayState, PickResult } from '@luprodo/game';
import type { Renderer, RendererContext } from '@luprodo/render-core';
import type { GameEvent, GameState, Vec3 } from '@luprodo/rules';
import { createScene3D, type Scene3D, type Scene3DHooks } from '@luprodo/scene3d';
import * as THREE from 'three';
import { HALFTONE, LIGHTS, linear, luminance, SKY } from './palette';
import { installS3Post, type S3Post } from './post';
import { buildS3SceneOptions, resolveS3Settings, type S3Settings } from './settings';
import { createToonPatcher, type ToonPatcher, type ToonUniforms } from './toon';

export interface S3RendererOptions {
  settings?: Partial<S3Settings>;
  followTurns?: boolean;
  autoStart?: boolean;
}

export interface S3Renderer extends Renderer {
  readonly scene3d: Scene3D;
  readonly settings: S3Settings;
  readonly toon: ToonPatcher;
  readonly post: S3Post | null;
}

export interface S3LightingReport {
  sun: boolean;
  hemi: boolean;
  fill: boolean;
  sky: boolean;
  fogDensity: number;
}

/** Перестроить свет, небо и туман scene3d под яркую палитру S3. */
export function retuneS3Lighting(scene: Scene3D, uniforms?: ToonUniforms): S3LightingReport {
  const report: S3LightingReport = { sun: false, hemi: false, fill: false, sky: false, fogDensity: 0 };
  const lightsGroup = scene.root.getObjectByName('lights');
  lightsGroup?.traverse((o) => {
    const dl = o as THREE.DirectionalLight;
    if (dl.isDirectionalLight) {
      if (dl.castShadow) {
        dl.color.set(LIGHTS.sun);
        dl.intensity = LIGHTS.sunIntensity;
        report.sun = true;
      } else {
        dl.color.set(LIGHTS.fill);
        dl.intensity = LIGHTS.fillIntensity;
        report.fill = true;
      }
    }
    const hl = o as THREE.HemisphereLight;
    if (hl.isHemisphereLight) {
      hl.color.set(LIGHTS.hemiSky);
      hl.groundColor.set(LIGHTS.hemiGround);
      hl.intensity = LIGHTS.hemiIntensity;
      report.hemi = true;
    }
  });

  const sky = scene.root.getObjectByName('sky') as THREE.Mesh | undefined;
  const skyMat = sky?.material as THREE.ShaderMaterial | undefined;
  if (skyMat?.uniforms?.top && skyMat.uniforms.mid && skyMat.uniforms.horizon) {
    (skyMat.uniforms.top.value as THREE.Color).set(SKY.top);
    (skyMat.uniforms.mid.value as THREE.Color).set(SKY.mid);
    (skyMat.uniforms.horizon.value as THREE.Color).set(SKY.horizon);
    report.sky = true;
  }

  const threeScene = scene.three.scene;
  if (threeScene.fog instanceof THREE.FogExp2) {
    threeScene.fog.color.set(SKY.fog);
    threeScene.fog.density *= SKY.fogDensityScale;
    report.fogDensity = threeScene.fog.density;
  }
  threeScene.background = new THREE.Color(SKY.fog);

  if (uniforms) {
    const sun = linear(LIGHTS.sun).multiplyScalar(LIGHTS.sunIntensity);
    const hemi = linear(LIGHTS.hemiSky).multiplyScalar(LIGHTS.hemiIntensity);
    uniforms.uS3SunLum.value = luminance(sun.x, sun.y, sun.z);
    uniforms.uS3AmbLum.value = luminance(hemi.x, hemi.y, hemi.z);
  }
  return report;
}

/** Направление на солнце из карты (как в `scene3d/lighting.ts`: высота не ниже 0,42 рад). */
export function sunDirectionOf(sunDir?: Vec3): THREE.Vector3 {
  const s = sunDir ?? { x: -0.5, y: 0.6, z: -0.4 };
  const h = Math.hypot(s.x, s.z) || 1;
  const el = Math.max(Math.atan2(s.y, h), 0.42);
  return new THREE.Vector3((s.x / h) * Math.cos(el), Math.sin(el), (s.z / h) * Math.cos(el)).normalize();
}

export function createS3Renderer(ctx: RendererContext, opts: S3RendererOptions = {}): S3Renderer {
  const settings = resolveS3Settings(ctx.quality, opts.settings);
  const toon = createToonPatcher();
  const sunWorld = sunDirectionOf(ctx.session.map.def.lighting.sunDir);
  const sunView = new THREE.Vector3();
  let post: S3Post | null = null;
  let lastDpr = 0;
  let targetFogDensity = 0;
  let sweepIn = 0;

  const syncPixelRatio = (dpr: number) => {
    if (dpr === lastDpr) return;
    lastDpr = dpr;
    toon.uniforms.uS3Dot.value.x = HALFTONE.cellCss * dpr;
    post?.setPixelRatio(dpr);
  };

  const hooks: Partial<Scene3DHooks> = {
    material: (kind, mat) => {
      toon.hook(kind, mat);
    },
    postprocess: (composer, pctx) => {
      post = installS3Post(composer, pctx, settings);
      lastDpr = 0;
      syncPixelRatio(scene.three.size.pixelRatio);
    },
    frame: (dt, s3d) => {
      const cam = s3d.three.camera;
      sunView.copy(sunWorld).transformDirection(cam.matrixWorldInverse).normalize();
      toon.uniforms.uS3SunView.value.copy(sunView);
      syncPixelRatio(s3d.three.size.pixelRatio);
      // После возврата из орто-тактической камеры `scene3d` восстанавливает базовый туман — держим мягкий S3-туман.
      const fog = s3d.three.scene.fog;
      if (targetFogDensity > 0 && fog instanceof THREE.FogExp2 && fog.density > targetFogDensity) {
        fog.density = targetFogDensity;
      }
      // Материалы мимо фабрики (снаряжение, снаряды, лужи) — догоняем раз в секунду.
      sweepIn -= dt;
      if (sweepIn <= 0) {
        sweepIn = 1;
        toon.sweep(s3d.root);
      }
    },
  };

  const scene = createScene3D(
    ctx,
    buildS3SceneOptions(settings, {
      hooks,
      ...(opts.followTurns !== undefined ? { followTurns: opts.followTurns } : {}),
      ...(opts.autoStart !== undefined ? { autoStart: opts.autoStart } : {}),
    }),
  );

  return {
    get scene3d() {
      return scene;
    },
    settings,
    toon,
    get post() {
      return post;
    },

    async init() {
      await scene.init();
      if (!scene.presentApi) return; // освобождён во время загрузки (F9)
      const report = retuneS3Lighting(scene, toon.uniforms);
      targetFogDensity = report.fogDensity;
      toon.sweep(scene.root);
      syncPixelRatio(scene.three.size.pixelRatio);
    },
    sync: (state: GameState) => scene.sync(state),
    present: (events: GameEvent[]) => scene.present(events),
    setOverlay: (o: OverlayState) => scene.setOverlay(o),
    pick: (x: number, y: number): PickResult => scene.pick(x, y),
    worldToScreen: (p: Vec3) => scene.worldToScreen(p),
    camera: scene.camera,
    resize: (w: number, h: number) => scene.resize(w, h),
    dispose() {
      post?.dispose();
      post = null;
      scene.dispose();
    },
  };
}
