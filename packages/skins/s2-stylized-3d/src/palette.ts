/**
 * Единая палитра S2 «Стилизованное 3D»: 24 цвета тяжёлых сумерек над академией. Камень — выветренный известняк
 * без «песочной» оранжевости, зелень — тёмный плющ, металл — железо и тусклая латунь, акценты — кровь и
 * индиго академии; холодное небо и холодный заполняющий свет против тёплых факелов.
 *
 * Палитра работает в шейдере материалов как «мягкая проекция» альбедо (`pullTowardPalette`): цвет каждого
 * пикселя в Oklab подтягивается к взвешенному среднему ближайших цветов палитры. Хрома тянется сильнее светлоты —
 * рисунок текстур KayKit сохраняется, а пёстрые «конфетные» цвета атласа сводятся к общей гамме. Здесь же —
 * эталонная реализация на TS (для тестов и подбора), GLSL повторяет её один в один.
 */

/** 24 цвета (sRGB). Порядок — по группам: камень, земля, зелень, дерево, металл, акценты, небо, свет. */
export const S2_PALETTE = {
  // Камень (4)
  stoneLight: '#bba98b',
  stoneMid: '#877b6a',
  stoneDark: '#564e46',
  stoneCool: '#6c6d76',
  // Земля (3)
  flagstone: '#9c8a6e',
  dirt: '#5c4835',
  mud: '#3a2f27',
  // Зелень (3)
  ivyDeep: '#26352a',
  ivy: '#4a6140',
  moss: '#676c45',
  // Дерево (2)
  wood: '#684832',
  woodDark: '#38291f',
  // Металл (3)
  iron: '#3b3c42',
  brass: '#9c7a40',
  rust: '#76402a',
  // Акценты: кровь, индиго академии, кость/пергамент (3)
  blood: '#741d1f',
  academy: '#2e3c5c',
  bone: '#d6cab0',
  // Небо и холодный свет (4)
  skyZenith: '#121833',
  skyMid: '#454b75',
  skyHorizon: '#a86a56',
  coldLight: '#5b6d9c',
  // Тёплый свет (2)
  torch: '#ff9244',
  torchCore: '#ffd8a0',
} as const;

export type S2ColorName = keyof typeof S2_PALETTE;
export const S2_PALETTE_NAMES = Object.keys(S2_PALETTE) as S2ColorName[];

/** Вид поверхности scene3d (`MaterialKind`) — без импорта, чтобы модуль оставался чистым для тестов. */
export type SurfaceKind =
  'stone' | 'ground' | 'wood' | 'metal' | 'foliage' | 'cloth' | 'character' | 'prop' | 'backdrop' | 'vfx';

/**
 * Как каждый вид поверхности сводится к палитре: `chroma` — доля притяжения хромы (0..1), `light` — светлоты,
 * `sat` — множитель насыщенности после притяжения, `value` — множитель светлоты (тяжелее сумерки), `rough` — сдвиг
 * шероховатости PBR (камень и ткань матовее, металл чуть глаже).
 */
export interface KindGrade {
  chroma: number;
  light: number;
  sat: number;
  value: number;
  rough: number;
}

export const KIND_GRADE: Record<SurfaceKind, KindGrade> = {
  stone: { chroma: 0.38, light: 0.16, sat: 0.88, value: 0.99, rough: 0.05 },
  ground: { chroma: 0.4, light: 0.16, sat: 0.86, value: 0.97, rough: 0.05 },
  wood: { chroma: 0.42, light: 0.16, sat: 0.84, value: 0.96, rough: 0.04 },
  metal: { chroma: 0.38, light: 0.12, sat: 0.8, value: 1.0, rough: -0.05 },
  // Плющ Quaternius имеет очень тёмный исходный baseColorFactor: приподнимаем светлоту, чтобы не проваливался в чёрный.
  foliage: { chroma: 0.45, light: 0.22, sat: 0.98, value: 1.18, rough: 0 },
  cloth: { chroma: 0.34, light: 0.14, sat: 0.88, value: 0.98, rough: 0.04 },
  // Персонажи: сдержаннее и матовее, в палитре сумерек — серьёзный силуэт без «игрушечной» яркости.
  character: { chroma: 0.36, light: 0.12, sat: 0.78, value: 1.0, rough: 0.08 },
  prop: { chroma: 0.38, light: 0.14, sat: 0.84, value: 0.98, rough: 0.03 },
  backdrop: { chroma: 0.55, light: 0.25, sat: 0.76, value: 1.0, rough: 0 },
  vfx: { chroma: 0, light: 0, sat: 1, value: 1, rough: 0 },
};

