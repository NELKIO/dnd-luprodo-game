/**
 * Настройки скина S4 «Пиксель-арт 3D» и маппинг в опции `@luprodo/scene3d` + фабрика перспективных ригов.
 *
 * Ключевые параметры:
 * - `internalHeight`: 450 px на `high` (ровно 2× при 1600×900 без дробного ресемплинга; при других экранах scene3d
 *   берёт ближайший целый множитель: 1080p → 2× = 540 px, 1440p → 3× = 480 px) и 360 px на `low` — крупнее силуэты
 *   и читаемее мелкие детали при сохранении чёткого HD-2D пикселя.
 * - `pixelated: true`, `multisampling: 0`, `adaptiveResolution: false`, свободный поворот.
 * - Анти-фликер: стабильные огни без мерцания, скрытый субпиксельный декор, мягкие пороги обводки, спокойный
 *   дизеринг и сдержанный блум.
 */

import type { RenderStyle as VisualStyleId } from '@luprodo/game';
import { createRig, heroicOrbit, mergeOverlayStyle, OVERLAY_STYLES, type OverlayStyle } from '@luprodo/render-core';
import type { Scene3DOptions } from '@luprodo/scene3d';
import { PerspectiveCamera } from 'three';
import { type MoodProfile, resolveMoodProfile } from './mood';
import {
  S4_LIGHTS,
  S4_LIGHTS_SAKURA,
  S4_OUTLINE_COLOR,
  S4_OUTLINE_COLOR_SAKURA,
  S4_PALETTE_SAKURA,
  S4_PALETTE_TWILIGHT,
  type S4PresetId,
} from './palette';

export type { S4PresetId } from './palette';

export interface S4OutlineSettings {
  enabled: boolean;
  color: string;
  /** Порог силуэта по глубине в метрах видового пространства. */
  depthThreshold: number;
  /** Порог излома нормалей (1 - dot(nA, nB)). */
  normalThreshold: number;
  /** Непрозрачность внешнего 1px-силуэта (0..1). */
  silhouetteStrength: number;
  /** Сила тёмной складки на вогнутых стыках (стена–пол). */
  creaseStrength: number;
  /** Сила светлого фасочного блика на выпуклых гранях (приём t3ssel8r). */
  highlightStrength: number;
  /**
   * Вес внутренних линий по нормалям (складки и фаски, 0..1): ниже 1 — мелкие грани кладки и пропов не «искрят»
   * при субпиксельном сдвиге, а внешний силуэт остаётся во всю силу.
   */
  normalWeight: number;
}

/** Анти-фликер S4: источники «дребезга» пиксельной картинки, которые скин гасит поверх `scene3d`. */
export interface S4AntiFlickerSettings {
  /** Факелы и свечи светят ровно (без покадрового мерцания яркости → без 60 Гц мигания палитры на полу). */
  stableLights: boolean;
  /** Имена объектов `scene.root`, которые скрываются: качающаяся трава и камушки → одиночные мигающие пиксели. */
  hiddenDecor: readonly string[];
  /** Доснап орто-камеры к фактической высоте кадра рендера (целый множитель экрана). */
  renderGridSnap: boolean;
}

export interface S4PaletteDitherSettings {
  enabled: boolean;
  /** Амплитуда смещения по матрице Байера 4×4 (sRGB). */
  ditherSpread: number;
  /** Доля сведения к ретро-палитре (0..1). */
  strength: number;
  /** Мягкое затемнение верх/низ (HD-2D рамка без размытия пикселей). */
  tiltShade: number;
}

export interface S4BloomSettings {
  enabled: boolean;
  threshold: number;
  intensity: number;
  radius: number;
}

export type { VisualStyleId };

export interface S4Settings {
  preset: S4PresetId;
  profile: MoodProfile;
  visualStyle: VisualStyleId;
  quality: 'low' | 'high';
  internalHeight?: number;
  pixelated: boolean;
  multisampling: number;
  /** Стартовый угол обзора (рад): `-π/4` открывает вход через ворота и не перекрывает отряд южной стеной. */
  yaw: number;
  rotateSpeedDeg: number;
  zoomRange: [number, number];
  initialZoom: number;
  tacticalZoom: number;
  decorDensity: number;
  shadows: boolean;
  toonSteps: number;
  outline: S4OutlineSettings;
  paletteDither: S4PaletteDitherSettings;
  bloom: S4BloomSettings;
  antiFlicker: S4AntiFlickerSettings;
}

/** Субпиксельный декор `scene3d`, который на пиксельной сетке превращается в мигающий шум. */
export const S4_HIDDEN_DECOR: readonly string[] = ['atmo:grass', 'atmo:pebbles'];

/**
 * Тактические оверлеи S4 поверх пресета `pixel`: жёсткие края, снап 1/8 м, цвета ровно из `S4_PALETTE`
 * (чтобы после квантования путь, AoE, кольца и подсветка не меняли оттенок и оставались контрастными).
 */
