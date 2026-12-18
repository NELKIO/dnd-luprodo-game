/**
 * Настройки S2 и их сопоставление с опциями scene3d: качество хаба (`high`/`low`) → набор эффектов и их цена.
 * Чистые функции — проверяются тестами.
 */
import type { Scene3DOptions } from '@luprodo/scene3d';
import type { PcssSettings } from './materials';

export type SoftShadowMode = 'pcss' | 'vsm' | 'pcf';

export interface S2Settings {
  softShadows: SoftShadowMode;
  pcss: PcssSettings;
  /** Размер карты теней солнца (VSM размывает — ему хватает меньшей). */
  shadowMapSize: number;
  ssao: boolean;
  ssaoSamples: number;
  /** Разрешение нормалей и AO относительно кадра. */
  ssaoScale: number;
  fog: boolean;
  fogDensity: number;
  /** Туман начинается за столько метров от камеры. */
  fogStart: number;
  /** Тонмаппинг финального прохода scene3d. */
  toneMapping: 'agx' | 'aces' | 'neutral';
  bloom: boolean;
  grade: boolean;
  lutSize: number;
  /** Непрозрачность зерна (0 — выкл.). */
  grain: number;
  /** Палитра в материалах. */
  palette: boolean;
  /** Атмосфера скина: лучи, пыль, искры, листья, пепел. Множитель числа частиц. */
  particles: number;
  shafts: boolean;
  /** Яркость лучей (аддитивно). */
  shaftOpacity: number;
  decorDensity: number;
}

const HIGH: S2Settings = {
  softShadows: 'pcss',
  pcss: { blockerSamples: 12, filterSamples: 12, lightSize: 0.055, maxPenumbra: 0.42, minPenumbra: 0.025 },
  shadowMapSize: 4096,
  ssao: true,
  ssaoSamples: 12,
  ssaoScale: 0.5,
  fog: true,
  fogDensity: 0.014,
  fogStart: 20,
  toneMapping: 'agx',
  bloom: true,
  grade: true,
  lutSize: 32,
  grain: 0.04,
  palette: true,
  particles: 1,
  shafts: true,
  shaftOpacity: 0.055,
  decorDensity: 1,
};

const LOW: S2Settings = {
  ...HIGH,
  softShadows: 'vsm',
  pcss: { ...HIGH.pcss, blockerSamples: 8, filterSamples: 8 },
  shadowMapSize: 2048,
  ssaoSamples: 8,
  ssaoScale: 0.5,
  grain: 0.035,
  particles: 0.6,
};

/** Настройки по качеству хаба и правкам (dev-страница, тесты). */
export function resolveSettings(quality: 'high' | 'low', patch: Partial<S2Settings> = {}): S2Settings {
  const base = quality === 'high' ? HIGH : LOW;
  return { ...base, ...patch, pcss: { ...base.pcss, ...(patch.pcss ?? {}) } };
}

/** Опции `createScene3D` для S2. Хуки добавляет рендер. */
export function scene3dOptions(
  s: S2Settings,
  extra: Partial<Pick<Scene3DOptions, 'followTurns' | 'autoStart' | 'presentSpeed'>> = {},
): Scene3DOptions {
  return {
    materialMode: 'pbr',
    decorDensity: s.decorDensity,
    postprocess: true,
    shadows: true,
    ...extra,
  };
}
