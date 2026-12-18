/**
 * Перекраска палитровых атласов KayKit (сетка 8 × 4 ячеек с градиентами): ячейка, средний цвет которой близок к
 * `from`, умножается поканально на `to / средний` — градиент и блики ячейки сохраняются. Так рыцарь становится жрецом
 * в белой накидке, серый камень подземелья — охристым известняком, а бандиты получают форму «отчисленных».
 */
import * as THREE from 'three';

export interface RecolorRule {
  from: string;
  to: string;
  /** Допуск по евклидову расстоянию в RGB 0..255 (по умолчанию 18). */
  tol?: number;
  /** Ограничить ячейками (кол, ряд). */
  cells?: [number, number][];
  /**
   * `lum` (по умолчанию): пиксель = `to` × (яркость пикселя / средняя яркость ячейки) — градиент сохраняется,
   * оттенок ячейки целиком заменяется (красный плащ не уходит в розовый при перекраске в белый).
   * `mul`: поканальный множитель `to / средний` — сохраняет и оттенки внутри ячейки (камень, дерево).
   */
  mode?: 'lum' | 'mul';
}

const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 4;

function hexRgb(h: string): [number, number, number] {
  const c = new THREE.Color(h);
  // Без преобразования цветового пространства: правила задаются в sRGB, как пиксели картинки.
  const s = c.getHexString();
  return [Number.parseInt(s.slice(0, 2), 16), Number.parseInt(s.slice(2, 4), 16), Number.parseInt(s.slice(4, 6), 16)];
}

/** Средний цвет ячейки (по внутренней области, без светлой полосы справа). */
export function cellAverage(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  col: number,
  row: number,
): [number, number, number] {
  const cw = w / ATLAS_COLS;
  const ch = h / ATLAS_ROWS;
  const x0 = Math.floor(col * cw + cw * 0.06);
  const x1 = Math.floor(col * cw + cw * 0.8);
  const y0 = Math.floor(row * ch + ch * 0.04);
  const y1 = Math.floor(row * ch + ch * 0.96);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 12));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 24));
  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const i = (y * w + x) * 4;
      r += data[i] as number;
      g += data[i + 1] as number;
      b += data[i + 2] as number;
      n++;
    }
  }
  return [r / n, g / n, b / n];
}

/** Перекрасить пиксели RGBA на месте. Возвращает число перекрашенных ячеек. */
export function recolorPixels(data: Uint8ClampedArray, w: number, h: number, rules: readonly RecolorRule[]): number {
  const cw = w / ATLAS_COLS;
  const ch = h / ATLAS_ROWS;
  const parsed = rules.map((r) => ({ ...r, f: hexRgb(r.from), t: hexRgb(r.to), tol: r.tol ?? 18 }));
  let changed = 0;
  for (let row = 0; row < ATLAS_ROWS; row++) {
    for (let col = 0; col < ATLAS_COLS; col++) {
      const avg = cellAverage(data, w, h, col, row);
      const rule = parsed.find(
        (r) =>
          (!r.cells || r.cells.some(([c, rr]) => c === col && rr === row)) &&
          Math.hypot(avg[0] - r.f[0], avg[1] - r.f[1], avg[2] - r.f[2]) <= r.tol,
      );
      if (!rule) continue;
      changed++;
      const byLum = (rule.mode ?? 'lum') === 'lum';
      const avgL = Math.max(lum(avg[0], avg[1], avg[2]), 1);
      const k = [rule.t[0] / Math.max(avg[0], 1), rule.t[1] / Math.max(avg[1], 1), rule.t[2] / Math.max(avg[2], 1)];
      const x0 = Math.floor(col * cw);
      const x1 = Math.floor((col + 1) * cw);
      const y0 = Math.floor(row * ch);
      const y1 = Math.floor((row + 1) * ch);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * w + x) * 4;
          const r0 = data[i] as number;
          const g0 = data[i + 1] as number;
          const b0 = data[i + 2] as number;
          if (byLum) {
            const l = lum(r0, g0, b0) / avgL;
            data[i] = Math.min(255, rule.t[0] * l);
            data[i + 1] = Math.min(255, rule.t[1] * l);
            data[i + 2] = Math.min(255, rule.t[2] * l);
          } else {
            data[i] = Math.min(255, r0 * (k[0] as number));
            data[i + 1] = Math.min(255, g0 * (k[1] as number));
            data[i + 2] = Math.min(255, b0 * (k[2] as number));
          }
        }
      }
    }
  }
  return changed;
}

/** Приглушить насыщенность RGBA на месте: канал стягивается к яркости пикселя (`saturation` 1 — без изменений). */
export function mutePixels(data: Uint8ClampedArray, saturation: number): void {
  if (saturation === 1) return;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] as number;
    const g = data[i + 1] as number;
    const b = data[i + 2] as number;
    const l = lum(r, g, b);
    data[i] = l + (r - l) * saturation;
    data[i + 1] = l + (g - l) * saturation;
    data[i + 2] = l + (b - l) * saturation;
  }
}

/**
 * Новая текстура: копия `src` (картинка glTF) с перекраской и (опционально) приглушенной насыщенностью,
 * размер `size`². Свойства сэмплинга — как у `src`.
 */
export function recolorTexture(
  src: THREE.Texture,
  rules: readonly RecolorRule[],
  size = 512,
  opts: { saturation?: number } = {},
): THREE.Texture {
  const img = src.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.drawImage(img, 0, 0, size, size);
  const id = g.getImageData(0, 0, size, size);
  recolorPixels(id.data, size, size, rules);
  if (opts.saturation !== undefined) mutePixels(id.data, opts.saturation);
  g.putImageData(id, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = src.flipY;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = src.wrapS;
  t.wrapT = src.wrapT;
  t.magFilter = src.magFilter;
  t.minFilter = src.minFilter;
  t.channel = src.channel;
  t.needsUpdate = true;
  return t;
}

/** UV центра ячейки атласа (glTF: `flipY = false`, v растёт вниз по картинке). */
export function atlasCellUv(col: number, row: number): [number, number] {
  return [(col + 0.4) / ATLAS_COLS, (row + 0.5) / ATLAS_ROWS];
}

/** Средние цвета всех ячеек атласа (отладка правил перекраски): `['#rrggbb', …]` по рядам. */
export function atlasAverages(src: THREE.Texture, size = 512): string[][] {
  const img = src.image as CanvasImageSource;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.drawImage(img, 0, 0, size, size);
  const data = g.getImageData(0, 0, size, size).data;
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  const rows: string[][] = [];
  for (let r = 0; r < ATLAS_ROWS; r++) {
    const row: string[] = [];
    for (let c = 0; c < ATLAS_COLS; c++) {
      const [a, b, d] = cellAverage(data, size, size, c, r);
      row.push(`#${hex(a)}${hex(b)}${hex(d)}`);
    }
    rows.push(row);
  }
  return rows;
}