export const S4_OVERLAY_STYLE: OverlayStyle = mergeOverlayStyle(OVERLAY_STYLES.pixel, {
  pixelSnap: 0.125,
  softness: 0,
  glow: { strength: 0, width: 0.1 },
  path: { reachable: '#9cc2f5', unreachable: '#d46266', tickColor: '#d4dce8', width: 0.25, dash: [0.5, 0.25] },
  aoe: { fill: '#d97f34', edge: '#f5c678', invalid: '#d46266', edgeWidth: 0.125, fillOpacity: 0.3, pulse: 0 },
  rings: { move: '#9cc2f5', action: '#dfcaa0', width: 0.125, dash: [0.5, 0.25] },
  highlight: {
    width: 0.125,
    hoverPulse: 0,
    colors: {
      ally: '#5d7bc4',
      enemy: '#d46266',
      neutral: '#dfcaa0',
      interactable: '#d4dce8',
      target: '#f5c678',
      invalid: '#778299',
      selected: '#d4dce8',
    },
  },
  markers: {
    colors: {
      moveDest: '#9cc2f5',
      invalid: '#d46266',
      jumpArc: '#9cc2f5',
      oaWarn: '#d97f34',
      reachEnd: '#d4dce8',
      coverHalf: '#9cc2f5',
      coverThreeQuarters: '#5d7bc4',
      coverFull: '#3b4682',
      highGround: '#dfcaa0',
    },
  },
});

/** На светлой плитке цвет несёт саму линию, а не свечение вокруг неё. */
export const S4_OVERLAY_STYLE_SAKURA: OverlayStyle = mergeOverlayStyle(S4_OVERLAY_STYLE, {
  path: { reachable: '#2d68bf', unreachable: '#c73642', tickColor: '#1e1c2e' },
  aoe: { fill: '#eb9b38', edge: '#855b3e', invalid: '#c73642', edgeWidth: 0.18, fillOpacity: 0.42 },
  rings: { move: '#2d68bf', action: '#3a3d5e', width: 0.16 },
  highlight: {
    colors: {
      ally: '#2d68bf',
      enemy: '#c73642',
      neutral: '#855b3e',
      interactable: '#2d68bf',
      target: '#c73642',
      invalid: '#665f5d',
      selected: '#2d68bf',
    },
  },
  markers: {
    colors: {
      moveDest: '#2d68bf',
      invalid: '#c73642',
      jumpArc: '#a2d8ff',
      oaWarn: '#c73642',
      reachEnd: '#1e1c2e',
      coverHalf: '#5ea2e6',
      coverThreeQuarters: '#2d68bf',
      coverFull: '#3a3d5e',
      highGround: '#855b3e',
    },
  },
});

export const S4_PRESETS = {
  twilight: {
    palette: S4_PALETTE_TWILIGHT,
    lights: S4_LIGHTS,
    overlay: S4_OVERLAY_STYLE,
    outlineColor: S4_OUTLINE_COLOR,
    tiltColor: S4_OUTLINE_COLOR,
    ditherStrength: 0.72,
    tiltShade: 0.06,
    vignette: 0.16,
    bloom: { threshold: 1.2, intensity: 0.28 },
  },
  sakura: {
    palette: S4_PALETTE_SAKURA,
    lights: S4_LIGHTS_SAKURA,
    overlay: S4_OVERLAY_STYLE_SAKURA,
    outlineColor: S4_OUTLINE_COLOR_SAKURA,
    tiltColor: '#e4e0f8',
    ditherStrength: 0.66,
    tiltShade: 0.04,
    vignette: 0.04,
    bloom: { threshold: 1.35, intensity: 0.22 },
  },
} as const;

export function overlayFor(settings: S4Settings): OverlayStyle {
  const base = S4_PRESETS[settings.preset].overlay;
  return settings.pixelated
    ? base
    : mergeOverlayStyle(base, {
        pixelSnap: 0,
        softness: 0.035,
        glow: { strength: 0.18, width: 0.09 },
        // Red is already used by hostile sight cones. Keep spell footprints distinct on both palettes.
        aoe: { fill: '#ff881c', edge: '#fff2a1', invalid: '#ff414d', edgeWidth: 0.11, fillOpacity: 0.32, pulse: 0.35 },
        path: { width: 0.15 },
        rings: { width: 0.085 },
        highlight: { width: 0.09 },
      });
}

export function moodBloom(profile: MoodProfile, miniature: boolean) {
  const { threshold, intensity, radius } = profile.bloom;
  return miniature
    ? { threshold: threshold + 0.29, intensity: intensity * 0.48, radius: radius * 0.67 }
    : profile.bloom;
}

