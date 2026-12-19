/**
 * Раскладки (контракты §8): CSS grid-areas задаёт `theme/layouts/<id>.css`, здесь — то, что нельзя выразить в CSS:
 * какие слоты видны, стиль портретов, особые элементы (тактическая сфера, сферы Diablo, «пиксельные» картинки).
 */
import type { PortraitStyle } from '../art';
import type { SlotName, UiLayoutId } from '../types';

export interface LayoutConfig {
  /** Набор портретов из арта. */
  portraitStyle: PortraitStyle;
  /** Тактическая сфера HP + кольцо движения + кристаллы экономии хода (bg3, diablo). */
  tacticalOrb: boolean;
  /** Правая сфера маны/ресурса на каменной панели (diablo). */
  orbs: boolean;
  /** Компактный портрет активного персонажа слева от тактической сферы (bg3). */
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
  tacticalOrb: false,
  orbs: false,
  actorCard: false,
  pixelate: false,
  hotbarCells: 14,
  hidden: [],
  canvas: { w: 1600, h: 900 },
};

export const LAYOUTS: Record<UiLayoutId, LayoutConfig> = {
  bg3: { ...base, actorCard: true, tacticalOrb: true, hotbarCells: 18 },
  diablo: { ...base, orbs: true, tacticalOrb: true, hotbarCells: 16 },
  webtoon: { ...base, portraitStyle: 'manhwa', canvas: { w: 1500, h: 860 } },
  pixel: { ...base, pixelate: true, canvas: { w: 1500, h: 860 } },
  tabletop: { ...base },
};

export function slotVisible(layout: UiLayoutId, slot: SlotName): boolean {
  return !LAYOUTS[layout].hidden.includes(slot);
}
