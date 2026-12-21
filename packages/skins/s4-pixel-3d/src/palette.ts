/**
 * Кураторские 32-цветные палитры S4 (HD-2D Академия), матрица дизеринга Байера 4×4,
 * функции перцептивного квантования (зеркало GLSL-шейдера для юнит-тестов) и ступенчатая тун-рампа.
 */
import * as THREE from 'three';

export type S4PresetId = 'sakura' | 'twilight';
export type RgbTuple = readonly [number, number, number];

/** Глубокий индиго-сланец для пиксельных контуров (самая тёмная ступень камня палитры). */
export const S4_OUTLINE_COLOR = '#0e111c';

/**
 * 32 цвета лунно-сумеречной палитры Академии (диапазон ТЗ: 32–48). Холодный сланец и индиго держат фон,
 * тёплые цвета (янтарь огня, кожа, алый) оставлены только для факелов, заклинаний, персонажей и знамён —
 * поэтому герои и враги читаются контрастно на тёмно-сланцевом полу.
 */
export const S4_PALETTE_TWILIGHT = [
  // Индиго-сланцевый камень и брусчатка (6)
  '#0e111c',
  '#252c3f',
  '#4a546b',
  '#778299',
  '#a8b3c7',
  '#d4dce8',
  // Тёмный замшелый изумруд и плющ (4)
  '#152924',
  '#264a3f',
  '#3f705c',
  '#68997e',
  // Выдержанное тёмное дерево и кожа (4)
  '#221916',
  '#3c2b24',
  '#5e4538',
  '#8a6b58',
  // Сталь, латунь и серебро (4)
  '#3b4454',
  '#6f7d94',
  '#b69d72',
  '#dfcaa0',
  // Академический индиго, фиолет и магия (4)
  '#22244a',
  '#3b4682',
  '#5d7bc4',
  '#9cc2f5',
  // Глубокий алый и винный: плащи, знамёна, враги (4)
  '#3b121b',
  '#6e1e2c',
  '#a63342',
  '#d46266',
  // Сдержанный живой огонь и янтарь — только факелы и заклинания (3)
  '#9e4822',
  '#d97f34',
  '#f5c678',
  // Кожа и пергамент (3)
  '#8a6552',
  '#bd957e',
  '#e3c7b2',
] as const;

export const S4_PALETTE = S4_PALETTE_TWILIGHT;
export const S4_PALETTE_SIZE = S4_PALETTE.length;

export const S4_OUTLINE_COLOR_SAKURA = '#1e1c2e';
export const S4_PALETTE_SAKURA = [
  // Тёплый золотисто-кремовый известняк и брусчатка
  '#fdf7ec',
  '#e5dac7',
  '#c4b6a1',
  '#968a7c',
  '#665f5d',
  // Чернильный контур и сиреневые тени
  S4_OUTLINE_COLOR_SAKURA,
  '#3a3d5e',
  '#616891',
  '#939cc2',
  // Сакура: от сердцевины цветка до белых кончиков лепестков
  '#b85a7c',
  '#e088ab',
  '#f7bfd4',
  '#fff2f6',
  // Природная сдержанная зелень (хвоя, мох, луг, сухой шалфей — без кислотного лайма)
  '#223f32',
  '#3e6348',
  '#638458',
  '#9eb078',
  // Небо и лазурная магия
  '#2d68bf',
  '#5ea2e6',
  '#a2d8ff',
  '#e2f4ff',
  // Дерево и латунь
  '#543929',
  '#855b3e',
  '#c49654',
  '#f2d28b',
  // Плащи, огонь, кожа и пергамент
  '#c73642',
  '#f06569',
  '#eb9b38',
  '#fae078',
  '#a6745b',
  '#d4a287',
  '#f5d8c4',
] as const;

/** Свет и фон S4: холодная луна и серо-синие сумерки, глубокий индиго в полутенях (в тон UI `.lp-ui--bg3`). */
export const S4_LIGHTS = {
  /** Ключевой лунный свет: серебристо-голубой. */
  sun: '#c6d5f2',
  sunIntensity: 3.0,
  /** Небесная полусфера: холодный сумеречный сланец. */
  hemiSky: '#8496c2',
  /** Отражённый от земли: глубокий индиго полутеней. */
  hemiGround: '#2a2c4a',
  hemiIntensity: 1.25,
  /** Мягкий холодный заполняющий свет с противоположной стороны. */
  fill: '#7f93c8',
  fillIntensity: 0.42,
  skyTop: '#0b0e18',
  skyMid: '#22244a',
  /** Сумеречный серо-синий горизонт. */
  skyHorizon: '#56627e',
  background: '#121624',
} as const;

