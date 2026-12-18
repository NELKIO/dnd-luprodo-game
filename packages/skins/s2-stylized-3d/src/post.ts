/**
 * Постобработка S2 через `hooks.postprocess` scene3d. Стандартная цепочка scene3d:
 * `RenderPass → EffectPass(контур, виньетка, тонмаппинг)`. S2 вставляет до неё (индекс 1, линейный HDR):
 * `DepthNormalPass` (нормали из глубины для SSAO, половинное разрешение) → `EffectPass(SSAO, туман, блум)`,
 * а после неё (дисплейный sRGB) — `EffectPass(LUT-грейд, зерно)`.
 *
 * - SSAO окрашен в холодное индиго палитры (тени «дышат» небом, а не чернеют), слабее в ярких местах.
 * - Блум — по порогу яркости в HDR: светится огонь, искры, магия; камень и оверлеи — нет.
 * - Туман — `HeightFogEffect`, LUT — `buildLutData(S2_GRADE)`.
 */

import type { PostprocessContext } from '@luprodo/scene3d';
import {
  BlendFunction,
  BloomEffect,
  type Effect,
  type EffectComposer,
  EffectPass,
  LookupTexture,
  LUT3DEffect,
  NoiseEffect,
  SSAOEffect,
  ToneMappingMode,
} from 'postprocessing';
import * as THREE from 'three';
import { DepthNormalPass } from './depthNormalPass';
import { HeightFogEffect } from './fogEffect';
import { buildLutData, type GradeParams, S2_GRADE } from './grade';
import { S2_LIGHTS, S2_PALETTE } from './palette';
import type { S2Settings } from './settings';

export interface S2Post {
  ssao: SSAOEffect | null;
  normalPass: DepthNormalPass | null;
  fog: HeightFogEffect | null;
  bloom: BloomEffect | null;
  lut: LUT3DEffect | null;
  grain: NoiseEffect | null;
  scenePass: EffectPass | null;
  gradePass: EffectPass | null;
  /** Пересобрать LUT (отладка, сравнение грейдов). */
  setGrade(p: GradeParams): void;
  dispose(): void;
}

export function createLut(size: number, p: GradeParams): LookupTexture {
  const lut = new LookupTexture(buildLutData(size, p), size);
  // Типы postprocessing не видят полей `Data3DTexture` у `LookupTexture` — тот же объект как текстура three.
  const tex = lut as unknown as THREE.Data3DTexture;
  tex.type = THREE.UnsignedByteType;
  tex.name = 's2.grade';
  tex.needsUpdate = true;
  return lut;
}

/** Линейный цвет из sRGB-hex, умноженный на яркость (цвета тумана — в HDR сцены до тонмаппинга). */
const lin = (hex: string, k = 1) => new THREE.Color(hex).multiplyScalar(k);

export function installPost(
  composer: EffectComposer,
  ctx: PostprocessContext,
  s: S2Settings,
  sunDir: THREE.Vector3,
): S2Post {
  const camera = ctx.camera;
  const out: S2Post = {
    ssao: null,
    normalPass: null,
    fog: null,
    bloom: null,
    lut: null,
    grain: null,
    scenePass: null,
    gradePass: null,
    setGrade(p) {
      if (!out.lut) return;
      const old = out.lut.lut;
      out.lut.lut = createLut(s.lutSize, p);
      old?.dispose();
    },
    dispose() {
      out.lut?.lut?.dispose();
    },
  };

  // Стандартный финальный проход: тонмаппинг AgX, виньетка тяжелее.
  ctx.toneMapping.mode =
    s.toneMapping === 'aces'
      ? ToneMappingMode.ACES_FILMIC
      : s.toneMapping === 'neutral'
        ? ToneMappingMode.NEUTRAL
        : ToneMappingMode.AGX;
  ctx.vignette.offset = 0.3;
  ctx.vignette.darkness = 0.38;

  // ─── Сцена в HDR: SSAO → туман → блум ──────────────────────────────────────
  const effects: Effect[] = [];
  let at = 1;
  if (s.ssao) {
    const normalPass = new DepthNormalPass(camera, { resolutionScale: s.ssaoScale });
    composer.addPass(normalPass, at++);
    out.normalPass = normalPass;
    const ssao = new SSAOEffect(camera, normalPass.texture, {
      blendFunction: BlendFunction.MULTIPLY,
      samples: s.ssaoSamples,
      rings: 5,
      resolutionScale: s.ssaoScale,
      worldDistanceThreshold: 45,
      worldDistanceFalloff: 10,
      worldProximityThreshold: 0.5,
      worldProximityFalloff: 0.35,
      luminanceInfluence: 0.65,
      minRadiusScale: 0.25,
      radius: 0.07,
      intensity: 1.35,
      bias: 0.025,
      fade: 0.02,
      color: new THREE.Color('#232d52'),
    });
    effects.push(ssao);
    out.ssao = ssao;
  }
  if (s.fog) {
    const fog = new HeightFogEffect(camera, {
      density: s.fogDensity,
      falloff: 1.45,
      base: -0.15,
      start: s.fogStart,
      maxOpacity: 0.26,
      maxDistance: 160,
      wisps: 0.65,
      cold: lin(S2_LIGHTS.fog, 0.72),
      warm: lin(S2_PALETTE.skyHorizon, 0.8),
      sunDir,
    });
    effects.push(fog);
    out.fog = fog;
  }
  if (s.bloom) {
    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 1.12,
      luminanceSmoothing: 0.25,
      intensity: 0.65,
      radius: 0.62,
      levels: 7,
    });
    effects.push(bloom);
    out.bloom = bloom;
  }
  if (effects.length) {
    const pass = new EffectPass(camera, ...effects);
    composer.addPass(pass, at++);
    out.scenePass = pass;
  }

  // ─── Грейд в sRGB: LUT → зерно ─────────────────────────────────────────────
  const grade: Effect[] = [];
  if (s.grade) {
    const lut = new LUT3DEffect(createLut(s.lutSize, S2_GRADE), { tetrahedralInterpolation: false });
    grade.push(lut);
    out.lut = lut;
  }
  if (s.grain > 0) {
    const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    grain.blendMode.opacity.value = s.grain;
    grade.push(grain);
    out.grain = grain;
  }
  if (grade.length) {
    const pass = new EffectPass(camera, ...grade);
    pass.dithering = true;
    composer.addPass(pass);
    out.gradePass = pass;
  }
  return out;
}
