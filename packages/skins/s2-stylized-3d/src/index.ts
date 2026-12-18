/**
 * `@luprodo/skin-s2` — скин S2 «Стилизованное 3D» (обычный вариант): общая сцена `@luprodo/scene3d` в режиме PBR
 * с цельной художественной подачей — палитра из 24 цветов, тёплые факелы против холодного неба, мягкие PCSS-тени,
 * SSAO, низкий туман у земли, блум на огне, LUT-грейд «тяжёлых сумерек», лучи с пылью, искры, листья.
 * UI — раскладка `bg3` с темой скина (`theme.css`).
 */
import type { SkinModule } from '@luprodo/render-core';
import type { UiOverrides } from '@luprodo/ui';
import { createS2Renderer } from './renderer';

export { createS2Atmosphere, planShafts, retuneLighting } from './atmosphere';
export { HeightFogEffect, type HeightFogOptions, heightFogFactor } from './fogEffect';
export { buildLutData, type GradeParams, gradeColor, NEUTRAL_GRADE, S2_GRADE, sCurve } from './grade';
export { createMaterialPatcher, PAL_SIZE, pcssShadowChunk, pcssUniform } from './materials';
export {
  KIND_GRADE,
  paletteOklab,
  pullTowardPalette,
  S2_LIGHTS,
  S2_PALETTE,
  S2_PALETTE_NAMES,
} from './palette';
export { createLut, installPost, type S2Post } from './post';
export { createS2Renderer, S2_OVERLAY_STYLE, type S2Renderer, type S2RendererOptions } from './renderer';
export { resolveSettings, type S2Settings, type SoftShadowMode, scene3dOptions } from './settings';

export const s2Skin: SkinModule<UiOverrides> = {
  id: 's2-stylized-3d',
  title: 'ui.hub.skin.s2-stylized-3d.title',
  theme: {
    cssUrl: new URL('./theme.css', import.meta.url).href,
    layout: 'bg3',
    fonts: ['Cormorant Garamond', 'Golos Text'],
  },
  createRenderer: (ctx) => createS2Renderer(ctx),
};

export default s2Skin;
