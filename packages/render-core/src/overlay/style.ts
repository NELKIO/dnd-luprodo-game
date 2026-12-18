/**
 * Стили оверлеев: базовый и пресеты под пять скинов. Скин берёт пресет и правит его `mergeOverlayStyle`.
 * Цвета — sRGB (как в CSS); шейдеры получают их в линейном пространстве (`THREE.Color`).
 */
import type { OverlayStyle } from '../types';

export type OverlayPreset = 'painted' | 'stylized' | 'manhwa' | 'pixel' | 'tabletop';

export const DEFAULT_OVERLAY_STYLE: OverlayStyle = {
  depthTest: true,
  blending: 'normal',
  lift: 0.03,
  pixelSnap: 0,
  softness: 0.04,
  opacity: 1,
  glow: { strength: 0.35, width: 0.18 },
  path: {
    reachable: '#7fe3ff',
    unreachable: '#ff4d4d',
    width: 0.12,
    dash: [0.3, 0.22],
    tickSpacing: 1.5,
    tickColor: '#ffffff',
    flow: 0,
    tickHalfWidth: 0.045,
    offset: 0.006,
  },
  aoe: {
    fill: '#ff8a3d',
    fillOpacity: 0.22,
    edge: '#ffc078',
    edgeWidth: 0.1,
    invalid: '#9a9a9a',
    pulse: 0.6,
    pattern: { kind: 'solid', scale: 0.35, angle: 45 },
  },
  rings: { move: '#7fe3ff', action: '#ffd166', width: 0.07, dash: null, moveFillOpacity: 0.04 },
  highlight: {
    colors: {
      ally: '#5ee38b',
      enemy: '#ff4d4d',
      neutral: '#ffd166',
      interactable: '#f2e6c9',
      target: '#ff9f1c',
      invalid: '#8a8a8a',
      selected: '#ffffff',
    },
    mode: 'ring',
    width: 0.08,
    gap: 0.12,
    hoverPulse: 2.2,
    hoverPulseAmplitude: 0.22,
    offset: 0.012,
  },
  markers: {
    colors: {
      moveDest: '#7fe3ff',
      invalid: '#ff4d4d',
      jumpArc: '#c3a6ff',
      oaWarn: '#ffb020',
      reachEnd: '#ffffff',
      coverHalf: '#9ad1ff',
      coverThreeQuarters: '#5fb0ff',
      coverFull: '#2f7dff',
      highGround: '#ffd166',
    },
    size: 0.7,
    iconSize: 0.55,
    iconHeight: 2.3,
    offset: 0.02,
    glyphs: {},
  },
};

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};
export type OverlayStylePatch = DeepPartial<OverlayStyle>;

/** Простой объект-литерал (а не текстура, цвет и т. п.): только такие сливаются, остальное заменяется как есть. */
function isPlain(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function mergeDeep<T>(base: T, patch: DeepPartial<T> | undefined): T {
  if (!patch) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v === undefined) continue;
    const b = out[k];
    out[k] = isPlain(v) && isPlain(b) ? mergeDeep(b, v as DeepPartial<typeof b>) : v;
  }
  return out as T;
}

/**
 * Новый стиль: `base` с правками `patch` (вложенные простые объекты сливаются; массивы, текстуры глифов и
 * прочие экземпляры классов заменяются по ссылке).
 */
export function mergeOverlayStyle(base: OverlayStyle, patch: OverlayStylePatch): OverlayStyle {
  return mergeDeep(base, patch);
}

/** Пресеты под стили S1–S5 (отправная точка для скинов; визуальная настройка — в задачах скинов). */
export const OVERLAY_STYLES: Record<OverlayPreset, OverlayStyle> = {
  /**
   * S1 живописная изометрия: тёплое золото, мягкое свечение. Если скин рисует нарисованный 2D-фон без глубины,
   * ему нужен `depthTest: false` (оверлей поверх всего).
   */
  painted: mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, {
    glow: { strength: 0.45, width: 0.22 },
    path: { reachable: '#ffd98a', unreachable: '#d9534f', width: 0.14, tickColor: '#fff4d6' },
    aoe: { fill: '#ffb347', edge: '#ffe3a3', fillOpacity: 0.2 },
    rings: { move: '#ffd98a', action: '#f6e7c1', moveFillOpacity: 0.05 },
    markers: { colors: { moveDest: '#ffd98a' } },
  }),
  /** S2 стилизованное 3D: чистые яркие цвета, заметное свечение, бегущий пунктир. */
  stylized: mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, {
    glow: { strength: 0.5, width: 0.2 },
    path: { flow: 0.6 },
  }),
  /** S3 манхва: чёткие края без свечения, контуры мешей (тушь), контрастная пурпурно-бирюзовая пара. */
  manhwa: mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, {
    softness: 0.015,
    glow: { strength: 0, width: 0.1 },
    path: { reachable: '#29f0d6', unreachable: '#ff2e88', width: 0.1, dash: [0.4, 0.2] },
    aoe: { fill: '#ff2e88', edge: '#1a1a1a', edgeWidth: 0.12, fillOpacity: 0.18 },
    rings: { move: '#29f0d6', action: '#ffe14d', width: 0.06 },
    highlight: { mode: 'both', width: 0.06 },
  }),
  /** S4 пиксельное 3D: снап к сетке 1/8 м, жёсткие края, без свечения, крупный пунктир. */
  pixel: mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, {
    pixelSnap: 0.125,
    softness: 0,
    glow: { strength: 0, width: 0.1 },
    path: { reachable: '#7cf2ff', unreachable: '#ff5555', width: 0.25, dash: [0.5, 0.25], tickSpacing: 1.5 },
    aoe: { fill: '#ff9933', edge: '#ffee88', edgeWidth: 0.125, fillOpacity: 0.3, pulse: 0 },
    rings: { width: 0.125, dash: [0.5, 0.25] },
    highlight: { width: 0.125, hoverPulse: 0 },
  }),
  /** S5 настольная диорама: «мел» на сукне — белые и пастельные линии, пунктир колец. */
  tabletop: mergeOverlayStyle(DEFAULT_OVERLAY_STYLE, {
    glow: { strength: 0.15, width: 0.12 },
    path: { reachable: '#f5f1e6', unreachable: '#e07a5f', width: 0.11, dash: [0.22, 0.16], tickColor: '#3d405b' },
    aoe: { fill: '#e07a5f', edge: '#f5f1e6', fillOpacity: 0.16, pulse: 0 },
    rings: { move: '#f5f1e6', action: '#f2cc8f', dash: [0.4, 0.25] },
  }),
};
