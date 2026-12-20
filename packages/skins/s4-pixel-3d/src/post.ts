/**
 * Постобработка S4 через `hooks.postprocess` scene3d:
 *
 * 1. `[0]` `RenderPass` (scene3d, низкое внутреннее разрешение 450p/360p, MSAA 0)
 * 2. `[1]` `EffectPass(PixelOutlineEffect, BloomEffect?)` — линейный HDR с буфером глубины:
 *    пиксельно-точная 1px-обводка по глубине и нормалям (плавные пороги без мигания) и сдержанный блум: высокий
 *    порог (`threshold` ≈ 1,2) и низкая сила (≈ 0,28) — светятся только факелы и заклинания, пол не «заливается».
 * 3. `[2]` штатный `EffectPass` scene3d (контуры тактической подсветки без размытия, лёгкая виньетка, NEUTRAL тонмаппинг).
 * 4. `[3]` `EffectPass(PaletteDitherEffect)` — дисплейный sRGB: 32-цветная палитра со спокойным Байером 4×4.
 */
import type { PostprocessContext } from '@luprodo/scene3d';
import { BloomEffect, type Effect, type EffectComposer, EffectPass, ToneMappingMode } from 'postprocessing';
import { PaletteDitherEffect } from './paletteDitherEffect';
import { PixelOutlineEffect } from './pixelOutlineEffect';
import { S4_PRESETS, type S4Settings } from './settings';

import { TeamInk, type TeamSource } from './teamInk';

export interface S4Post {
  teamInk: TeamInk | null;
  outline: PixelOutlineEffect | null;
  bloom: BloomEffect | null;
  paletteDither: PaletteDitherEffect | null;
  hdrPass: EffectPass | null;
  ditherPass: EffectPass | null;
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

  // ─── HDR-проход до тонмаппинга (индекс 1): 1px-обводка + опциональный блум ──
  const hdrEffects: Effect[] = [];
  let outline: PixelOutlineEffect | null = null;
  let bloom: BloomEffect | null = null;
  if (settings.outline.enabled) {
    outline = new PixelOutlineEffect(camera, settings.outline);
    hdrEffects.push(outline);
  }
  if (settings.bloom.enabled) {
    bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: settings.bloom.threshold,
      // Узкое сглаживание порога: свечение не «дышит» на краю порога вместе с мелкими колебаниями яркости.
      luminanceSmoothing: 0.08,
      intensity: settings.bloom.intensity,
      radius: settings.bloom.radius,
      levels: 3,
    });
    hdrEffects.push(bloom);
  }
  let hdrPass: EffectPass | null = null;
  if (hdrEffects.length > 0) {
    hdrPass = new EffectPass(camera, ...hdrEffects);
    composer.addPass(hdrPass, 1);
  }

  // ─── LDR sRGB-проход после тонмаппинга: 32-цветная палитра + Байер 4×4 ─────
  let paletteDither: PaletteDitherEffect | null = null;
  let ditherPass: EffectPass | null = null;
  const teamInk = source ? new TeamInk(camera, source) : null;
  if (settings.paletteDither.enabled) paletteDither = new PaletteDitherEffect(settings.paletteDither);
  if (paletteDither || teamInk) {
    ditherPass = new EffectPass(camera, ...(paletteDither ? [paletteDither] : []), ...(teamInk ? [teamInk] : []));
    composer.addPass(ditherPass);
  }

  function applyPreset(next: S4Settings) {
    const style = S4_PRESETS[next.preset];
    ctx.vignette.darkness = style.vignette;
    outline?.setOutlineColor(next.outline.color);
    paletteDither?.setPalette(style.palette, style.tiltColor, next.paletteDither.tiltShade);
    paletteDither?.setStrength(next.paletteDither.strength);
    paletteDither?.setDitherSpread(next.paletteDither.ditherSpread);
    if (bloom) {
      bloom.luminanceMaterial.threshold = next.bloom.threshold;
      bloom.intensity = next.bloom.intensity;
      bloom.mipmapBlurPass.radius = next.bloom.radius;
    }
  }
  applyPreset(settings);

  return {
    applyPreset,
    teamInk,
    outline,
    bloom,
    paletteDither,
    hdrPass,
    ditherPass,
    dispose() {
      // Сами проходы и эффекты освобождает `composer.dispose()` в `scene3d.dispose()`.
      outline = null;
      bloom = null;
      paletteDither = null;
      hdrPass = null;
      ditherPass = null;
    },
  };
}
