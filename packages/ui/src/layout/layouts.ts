/**
 * Раскладки (контракты §8): CSS grid-areas задаёт `theme/layouts/<id>.css`, здесь — то, что нельзя выразить в CSS:
 * какие слоты видны, стиль портретов, особые элементы (сферы Diablo, «пиксельные» картинки).
 */
import type { PortraitStyle } from '../art';
import type { SlotName, UiLayoutId } from '../types';

export interface LayoutConfig {
  /** Набор портретов из арта. */
  portraitStyle: PortraitStyle;
  /** Сферы хитов и ресурса по краям нижней панели (diablo). */
  orbs: boolean;
  /** Крупный портрет активного персонажа слева от хотбара (bg3). */
  actorCard: boolean;
  /** Картинки уменьшаются и увеличиваются без сглаживания (pixel). */
  pixelate: boolean;
  /** Сколько ячеек хотбара показывать минимум (пустые гнёзда дополняют ряд). */
  hotbarCells: number;
  /** Скрытые слоты (остальные видны). */
  hidden: SlotName[];
  /** Размер холста HUD в «дизайн-пикселях»: масштаб = min(окно / холст). */
  canvas: { w: number; h: number };
}

const base: LayoutConfig = {
  portraitStyle: 'painted',
  orbs: false,
  actorCard: false,
  pixelate: false,
  hotbarCells: 14,
  hidden: [],
  canvas: { w: 1600, h: 900 },
};

export const LAYOUTS: Record<UiLayoutId, LayoutConfig> = {
  bg3: { ...base, actorCard: true },
  diablo: { ...base, orbs: true },
  webtoon: { ...base, portraitStyle: 'manhwa', canvas: { w: 1500, h: 860 } },
  pixel: { ...base, pixelate: true, canvas: { w: 1500, h: 860 } },
  tabletop: { ...base },
};

export function slotVisible(layout: UiLayoutId, slot: SlotName): boolean {
  return !LAYOUTS[layout].hidden.includes(slot);
}