export function resolveS4Settings(quality: 'low' | 'high', overrides: Partial<S4Settings> = {}): S4Settings {
  const high = quality === 'high';
  const preset = overrides.preset ?? 'twilight';
  const style = S4_PRESETS[preset];
  const visualStyle = overrides.visualStyle ?? 'realism';
  const profile = overrides.profile ?? resolveMoodProfile(preset);
  const base: S4Settings = {
    profile,
    preset,
    visualStyle,
    quality,
    internalHeight: high ? 450 : 360,
    pixelated: true,
    multisampling: 0,
    yaw: -Math.PI / 4,
    rotateSpeedDeg: 115,
    zoomRange: [2.2, 56],
    initialZoom: 21,
    tacticalZoom: 34,
    decorDensity: high ? 1 : 0.7,
    shadows: high,
    toonSteps: 4,
    outline: {
      enabled: true,
      color: style.outlineColor,
      depthThreshold: 0.42,
      normalThreshold: 0.38,
      silhouetteStrength: 0.9,
      creaseStrength: 0.46,
      highlightStrength: 0.22,
      normalWeight: 0.72,
    },
    paletteDither: {
      enabled: true,
      ditherSpread: 0.032,
      strength: style.ditherStrength,
      tiltShade: style.tiltShade,
    },
    bloom: {
      enabled: high,
      ...style.bloom,
      radius: 0.45,
    },
    antiFlicker: {
      stableLights: true,
      hiddenDecor: S4_HIDDEN_DECOR,
      renderGridSnap: false,
    },
  };
  if (visualStyle !== 'classic') {
    base.internalHeight = undefined;
    base.pixelated = false;
    base.multisampling = 2;
    base.paletteDither.enabled = base.outline.enabled = false;
    base.antiFlicker.hiddenDecor = high ? [] : S4_HIDDEN_DECOR;
    base.antiFlicker.stableLights = !high;
    Object.assign(base.bloom, moodBloom(profile, visualStyle === 'diorama'));
  }
  return {
    ...base,
    ...overrides,
    preset,
    quality,
    multisampling: high ? (overrides.multisampling ?? base.multisampling) : 0,
    outline: { ...base.outline, ...(overrides.outline ?? {}) },
    paletteDither: { ...base.paletteDither, ...(overrides.paletteDither ?? {}) },
    bloom: { ...base.bloom, ...overrides.bloom, enabled: high && (overrides.bloom?.enabled ?? base.bloom.enabled) },
    antiFlicker: { ...base.antiFlicker, ...(overrides.antiFlicker ?? {}) },
  };
}

/** A fixed lens keeps tile picking stable. Only the heroic boom follows the dolly. */
export function createS4CameraRigs(settings: S4Settings): NonNullable<Scene3DOptions['cameraRigs']> {
  return (ctx, env) => {
    const [min, max] = settings.zoomRange;
    // Recover some horizontal room on tall phones
    // without shrinking characters to landscape scale or overriding later user zoom.
    const aspect = ctx.size.width / Math.max(1, ctx.size.height);
    const portrait = aspect > 0 ? Math.min(1.45, Math.max(1, 1 / Math.sqrt(aspect))) : 1;
    const orbit = (tactical: boolean) =>
      createRig(ctx, {
        kind: tactical ? 'tactical' : 'orbit',
        camera: new PerspectiveCamera(40, 1, 0.35, 380),
        zoom: {
          min,
          max,
          initial: (tactical ? settings.tacticalZoom : settings.initialZoom) * portrait,
          step: 1.16,
        },
        cinematic: true,
        ...(tactical
          ? {
              freePolar: { min: 0.08, max: 0.38, initial: 0.16 },
              polarFor: (_: number, angle: number) => angle,
              targetYOffsetFor: (t: number) => 0.65 * (1 - t) ** 3,
            }
          : { ...heroicOrbit(min, max), cursorMap: env.map }),
        reducedMotion: env.reducedMotion,
        yaw: settings.yaw,
        rotateSpeedDeg: settings.rotateSpeedDeg,
        damping: 22,
        panZoomRange: [5, 32],
        panSpeed: 0.9,
        bounds: env.bounds,
        heightAt: env.heightAt,
        terrainAt: env.heightAt,
      });
    return { free: orbit(false), tactical: orbit(true) };
  };
}

/** Собрать `Scene3DOptions` из настроек S4 (чистая функция — проверяется юнит-тестами). */
export function buildScene3DOptions(
  settings: S4Settings,
  extra: Partial<Pick<Scene3DOptions, 'followTurns' | 'autoStart' | 'hooks' | 'presentSpeed'>> = {},
): Scene3DOptions {
  return {
    // Stable material identities across switches; the hook selects the
    // standard PBR shader or the ramp shader on these same material instances.
    materialMode: 'pbr',
    maxPixelRatio: settings.quality === 'low' ? 1 : 1.5,
    maxRenderPixels: 2160 * 1215,
    maxFps: settings.quality === 'low' ? 30 : 0,
    decorDensity: settings.decorDensity,
    internalHeight: settings.internalHeight,
    pixelated: settings.pixelated,
    multisampling: settings.multisampling,
    adaptiveResolution: false,
    highlightOutline: false,
    fogDensity: 0.0016,
    postprocess: true,
    shadows: settings.shadows,
    overlayStyle: overlayFor(settings),
    cameraRigs: createS4CameraRigs(settings),
    ...extra,
  };
}
