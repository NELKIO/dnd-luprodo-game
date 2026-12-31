/**
 * Публичные типы UI-кита (контракты §8): раскладки, слоты, оверрайды скинов, окна и настройки.
 */
import type { ContainerRef, GameSession } from '@luprodo/game';
import type { ComponentType } from 'react';
import type { EntityId, HouseRules, Vec3 } from './gameTypes';
import type { Lang } from './i18n/useT';

/** Множитель скорости ходов и анимаций неписей (совпадает с `@luprodo/game` `NpcSpeedMultiplier`). */
export type NpcSpeedMultiplier = 1 | 1.5 | 2;

export const UI_LAYOUT_IDS = ['bg3', 'diablo', 'webtoon', 'pixel', 'tabletop'] as const;
export type UiLayoutId = (typeof UI_LAYOUT_IDS)[number];

/**
 * Слоты UI. Контракты §8 + два добавленных: `HoverPreview` (UX-2 «чек до оплаты» у курсора) и `MainMenu`
 * (главное меню — в брифе B1, но не в списке §8).
 */
export const SLOT_NAMES = [
  'TopBar',
  'PartyPanel',
  'InitiativeBar',
  'ResourceBar',
  'Hotbar',
  'CombatLog',
  'HoverPreview',
  'FloatingText',
  'DialogueView',
  'RollView',
  'ReactionPrompt',
  'CharacterSheet',
  'Inventory',
  'EndScreen',
  'LevelUpPreview',
  'PauseMenu',
  'MainMenu',
  'Toasts',
  'Tooltip',
] as const;
export type SlotName = (typeof SLOT_NAMES)[number];

/** Пропсы любого слота; остальное слот берёт хуками (`useUi`, `useT`, `useArt`). */
export interface SlotProps {
  session: GameSession;
  layout: UiLayoutId;
  slot: SlotName;
}

export type UiOverrides = Record<SlotName, ComponentType<SlotProps>>;

/** Проекция мировой точки на экран (`Renderer.worldToScreen`), CSS-пиксели окна. */
export type WorldToScreen = (p: Vec3) => { x: number; y: number; visible: boolean };

/** Открытые окна UI. */
export interface UiWindows {
  sheet?: EntityId;
  inventory?: { owner: EntityId; container?: ContainerRef };
  pause?: boolean;
  settings?: boolean;
  mainMenu?: boolean;
  levelUp?: EntityId;
  /** Экран итогов закрыт игроком (иначе показывается, пока `vm.endScreen()` не `null`). */
  endScreenDismissed?: boolean;
  logExpanded?: boolean;
  mobileParty?: boolean;
}

export interface UiSettings {
  lang: Lang;
  volume: { master: number; music: number; sfx: number };
  /** Independent of the master gain, shared with the host's audio controls. */
  muted?: boolean;
  /** Множитель масштаба HUD поверх автоподгонки под окно. */
  uiScale: number;
  /** Host-controlled NPC speed. Absent for profiles predating the unified settings. */
  speed?: NpcSpeedMultiplier;
  reducedMotion: boolean;
  confirmRisk?: boolean;
  confirmEndTurn?: boolean;
}

export const DEFAULT_SETTINGS: UiSettings = {
  lang: 'ru',
  volume: { master: 0.8, music: 0.6, sfx: 0.8 },
  uiScale: 1,
  reducedMotion: false,
  confirmRisk: true,
  confirmEndTurn: true,
};

/** Действия, которые UI не исполняет сам, а отдаёт хабу (`apps/web`). */
export interface HubCallbacks {
  onTurnFork?(): void;
  onChalkMark?(kind: 'go' | 'push' | 'danger' | 'ack' | null): void;
  chalkKind?: 'go' | 'push' | 'danger' | 'ack';
  chalkReady?: boolean;
  onShowChalk?(): void;
  chalkHidden?: boolean;
  onToggleChalk?(): void;
  /** F9 / «Сменить стиль». */
  onNextSkin?(): void;
  /** Текущая атмосфера (пресет) сцены — используется в кнопке нижней панели. */
  preset?: 'sakura' | 'twilight';
  /** Переключить атмосферу (если не задан, используется `onNextSkin`). */
  onTogglePreset?(): void;
  /** Множитель скорости ходов/анимаций ИИ (`1 | 1.5 | 2`). */
  npcSpeed?: NpcSpeedMultiplier;
  /** Переключить скорость ходов ИИ (`1 → 1.5 → 2 → 1`). */
  onCycleNpcSpeed?(): void;
  /** «Новая игра» в главном меню (с выбранными домашними правилами). */
  onNewGame?(houseRules: HouseRules): void;
  onMainMenu?(): void;
  battle?: { rematch?(): void; rematchBlocked?: string; lobby(): void; returnTo?: 'tower' | 'map-editor' | 'dm' };
  onSettingsChange?(s: UiSettings): void;
  /** F5 / «Быстрое сохранение» в меню паузы. */
  onQuickSave?(): void;
  /** F8 / «Загрузить сохранение» в меню паузы. */
  onQuickLoad?(): void;
  /** «Сохранения» в меню паузы — открыть окно управления слотами. */
  onOpenSaves?(): void;
  /** Доступно ли сохранение для быстрой загрузки (по умолчанию `true`, если передан `onQuickLoad`). */
  canQuickLoad?: boolean;
}