/** Ширина «мягкой проекции» в Oklab: чем больше, тем плавнее смешиваются соседние цвета палитры. */
export const PULL_SIGMA = 0.075;

// ─── Цвет: sRGB ↔ линейный ↔ Oklab ───────────────────────────────────────────

export type Rgb = [number, number, number];

export function hexToSrgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const n = Number.parseInt(h.length === 3 ? [...h].map((c) => c + c).join('') : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function srgbToHex(c: Rgb): string {
  return `#${c
    .map((v) =>
      Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);

export const srgbToLinear = (c: Rgb): Rgb => [toLin(c[0]), toLin(c[1]), toLin(c[2])];
export const linearToSrgb = (c: Rgb): Rgb => [toSrgb(c[0]), toSrgb(c[1]), toSrgb(c[2])];

/** Линейный sRGB → Oklab (Björn Ottosson). */
export function linearToOklab(c: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToLinear(c: Rgb): Rgb {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Хрома (насыщенность) в Oklab. */
export const oklabChroma = (lab: Rgb) => Math.hypot(lab[1], lab[2]);

/** Палитра в Oklab (для шейдера и проекции). */
export function paletteOklab(palette: Readonly<Record<string, string>> = S2_PALETTE): Rgb[] {
  return Object.values(palette).map((h) => linearToOklab(srgbToLinear(hexToSrgb(h))));
}

/**
 * Мягкая проекция цвета (линейный RGB) на палитру — то же, что делает шейдер материалов:
 * веса `exp(-d²/σ²)` по расстоянию в Oklab, притяжение хромы и светлоты по `grade`, затем насыщенность и светлота.
 */
export function pullTowardPalette(rgbLinear: Rgb, grade: KindGrade, pal: readonly Rgb[], sigma = PULL_SIGMA): Rgb {
  const lab = linearToOklab(rgbLinear);
  let wSum = 0;
  const acc: Rgb = [0, 0, 0];
  for (const p of pal) {
    const d2 = (lab[0] - p[0]) ** 2 + (lab[1] - p[1]) ** 2 + (lab[2] - p[2]) ** 2;
    const w = Math.exp(-d2 / (sigma * sigma)) + 1e-6;
    wSum += w;
    acc[0] += p[0] * w;
    acc[1] += p[1] * w;
    acc[2] += p[2] * w;
  }
  const target: Rgb = [acc[0] / wSum, acc[1] / wSum, acc[2] / wSum];
  const out: Rgb = [
    lab[0] + (target[0] - lab[0]) * grade.light,
    lab[1] + (target[1] - lab[1]) * grade.chroma,
    lab[2] + (target[2] - lab[2]) * grade.chroma,
  ];
  out[0] *= grade.value;
  out[1] *= grade.sat;
  out[2] *= grade.sat;
  const lin = oklabToLinear(out);
  return [Math.max(0, lin[0]), Math.max(0, lin[1]), Math.max(0, lin[2])];
}

/**
 * Свет сцены S2 (в палитре): низкое красноватое солнце, холодное небо и заполняющий свет, факелы теплее и сильнее.
 * Яркости — для тонмаппинга AgX композера scene3d.
 */
export const S2_LIGHTS = {
  sun: { color: '#ffb56b', intensity: 3.4 },
  hemi: { sky: '#7e93c9', ground: '#42362b', intensity: 0.86 },
  fill: { color: '#7f93d4', intensity: 0.42 },
  environment: 0.24,
  torch: { color: S2_PALETTE.torch, intensity: 16, distance: 12, decay: 1.55 },
  candle: { color: '#ffa152', intensity: 5.0 },
  fog: '#5f6b8e',
  sky: { top: S2_PALETTE.skyZenith, mid: S2_PALETTE.skyMid, horizon: S2_PALETTE.skyHorizon },
} as const;
