/**
 * `@luprodo/skin-s3` — скин S3 «Манхва cel-shade + тёмный престижный RPG HUD»:
 * 3-ступенчатый cel-шейдинг с цветными лиловыми тенями, экранным халфтон-растром и контровым светом (`toon.ts`),
 * чернильная обводка по глубине и нормалям с толщиной от расстояния (`ink.ts` + `post.ts`),
 * раскладка UI `bg3` с обсидианово-бронзовой темой BG3 × Diablo (`theme.css`) и оверрайд `DialogueView`
 * с тёмными позолоченными иллюстрированными сюжетными панелями.
 */
import type { SkinModule } from '@luprodo/render-core';
import type { UiOverrides } from '@luprodo/ui';
import { createS3Renderer } from './renderer';
import { WebtoonDialogueView } from './WebtoonDialogueView';

export { DEFAULT_INK, InkEffect, type InkOptions, inkWidthAt } from './ink';
export {
  HALFTONE,
  INK,
  KIND_LOOK,
  type KindLook,
  kindLook,
  LIGHTS,
  linear,
  luminance,
  RAMP,
  RIM,
  SKY,
  saturationOf,
  TONES,
  toneAt,
} from './palette';
export { installS3Post, type S3Post } from './post';
export {
  createS3Renderer,
  retuneS3Lighting,
  type S3LightingReport,
  type S3Renderer,
  type S3RendererOptions,
  sunDirectionOf,
} from './renderer';
export { buildS3SceneOptions, resolveS3Settings, S3_OVERLAY_STYLE, type S3Settings } from './settings';
export { createToonPatcher, createToonUniforms, patchToonShader, type ToonPatcher, type ToonUniforms } from './toon';
export { WebtoonDialogueBody, WebtoonDialogueView } from './WebtoonDialogueView';
export {
  type Bilingual,
  buildWebtoonStoryboard,
  collectDialogueLines,
  type DialogueLineEntry,
  formatCheckLabel,
  formatOptionText,
  PANEL_ART_KEYS,
  type PanelArtKey,
  pickLang,
  resolvePanelUrl,
  type WebtoonBubble,
  type WebtoonPanel,
  type WebtoonStoryboard,
} from './webtoonDialogue';

export const s3Skin: SkinModule<UiOverrides> = {
  id: 's3-manhwa',
  title: 'ui.hub.skin.s3-manhwa.title',
  theme: {
    cssUrl: new URL('./theme.css', import.meta.url).href,
    layout: 'bg3',
    fonts: ['Cormorant Garamond', 'Forum', 'Golos Text'],
    portraitStyle: 'manhwa',
  },
  ui: {
    DialogueView: WebtoonDialogueView,
  },
  createRenderer: (ctx) => createS3Renderer(ctx),
};

export const skin = s3Skin;
export default s3Skin;
