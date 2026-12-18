/**
 * Палитра S3 «Манхва»: чистые светлые цвета вебтуна, тени не серые, а цветные (холодный лиловый с подъёмом
 * насыщенности), тёплый свет заката. Все цвета — sRGB (как в CSS); шейдеры получают их в линейном пространстве.
 *
 * Тон-рамп на 3 ступени (`TONES`): свет → полутон → тень. Ступень «свет → полутон» — жёсткий cel-переход,
 * «полутон → тень» — полоса растровых точек (халфтон), так мягкая тень остаётся графичной.
 */
import type { MaterialKind } from '@luprodo/scene3d';
import * as THREE from 'three';

/** Множители трёх тонов (умножаются на цвет поверхности после подъёма насыщенности). */
export const TONES = {
  /** Освещённая сторона: тёплый, чуть выше единицы — «бумага» светится. */
  lit: '#fff4e6',
  /** Полутон: прохладный розово-лиловый. */
  mid: '#d6c6dc',
  /** Тень: насыщенный холодный лиловый — цветная тень вместо серой. */
  shadow: '#8a76b8',
} as const;

/**
 * Пороги рампа по доле солнечного света (0 — тень, 1 — полный свет): `t1` — граница «тень/полутон» (центр
 * халфтон-полосы), `t2` — cel-граница «полутон/свет», `halftone` — полуширина растровой полосы.
 */
export const RAMP = { t1: 0.2, t2: 0.52, halftone: 0.16 } as const;

/** Растр: шаг сетки точек в CSS-пикселях и угол сетки (как у скринтона). */
export const HALFTONE = { cellCss: 5.5, angleDeg: 45 } as const;

/** Контровой свет (cel rim): цвет и порог `1 − N·V`, с которого начинается кромка. */
export const RIM = { color: '#fff0d8', threshold: 0.6, strength: 0.42 } as const;

/** Свет сцены S3: яркое тёплое солнце, лиловое небо в тенях, без холодной заливки. */
export const LIGHTS = {
  sun: '#ffe2bf',
  sunIntensity: 3.4,
  hemiSky: '#c4c8ff',
  hemiGround: '#b89a86',
  hemiIntensity: 1.2,
  fill: '#c9b4ff',
  fillIntensity: 0.25,
} as const;

/** Небо и воздух: чистый голубой верх, сиреневая середина, персиковый горизонт — как фон панели вебтуна. */
export const SKY = {
  top: '#4f74d8',
  mid: '#a7b2f2',
  horizon: '#ffd0b0',
  fog: '#c9bcd6',
  fogDensityScale: 0.55,
} as const;

/** Тушь: цвет линий (тёмный сливовый, не чистый чёрный) и бумага (фон панелей UI). */
export const INK = { line: '#1d1426', paper: '#fffdf8' } as const;

/** Параметры поверхности по виду материала. */
export interface KindLook {
  /** Сила контрового света 0..1. */
  rim: number;
  /** Насыщенность (1 — как есть). */
  saturation: number;
  /** Яркость цвета поверхности. */
  brightness: number;
  /** Доля растра в переходе к тени (0 — гладкий переход, 1 — точки). */
  halftone: number;
}

/**
 * Персонажи получают сильный контровой свет и полный растр (главное в кадре), камень и земля — без кромки (иначе
 * стены под скользящим взглядом светятся по краям), листва — насыщеннее.
 */
export const KIND_LOOK: Record<MaterialKind, KindLook> = {
  character: { rim: 1, saturation: 1.3, brightness: 1.12, halftone: 1 },
  stone: { rim: 0, saturation: 1.18, brightness: 1.12, halftone: 1 },
  ground: { rim: 0, saturation: 1.15, brightness: 1.1, halftone: 1 },
  wood: { rim: 0.35, saturation: 1.25, brightness: 1.08, halftone: 1 },
  metal: { rim: 0.6, saturation: 1.1, brightness: 1.15, halftone: 1 },
  foliage: { rim: 0.2, saturation: 1.35, brightness: 1.12, halftone: 0.8 },
  cloth: { rim: 0.4, saturation: 1.35, brightness: 1.1, halftone: 1 },
  prop: { rim: 0.45, saturation: 1.25, brightness: 1.1, halftone: 1 },
  backdrop: { rim: 0, saturation: 1.05, brightness: 1.15, halftone: 0 },
  vfx: { rim: 0, saturation: 1.2, brightness: 1.2, halftone: 0 },
};

/** Вид поверхности, которого нет в таблице (новый вид в scene3d), — как проп. */
export function kindLook(kind: string): KindLook {
  return (KIND_LOOK as Record<string, KindLook>)[kind] ?? KIND_LOOK.prop;
}

/** Цвет sRGB → линейный `Vector3` (для юниформ). */
export function linear(hex: string): THREE.Vector3 {
  const c = new THREE.Color(hex);
  return new THREE.Vector3(c.r, c.g, c.b);
}

/** Яркость по Rec. 709 (линейные компоненты). */
export function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Итоговый тон точки поверхности так же, как в шейдере (без растра и кромки): `amount` — доля солнечного света
 * 0..1, возвращает линейный множитель тона. Нужен тестам (рамп монотонен, тень цветная) и для подбора порогов.
 */
export function toneAt(amount: number, softness = 0): THREE.Vector3 {
  const s = Math.max(softness, 1e-4);
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const lit = smooth(RAMP.t2 - s, RAMP.t2 + s, amount);
  const cov = smooth(RAMP.t1 - RAMP.halftone, RAMP.t1 + RAMP.halftone, amount);
  const tone = linear(TONES.mid).lerp(linear(TONES.lit), lit);
  return tone.lerp(linear(TONES.shadow), 1 - cov);
}

/** Насыщенность цвета (HSL) — для проверки, что тень цветная, а не серая. */
export function saturationOf(v: THREE.Vector3): number {
  const c = new THREE.Color(v.x, v.y, v.z);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.LinearSRGBColorSpace);
  return hsl.s;
}
