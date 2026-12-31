/**
 * Постобработка S4 через `hooks.postprocess` scene3d:
 *
 * 1. `[0]` `RenderPass` (scene3d, низкое внутреннее разрешение 450p/360p, MSAA 0)
 * 2. `[1]` `EffectPass(SanitizeHdrEffect)` — отдельный лёгкий HDR-санитайзер ДО BloomEffect/PixelOutlineEffect:
 *    в `pmndrs/postprocessing` `BloomEffect.update()` читает сырой `inputBuffer` ДО запуска соседних эффектов того же
 *    `EffectPass`, поэтому санитайзер обязан идти отдельным проходом раньше — ни один NaN/Inf не доходит до
 *    `MipmapBlurPass`.
 * 3. `[2]` `EffectPass(PixelOutlineEffect, BloomEffect?)` — линейный HDR с буфером глубины:
 *    пиксельно-точная 1px-обводка по глубине и нормалям (плавные пороги без мигания) и сдержанный блум: высокий
 *    порог (`threshold` ≈ 1,2) и низкая сила (≈ 0,28) — светятся только факелы и заклинания, пол не «заливается».
 * 4. `[3]` штатный `EffectPass` scene3d (контуры тактической подсветки без размытия, лёгкая виньетка, NEUTRAL тонмаппинг).
 * 5. `[4]` `EffectPass(PaletteDitherEffect)` — дисплейный sRGB: 32-цветная палитра со спокойным Байером 4×4.
 */
import type { PostprocessContext } from '@luprodo/scene3d';
import { BlendFunction, BloomEffect, Effect, type EffectComposer, EffectPass, ToneMappingMode } from 'postprocessing';
import { ContactEffect, MacroEffect } from './optics';
import { PaletteDitherEffect } from './paletteDitherEffect';
import { PixelOutlineEffect, S4_SANITIZE_COLOR_GLSL } from './pixelOutlineEffect';
import { S4_PRESETS, type S4Settings } from './settings';

import { TeamInk, type TeamSource } from './teamInk';

/** GLSL фрагмент HDR-санитайзера перед BloomEffect (экспортируется для юнит-тестов). */
export const SANITIZE_HDR_FRAG = /* glsl */ `
${S4_SANITIZE_COLOR_GLSL}

void mainImage( const in vec4 inputColor, const in vec2 uv, out vec4 outputColor ) {
  vec3 safeRgb = s4SanitizeColor( inputColor.rgb );
  float safeA = ( inputColor.a >= 0.0 && inputColor.a <= 1.0 ) ? inputColor.a : 1.0;
  outputColor = vec4( safeRgb, safeA );
}
`;

export class SanitizeHdrEffect extends Effect {
  constructor() {
    super('S4SanitizeHdrEffect', SANITIZE_HDR_FRAG, {
      blendFunction: BlendFunction.SRC,
    });
  }
}

export interface S4Post {
  contact: ContactEffect | null;
  macro: MacroEffect | null;
  teamInk: TeamInk | null;
  sanitize: SanitizeHdrEffect | null;
  sanitizePass: EffectPass | null;
  outline: PixelOutlineEffect | null;
  bloom: BloomEffect | null;
  paletteDither: PaletteDitherEffect | null;
  hdrPass: EffectPass | null;
  ditherPass: EffectPass | null;
  applyMood(settings: S4Settings): void;
  applyPreset(settings: S4Settings): void;
  dispose(): void;
}

