/**
 * Цветокоррекция S2 (LUT): «тяжёлые сумерки» поверх тонмаппинга. Функция работает в дисплейном sRGB (0..1) —
 * так же, как 3D-LUT в `LUT3DEffect` (postprocessing переводит вход в sRGB перед выборкой).
 *
 * Порядок: насыщенность по зонам светлоты (тени и средние тона приглушены, горячие света огня — нет) →
 * S-кривая контраста вокруг опорной точки → раздельное тонирование (холодное индиго в тени, янтарь в светах) →
 * подъём чёрного в холод → общий множитель. Таблица — `buildLutData`, текстура собирается в `post.ts`.
 */
import { hexToSrgb, type Rgb } from './palette';

export interface GradeParams {
  /** Наклон S-кривой в опорной точке (1 — без изменения). */
  contrast: number;
  /** Опорная точка S-кривой (sRGB). */
  pivot: number;
  /** Насыщенность в тенях, средних тонах и светах. */
  satShadows: number;
  satMids: number;
  satHighlights: number;
  /** Сколько насыщенности оставить горячим светам (огонь, искры): 0 — как всем, 1 — полностью. */
  hotKeep: number;
  /** Тонирование теней и светов: цвет (sRGB) и сила. */
  shadowTint: string;
  shadowAmount: number;
  highlightTint: string;
  highlightAmount: number;
  /** Подъём чёрного (sRGB, добавка в тёмных тонах). */
  lift: Rgb;
  /** Общий множитель (экспозиция после тонмаппинга). */
  gain: number;
}

/** Нейтральные параметры: `gradeColor` — тождественное отображение. */
export const NEUTRAL_GRADE: GradeParams = {
  contrast: 1,
  pivot: 0.5,
  satShadows: 1,
  satMids: 1,
  satHighlights: 1,
  hotKeep: 0,
  shadowTint: '#808080',
  shadowAmount: 0,
  highlightTint: '#808080',
  highlightAmount: 0,
  lift: [0, 0, 0],
  gain: 1,
};

/** Грейд S2: сдержанные сумерки, холодные тени, тёплые света и огонь, без провала теней и плюща в чёрный. */
export const S2_GRADE: GradeParams = {
  contrast: 1.14,
  pivot: 0.34,
  satShadows: 0.9,
  satMids: 0.98,
  satHighlights: 1.04,
  hotKeep: 0.85,
  shadowTint: '#2b3e6e',
  shadowAmount: 0.16,
  highlightTint: '#ffb474',
  highlightAmount: 0.12,
  lift: [0.008, 0.011, 0.02],
  gain: 1.04,
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** S-кривая: f(0)=0, f(1)=1, f(pivot)=pivot, наклон в опорной точке — `k`; монотонна при k > 0. */
export function sCurve(x: number, pivot: number, k: number): number {
  const v = clamp01(x);
  if (v < pivot) return pivot * (v / pivot) ** k;
  return 1 - (1 - pivot) * ((1 - v) / (1 - pivot)) ** k;
}

/** Применить грейд к цвету (sRGB 0..1). */
export function gradeColor(input: Rgb, p: GradeParams): Rgb {
  let c: Rgb = [clamp01(input[0]), clamp01(input[1]), clamp01(input[2])];
  const y0 = luma(c);
  // Насыщенность по зонам светлоты; горячие яркие цвета (огонь) — почти без приглушения.
  let sat = p.satShadows + (p.satMids - p.satShadows) * smooth(0.02, 0.4, y0);
  sat += (p.satHighlights - sat) * smooth(0.55, 0.95, y0);
  const max = Math.max(c[0], c[1], c[2]);
  const hot = clamp01((c[0] - c[2]) * 2.2) * smooth(0.45, 0.85, max);
  sat += (Math.max(1, sat) - sat) * hot * p.hotKeep;
  c = [y0 + (c[0] - y0) * sat, y0 + (c[1] - y0) * sat, y0 + (c[2] - y0) * sat];
  // Контраст.
  c = [sCurve(c[0], p.pivot, p.contrast), sCurve(c[1], p.pivot, p.contrast), sCurve(c[2], p.pivot, p.contrast)];
  // Раздельное тонирование: смещение к оттенку без изменения яркости.
  const y1 = luma(c);
  const st = hexToSrgb(p.shadowTint);
  const ht = hexToSrgb(p.highlightTint);
  const ws = (1 - smooth(0, 0.55, y1)) ** 2 * p.shadowAmount;
  const wh = smooth(0.45, 1, y1) ** 2 * p.highlightAmount;
  const ys = luma(st);
  const yh = luma(ht);
  c = [
    c[0] + (st[0] - ys) * ws + (ht[0] - yh) * wh,
    c[1] + (st[1] - ys) * ws + (ht[1] - yh) * wh,
    c[2] + (st[2] - ys) * ws + (ht[2] - yh) * wh,
  ];
  // Подъём чёрного и общий множитель.
  c = [
    (c[0] + p.lift[0] * (1 - c[0])) * p.gain,
    (c[1] + p.lift[1] * (1 - c[1])) * p.gain,
    (c[2] + p.lift[2] * (1 - c[2])) * p.gain,
  ];
  return [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])];
}

/**
 * Данные 3D-LUT `size³` RGBA8: x — красный (быстрее всех), y — зелёный, z — синий (раскладка `Data3DTexture`).
 */
export function buildLutData(size: number, p: GradeParams): Uint8Array {
  const data = new Uint8Array(size * size * size * 4);
  const n = size - 1;
  let i = 0;
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        const c = gradeColor([r / n, g / n, b / n], p);
        data[i++] = Math.round(c[0] * 255);
        data[i++] = Math.round(c[1] * 255);
        data[i++] = Math.round(c[2] * 255);
        data[i++] = 255;
      }
  return data;
}
