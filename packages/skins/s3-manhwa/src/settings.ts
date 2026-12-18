/**
 * Настройки и опции `scene3d` для S3 «Манхва cel-shade + вебтун»:
 * - `materialMode: 'toon'`;
 * - `highlightOutline: true` — только тактическая подсветка выделения и наведения (чернильная обводка стиля идёт
 *   отдельным проходом `InkEffect` в `post.ts`);
 * - оверлеи `manhwa` с растровым халфтон-узором AoE для графичной тактической читаемости.
 */
import { mergeOverlayStyle, OVERLAY_STYLES, type OverlayStyle } from '@luprodo/render-core';
import type { Scene3DOptions } from '@luprodo/scene3d';
import { DEFAULT_INK, type InkOptions } from './ink';
import { INK } from './palette';

export interface S3Settings {
  decorDensity: number;
  shadows: boolean;
  multisampling: number;
  ink: InkOptions;
  vignette: { offset: number; darkness: number };
}

/**
 * Стиль тактических оверлеев S3: чёткий контур тушью, без размытого свечения, растровый халфтон на шаблонах AoE,
 * бирюзово-пурпурный контраст пути и колец.
 */
export const S3_OVERLAY_STYLE: OverlayStyle = mergeOverlayStyle(OVERLAY_STYLES.manhwa, {
  aoe: {
    fill: '#ff6b35',
    fillOpacity: 0.3,
    edge: INK.line,
    pattern: { kind: 'halftone', scale: 0.35, angle: 45 },
  },
  highlight: { mode: 'both', width: 0.06 },
});

export function resolveS3Settings(quality: 'high' | 'low', patch?: Partial<S3Settings>): S3Settings {
  const high = quality === 'high';
  const base: S3Settings = {
    decorDensity: high ? 1 : 0.65,
    shadows: true,
    multisampling: high ? 2 : 0,
    ink: { ...DEFAULT_INK },
    vignette: { offset: 0.42, darkness: 0.16 },
  };
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    ink: { ...base.ink, ...(patch.ink ?? {}) },
    vignette: { ...base.vignette, ...(patch.vignette ?? {}) },
  };
}

export function buildS3SceneOptions(
  settings: S3Settings,
  extras: Partial<Pick<Scene3DOptions, 'hooks' | 'followTurns' | 'autoStart'>> = {},
): Scene3DOptions {
  return {
    materialMode: 'toon',
    // Только выделение/наведение; чернильная обводка контуров сцены — проход InkEffect в hooks.postprocess.
    highlightOutline: true,
    decorDensity: settings.decorDensity,
    overlayStyle: S3_OVERLAY_STYLE,
    postprocess: true,
    shadows: settings.shadows,
    multisampling: settings.multisampling,
    ...extras,
  };
}