export const S4_LIGHTS_SAKURA = {
  sun: '#fff4da',
  sunIntensity: 2.8,
  hemiSky: '#b2dcff',
  hemiGround: '#dcc0ad',
  hemiIntensity: 1.25,
  fill: '#d6e8ff',
  fillIntensity: 0.45,
  skyTop: '#428be0',
  skyMid: '#94cdfa',
  skyHorizon: '#fff4e8',
  background: '#a2d8ff',
  fog: '#ddeaf7',
} as const;

/** Упорядоченная матрица дизеринга Байера 4×4, нормированная в диапазон `[-0.5, +0.4375]`. */
export const BAYER_4X4: readonly number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => v / 16 - 0.5,
);

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Разобрать `#rrggbb` в sRGB-тройку `[0..1]`. */
export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const n = Number.parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Перцептивное квадратичное расстояние между двумя sRGB-цветами (redmean-метрика).
 * Та же формула используется в GLSL-шейдере `PaletteDitherEffect`.
 */
export function redmeanDistanceSq(a: RgbTuple, b: RgbTuple): number {
  const rm = 0.5 * (a[0] + b[0]);
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return (2 + rm) * dr * dr + 4 * dg * dg + (3 - rm) * db * db;
}

export interface PaletteMatch {
  index: number;
  hex: string;
  rgb: [number, number, number];
}

/** Ближайший цвет палитры к sRGB-цвету `rgb`. */
export function nearestPaletteColor(rgb: RgbTuple, palette: readonly string[] = S4_PALETTE): PaletteMatch {
  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestRgb: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < palette.length; i++) {
    const candidate = hexToRgb(palette[i] as string);
    const d = redmeanDistanceSq(rgb, candidate);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
      bestRgb = candidate;
    }
  }
  return { index: bestIdx, hex: palette[bestIdx] as string, rgb: bestRgb };
}

/**
 * CPU-зеркало шейдера квантования с дизерингом Байера 4×4 (для юнит-тестов и оффлайн-проверок).
 */
export function ditherQuantizePixel(
  rgb: RgbTuple,
  x: number,
  y: number,
  palette: readonly string[] = S4_PALETTE,
  ditherSpread = 0.032,
  strength = 0.72,
): [number, number, number] {
  const bx = ((Math.floor(x) % 4) + 4) % 4;
  const by = ((Math.floor(y) % 4) + 4) % 4;
  const threshold = BAYER_4X4[by * 4 + bx] as number;
  const offset = threshold * ditherSpread;
  const shifted: [number, number, number] = [
    clamp01(rgb[0] + offset),
    clamp01(rgb[1] + offset),
    clamp01(rgb[2] + offset),
  ];
  const target = nearestPaletteColor(shifted, palette).rgb;
  const t = clamp01(strength);
  return [rgb[0] + (target[0] - rgb[0]) * t, rgb[1] + (target[1] - rgb[1]) * t, rgb[2] + (target[2] - rgb[2]) * t];
}

/** Упаковать палитру в массив `THREE.Vector3` (sRGB `[0..1]`) для GLSL-юниформа `uPalette`. */
export function packPaletteUniform(palette: readonly string[] = S4_PALETTE): THREE.Vector3[] {
  return palette.map((hex) => {
    const [r, g, b] = hexToRgb(hex);
    return new THREE.Vector3(r, g, b);
  });
}

/**
 * Чёткая ступенчатая тун-рампа для `MeshToonMaterial` (NearestFilter, без мипмапов).
 * 4 ступени дают чистые полосы пиксельного света без «мыльного» градиента; нижняя ступень 0.42 держит тени
 * лунной сцены читаемыми (не проваливаются в самый тёмный цвет палитры).
 */
export function createPixelToonRamp(steps = 4): THREE.DataTexture {
  const count = Math.max(2, Math.floor(steps));
  const data = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const v = Math.round((0.42 + 0.58 * t) * 255);
    data.set([v, v, v, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, count, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.name = 's4.toonRamp';
  tex.needsUpdate = true;
  return tex;
}
