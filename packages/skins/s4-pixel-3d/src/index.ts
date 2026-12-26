/**
 * `@luprodo/skin-s4` — скин S4 «Пиксель-арт 3D» (HD-2D / сакура и лунные сумерки):
 * внутреннее разрешение `internalHeight` 450/360 с целочисленным nearest-neighbor апскейлом, без MSAA,
 * орто-изометрия `isoFixed` со снапом к сетке пикселей и поворотом 90°, анти-фликер обводка и стабильные огни,
 * 32-цветные палитры со спокойным Байером 4×4, и читаемый тёмно-сланцевый RPG UI поверх `bg3`.
 */
import type { SkinModule } from '@luprodo/render-core';
import type { UiOverrides } from '@luprodo/ui';
import { createS4Renderer } from './renderer';

export { createS4MaterialHook, retuneS4Lighting, type S4MaterialPatcher } from './materials';
export {
  BAYER_4X4,
  createPixelToonRamp,
  ditherQuantizePixel,
  hexToRgb,
  nearestPaletteColor,
  type PaletteMatch,
  packPaletteUniform,
  type RgbTuple,
  redmeanDistanceSq,
  S4_LIGHTS,
  S4_LIGHTS_SAKURA,
  S4_OUTLINE_COLOR,
  S4_OUTLINE_COLOR_SAKURA,
  S4_PALETTE,
  S4_PALETTE_SAKURA,
  S4_PALETTE_SIZE,
  S4_PALETTE_TWILIGHT,
  type S4PresetId,
} from './palette';
export { DEFAULT_PALETTE_DITHER, PALETTE_DITHER_FRAG, PaletteDitherEffect } from './paletteDitherEffect';
export {
  DEFAULT_PIXEL_OUTLINE,
  OUTLINE_SOFT_BAND,
  PIXEL_OUTLINE_FRAG,
  PixelOutlineEffect,
  S4_SANITIZE_COLOR_GLSL,
} from './pixelOutlineEffect';
export { installS4Post, type S4Post, SANITIZE_HDR_FRAG, SanitizeHdrEffect } from './post';
export { createS4Renderer, S4_SHADOW_MAP_TYPE, type S4Renderer, type S4RendererOptions } from './renderer';
export { buildSakuraTrees, createSakuraPetals, isOutdoorMap } from './sakuraDecor';
export {
  buildScene3DOptions,
  createS4CameraRigs,
  resolveS4Settings,
  S4_HIDDEN_DECOR,
  S4_OVERLAY_STYLE,
  S4_OVERLAY_STYLE_SAKURA,
  S4_PRESETS,
  type S4AntiFlickerSettings,
  type S4BloomSettings,
  type S4OutlineSettings,
  type S4PaletteDitherSettings,
  type S4Settings,
} from './settings';
export {
  createLightStabilizer,
  hideMicroDecor,
  renderHeightOf,
  S4_CANDLE_GLOW_INTENSITY,
  S4_TORCH_BASE_INTENSITY,
  S4_TORCH_MEAN_FACTOR,
  type S4LightStabilizer,
  snapOrthoCameraToRenderGrid,
  stableLightIntensity,
} from './stabilize';

export const s4Skin: SkinModule<UiOverrides> = {
  id: 's4-pixel-3d',
  title: 'ui.hub.skin.s4-pixel-3d.title',
  theme: {
    cssUrl: new URL('./theme.css', import.meta.url).href,
    layout: 'bg3',
    fonts: ['Cormorant Garamond', 'Forum', 'Golos Text'],
    portraitStyle: 'manhwa',
    dialogueMode: 'illustrated',
  },
  createRenderer: (ctx) => createS4Renderer(ctx),
};

export const skin = s4Skin;
export default s4Skin;
