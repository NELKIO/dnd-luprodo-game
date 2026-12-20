/**
 * Анти-фликер S4 поверх общей сцены `@luprodo/scene3d` (без правок самой сцены).
 *
 * Пиксельный кадр с квантованием в палитру усиливает любое мелкое покадровое изменение до «дребезга»:
 * - **Мерцание огней**: `scene3d` каждый кадр качает яркость факелов (`vfx/fire.ts`: `base · (0.85 + f · 0.12)`) и
 *   свечи оссуария (`atmosphere.ts`: `3.2 · (0.9 + 0.1 · sin · sin)`). Плавные ±12 % освещённости пола после
 *   квантования превращаются в 60 Гц перескоки цветов палитры. Хук `frame` (после обновления сцены, до рендера)
 *   возвращает каждому такому источнику его среднюю (стабильную) яркость.
 * - **Субпиксельный декор**: качающаяся трава и мелкие камушки на сетке 450 px — одиночные мигающие пиксели.
 * - **Сетка камеры**: риг снапит орто-камеру к `snapPixels = internalHeight`, а `scene3d` выбирает целый множитель
 *   экрана, и фактическая высота кадра может отличаться (1080p → 540 px). Доснап к фактической сетке рендера
 *   сдвигает камеру только на целые пиксели кадра — статичная сцена не «ползёт» при панорамировании.
 */
import type { ViewSize } from '@luprodo/render-core';
import * as THREE from 'three';

/** Яркость факела `scene3d` по умолчанию (`torchFlame`: `userData.base ?? 9`). */
export const S4_TORCH_BASE_INTENSITY = 9;
/** Средний множитель мерцания факела: `0.85 + f · 0.12`, где `f` — сумма синусов с нулевым средним. */
export const S4_TORCH_MEAN_FACTOR = 0.85;
/** Средняя яркость свечи оссуария: `3.2 · (0.9 + 0.1 · sin · sin)`, среднее произведения синусов — 0. */
export const S4_CANDLE_GLOW_INTENSITY = 3.2 * 0.9;

/** Источники пула эффектов (снаряды, вспышки, горящие поверхности) — их затухание осмысленно, их не трогаем. */
const FX_LIGHT_PREFIX = 'fx-light-';

/**
 * Стабильная (средняя) яркость точечного источника `scene3d` или `null`, если источник не из мерцающих
 * (пул эффектов). Факелы читают `userData.base` каждый раз: парные факелы получают общий источник с базой 13.
 */
export function stableLightIntensity(light: THREE.PointLight): number | null {
  if (light.name.startsWith(FX_LIGHT_PREFIX)) return null;
  if (light.name === 'atmo:candle-glow') return S4_CANDLE_GLOW_INTENSITY;
  if (light.name !== 'torch:flame') return null;
  const base = light.userData.base as unknown;
  const b = typeof base === 'number' && Number.isFinite(base) ? base : S4_TORCH_BASE_INTENSITY;
  return b * S4_TORCH_MEAN_FACTOR;
}

export interface S4LightStabilizer {
  /** Собранные мерцающие источники. */
  readonly lights: readonly THREE.PointLight[];
  /** Найти мерцающие точечные источники в поддереве (после `scene3d.init`); возвращает их число. */
  collect(root: THREE.Object3D): number;
  /** Раз в кадр, после анимации сцены и до рендера: вернуть всем источникам стабильную яркость. */
  apply(): void;
  clear(): void;
}

export function createLightStabilizer(): S4LightStabilizer {
  let lights: THREE.PointLight[] = [];
  return {
    get lights() {
      return lights;
    },
    collect(root) {
      const found: THREE.PointLight[] = [];
      root.traverse((obj) => {
        const l = obj as THREE.PointLight;
        if (l.isPointLight && stableLightIntensity(l) !== null) found.push(l);
      });
      lights = found;
      return found.length;
    },
    apply() {
      for (const l of lights) {
        const v = stableLightIntensity(l);
        if (v !== null && l.intensity !== v) l.intensity = v;
      }
    },
    clear() {
      lights = [];
    },
  };
}

/** Скрыть объекты `root` по именам (субпиксельный декор); возвращает, сколько объектов скрыто. */
export function hideMicroDecor(root: THREE.Object3D, names: readonly string[]): number {
  let hidden = 0;
  for (const name of names) {
    const obj = root.getObjectByName(name);
    if (obj?.visible) {
      obj.visible = false;
      hidden++;
    }
  }
  return hidden;
}

/** Фактическая высота кадра рендера в пикселях (CSS-высота × DPR рендера, уже поделённый на целый множитель). */
export function renderHeightOf(size: Pick<ViewSize, 'height' | 'pixelRatio'>): number {
  return Math.round(size.height * size.pixelRatio);
}

const snapAxis = new THREE.Vector3();

/**
 * Сдвинуть ортографическую камеру на ближайший узел сетки пикселей кадра высотой `renderHeight` (вдоль её осей
 * экрана X/Y). Идемпотентно: повторный вызов на уже снапнутой камере ничего не меняет. Перспективные камеры и
 * вырожденные размеры пропускаются. Возвращает `true`, если позиция изменилась.
 */
export function snapOrthoCameraToRenderGrid(camera: THREE.Camera, renderHeight: number): boolean {
  const ortho = camera as THREE.OrthographicCamera;
  if (!ortho.isOrthographicCamera || !(renderHeight >= 2)) return false;
  const viewHeight = (ortho.top - ortho.bottom) / (ortho.zoom || 1);
  const wpp = viewHeight / renderHeight;
  if (!(wpp > 0) || !Number.isFinite(wpp)) return false;
  let moved = false;
  for (let ax = 0; ax < 2; ax++) {
    snapAxis.set(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, 0).applyQuaternion(ortho.quaternion);
    const proj = ortho.position.dot(snapAxis);
    const delta = Math.round(proj / wpp) * wpp - proj;
    if (Math.abs(delta) > wpp * 1e-6) {
      ortho.position.addScaledVector(snapAxis, delta);
      moved = true;
    }
  }
  if (moved) ortho.updateMatrixWorld(true);
  return moved;
}