export function installS4Post(
  composer: EffectComposer,
  ctx: PostprocessContext,
  settings: S4Settings,
  source?: TeamSource,
): S4Post {
  const camera = ctx.camera;

  // Нейтральный тонмаппинг сохраняет сочность ретро-палитры и тактических маркеров.
  ctx.toneMapping.mode = ToneMappingMode.NEUTRAL;
  ctx.vignette.offset = 0.34;

  // Отключаем размытие тактических контуров подсветки/наведения — чтобы они тоже были пиксельно-чёткими.
  if (ctx.highlightOutline) {
    ctx.highlightOutline.blurPass.enabled = false;
    ctx.highlightOutline.edgeStrength = 3;
    ctx.highlightOutline.multisampling = 0;
  }
  if (ctx.highlightHover) {
    ctx.highlightHover.blurPass.enabled = false;
    ctx.highlightHover.edgeStrength = 3.8;
    ctx.highlightHover.multisampling = 0;
  }

  // ─── HDR-санитайзер (индекс 1): вычищает NaN/Inf/отрицательные значения ДО BloomEffect.update() ──
  let sanitize: SanitizeHdrEffect | null = new SanitizeHdrEffect();
  const contact = settings.quality === 'high' ? new ContactEffect(camera) : null;
  let sanitizePass: EffectPass | null = new EffectPass(camera, ...(contact ? [contact] : []), sanitize);
  composer.addPass(sanitizePass, 1);

  // ─── HDR-проход до тонмаппинга (индекс 2): 1px-обводка + опциональный блум ──
  const macro = settings.quality === 'high' ? new MacroEffect() : null;
  let outline: PixelOutlineEffect | null = new PixelOutlineEffect(camera, settings.outline);
  const hdrEffects: Effect[] = macro ? [macro, outline] : [outline];
  let bloom: BloomEffect | null = null;
  if (settings.bloom.enabled) {
    bloom = new BloomEffect({
      mipmapBlur: true,
      resolutionScale: 0.5,
      luminanceThreshold: settings.bloom.threshold,
      // Узкое сглаживание порога: свечение не «дышит» на краю порога вместе с мелкими колебаниями яркости.
      luminanceSmoothing: 0.08,
      intensity: settings.bloom.intensity,
      radius: settings.bloom.radius,
      levels: 3,
    });
    // BloomEffect.resolutionScale alone only sizes the non-mipmap target.
    bloom.luminancePass.resolution.scale = 0.5;
    hdrEffects.push(bloom);
  }
  let hdrPass: EffectPass | null = null;
  if (hdrEffects.length > 0) {
    hdrPass = new EffectPass(camera, ...hdrEffects);
    composer.addPass(hdrPass, 2);
  }

  // ─── LDR sRGB-проход после тонмаппинга: 32-цветная палитра + Байер 4×4 ─────
  let paletteDither: PaletteDitherEffect | null = null;
  let ditherPass: EffectPass | null = null;
  const teamInk = source ? new TeamInk(camera, source) : null;
  if (teamInk) teamInk.enabled = settings.visualStyle === 'classic';
  // Retain the pass across switches, but allocate its mask only in classic.
  paletteDither = new PaletteDitherEffect(settings.paletteDither);
  if (paletteDither || teamInk) {
    ditherPass = new EffectPass(camera, ...(paletteDither ? [paletteDither] : []), ...(teamInk ? [teamInk] : []));
    composer.addPass(ditherPass);
  }

  function applyMood(next: S4Settings) {
    const style = S4_PRESETS[next.preset];
    const look = next.visualStyle;
    const { day, vignette } = next.profile;
    ctx.toneMapping.mode = {
      realism: day ? ToneMappingMode.NEUTRAL : ToneMappingMode.ACES_FILMIC,
      diorama: ToneMappingMode.AGX,
      classic: ToneMappingMode.NEUTRAL,
    }[look];
    ctx.vignette.darkness = {
      realism: vignette,
      diorama: 0.18 + vignette * 0.38,
      classic: style.vignette,
    }[look];
    contact?.select(look, next.profile);
    if (bloom) {
      bloom.luminanceMaterial.threshold = next.bloom.threshold;
      bloom.intensity = next.bloom.intensity;
      bloom.mipmapBlurPass.radius = next.bloom.radius;
    }
  }

  function applyPreset(next: S4Settings) {
    applyMood(next);
    const look = next.visualStyle;
    const style = S4_PRESETS[next.preset];
    // DST excludes an effect from the generated shader entirely (rather than
    // keeping its convolution, uniforms and dynamic branch in every fragment).
    if (macro) {
      macro.active.value = Number(look === 'diorama');
      macro.blendMode.blendFunction = macro.active.value ? BlendFunction.SRC : BlendFunction.DST;
    }
    if (outline) outline.blendMode.blendFunction = next.outline.enabled ? BlendFunction.SRC : BlendFunction.DST;
    if (hdrPass) hdrPass.enabled = !!bloom || next.outline.enabled || !!macro?.active.value;
    if (teamInk) teamInk.enabled = look === 'classic';
    if (ditherPass) {
      const displayPass = next.paletteDither.enabled || !!teamInk?.enabled;
      ditherPass.enabled = ditherPass.renderToScreen = displayPass;
      if (ctx.effectPass) ctx.effectPass.renderToScreen = !displayPass;
    }
    if (outline) {
      const o = next.outline;
      Object.assign(outline.options, o);
      outline.setOutlineColor(o.color);
      outline.uniforms
        .get('uOutlineParams')
        ?.value.set(o.depthThreshold, o.normalThreshold, o.silhouetteStrength, o.creaseStrength);
      outline.uniforms.get('uOutlineStyle')?.value.set(o.highlightStrength, Number(o.enabled), o.normalWeight);
    }
    if (paletteDither) {
      Object.assign(paletteDither.options, next.paletteDither);
      paletteDither.uniforms.get('uDitherParams')?.value.setW(Number(next.paletteDither.enabled));
    }
    paletteDither?.setPalette(style.palette, style.tiltColor, next.paletteDither.tiltShade);
    paletteDither?.setStrength(next.paletteDither.strength);
    paletteDither?.setDitherSpread(next.paletteDither.ditherSpread);
  }
  applyPreset(settings);

  return {
    applyMood,
    applyPreset,
    contact,
    macro,
    teamInk,
    sanitize,
    sanitizePass,
    outline,
    bloom,
    paletteDither,
    hdrPass,
    ditherPass,
    dispose() {
      // Сами проходы и эффекты освобождает `composer.dispose()` в `scene3d.dispose()`.
      sanitize = null;
      sanitizePass = null;
      outline = null;
      bloom = null;
      paletteDither = null;
      hdrPass = null;
      ditherPass = null;
    },
  };
}
