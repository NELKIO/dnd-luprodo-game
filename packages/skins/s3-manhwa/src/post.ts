/**
 * Постобработка S3 через `hooks.postprocess` scene3d:
 *
 * 1. `[0]` `RenderPass` (scene3d, HDR с буфером глубины)
 * 2. `[1]` `EffectPass(InkEffect)` — чернильная обводка по глубине и восстановленным нормалям (до тонмаппинга и под
 *    контурами выделения, чтобы тушь не перекрывала тактическую подсветку).
 * 3. `[2]` финальный `EffectPass` scene3d (контуры тактического выделения `highlightOutline` / `highlightHover`,
 *    лёгкая виньетка, нейтральный тонмаппинг для чистых светлых цветов вебтуна).
 */
import type { PostprocessContext } from '@luprodo/scene3d';
import { type EffectComposer, EffectPass, ToneMappingMode } from 'postprocessing';
import { InkEffect } from './ink';
import type { S3Settings } from './settings';

export interface S3Post {
  ink: InkEffect;
  inkPass: EffectPass;
  setPixelRatio(ratio: number): void;
  dispose(): void;
}

export function installS3Post(composer: EffectComposer, ctx: PostprocessContext, settings: S3Settings): S3Post {
  // Нейтральный тонмаппинг сохраняет яркую палитру манхвы без «пыльного» сдвига ярких цветов.
  ctx.toneMapping.mode = ToneMappingMode.NEUTRAL;
  ctx.vignette.offset = settings.vignette.offset;
  ctx.vignette.darkness = settings.vignette.darkness;

  // Контуры подсветки (selection / hover only) — чёткие, контрастные поверх чернильных линий.
  if (ctx.highlightOutline) {
    ctx.highlightOutline.edgeStrength = 2.8;
  }
  if (ctx.highlightHover) {
    ctx.highlightHover.edgeStrength = 3.6;
  }

  const ink = new InkEffect(settings.ink);
  ink.mainCamera = ctx.camera;
  const inkPass = new EffectPass(ctx.camera, ink);
  composer.addPass(inkPass, 1);

  return {
    ink,
    inkPass,
    setPixelRatio(ratio: number) {
      ink.setPixelRatio(ratio);
    },
    dispose() {
      // Сами проходы и эффекты освобождает `composer.dispose()` в `scene3d.dispose()`.
    },
  };
}
