/**
 * `@luprodo/ui` — тематизируемый UI-кит (контракты §8): `<GameUI>`, слоты, пять раскладок, CSS-переменные тем.
 */

export { DEFAULT_SLOTS, GameUI, type GameUIProps, type SlotRenderPhase } from './App';
export { type ReactionPromptVM, reactionPromptVM } from './adapters/reaction';
export { damageRollLinks, shortRollId } from './adapters/rolls';
export { type Art, ArtProvider, createArt, type PortraitStyle, parseArtIndex, useArt } from './art';
export { ArtIcon, PortraitImg } from './components/Art';
export { Btn, HpBar, TurnBadge, Window } from './components/Bits';
export { Glyph, type GlyphName } from './components/Glyph';
export { useModalFocus } from './components/useModalFocus';
export {
  type Toast,
  type UiApi,
  UiContext,
  type UiLocal,
  useActor,
  useFocusRoll,
  usePinnedHover,
  usePreview,
  useScale,
  useSessionStateValue,
  useSessionValue,
  useSettings,
  useToasts,
  useUi,
  useUiState,
  useWindows,
} from './context';
export { DndStore, type DragItem } from './dnd/dnd';
export { createT, LANGS, type Lang, roman, TContext, type Translate, UI_STRINGS, useT } from './i18n/useT';
export { handleGameKey, isTypingTarget, isWorldTarget, nextTrapIndex } from './keyboard';
export { LAYOUTS, type LayoutConfig } from './layout/layouts';
export { readUiSettings, saveUiSettings } from './preferences';
export { CharacterSheet } from './slots/CharacterSheet';
export { CombatBanner, CombatBannerCard, type CombatBannerProps } from './slots/CombatBannerOverlay';
export { CombatLog, RollDetail } from './slots/CombatLog';
export { CutInBanner, CutInOverlay, type CutInOverlayProps } from './slots/CutInOverlay';
export {
  attacksPerActionEstimate,
  type BannerTracker,
  CombatBannerDirector,
  type CombatBannerItem,
  type CombatBannerTone,
  createBannerTracker,
  extractCombatBanners,
  resetBannerTracker,
} from './slots/combatBanner';
export {
  CUTIN_ACCENT,
  CUTIN_COOLDOWN_MS,
  CUTIN_DURATION_MS,
  CUTIN_MAX_QUEUE,
  CUTIN_PRIORITY,
  CUTIN_TIMING,
  type CutInAccent,
  CutInDirector,
  type CutInDirectorOptions,
  type CutInItem,
  type CutInKind,
  type CutInOptions,
  type CutInVoice,
  type CutInVoiceRegistry,
  type CutInVoiceSet,
  extractCutIns,
} from './slots/cutIn';
export { DialogueBody, DialogueView } from './slots/DialogueView';
export { EndScreen } from './slots/EndScreen';
export { FLOAT_LIFETIME_MS, FLOAT_MISS_LIFETIME_MS, FloatingText, floatsFromEvents } from './slots/FloatingText';
export { Hotbar, nextNpcSpeed, stackHotbarSlots } from './slots/Hotbar';
export { HoverPreview } from './slots/HoverPreview';
export { IllustratedDialogueBody, IllustratedDialogueView } from './slots/IllustratedDialogueView';
export { InitiativeBar } from './slots/InitiativeBar';
export { commandsForDrop, Inventory } from './slots/Inventory';
export {
  type Bilingual,
  buildIllustratedStoryboard,
  collectDialogueLines,
  type DialogueLineEntry,
  formatCheckLabel,
  formatOptionText,
  type IllustratedBubble,
  type IllustratedPanel,
  type IllustratedStoryboard,
  PANEL_ART_KEYS,
  type PanelArtKey,
  pickLang,
  resolvePanelUrl,
} from './slots/illustratedDialogue';
export { LevelUpPreview } from './slots/LevelUpPreview';
export { MainMenu } from './slots/MainMenu';
export { PartyPanel } from './slots/PartyPanel';
export { PauseMenu, SettingsPanel } from './slots/PauseMenu';
export { ReactionPrompt } from './slots/ReactionPrompt';
export { ResourceBar, TacticalOrb } from './slots/ResourceBar';
export { D20, RollView } from './slots/RollView';
export { Toasts } from './slots/Toasts';
export { TopBar } from './slots/TopBar';
export { deepEqual, SessionTicker, UiStore } from './store';
export { Keyword, Nodes, Txt } from './tooltip/RichText';
export { TipStore } from './tooltip/store';
export { TooltipCard, TooltipLayer } from './tooltip/TooltipLayer';
export { useTip } from './tooltip/useTip';
export {
  DEFAULT_SETTINGS,
  type HubCallbacks,
  type NpcSpeedMultiplier,
  SLOT_NAMES,
  type SlotName,
  type SlotProps,
  UI_LAYOUT_IDS,
  type UiLayoutId,
  type UiOverrides,
  type UiSettings,
  type UiWindows,
  type WorldToScreen,
} from './types';
export {
  applyVisualStyle,
  currentVisualStyle,
  readVisualStyle,
  subscribeVisualStyle,
  type VisualStyleId,
  VisualStylePicker,
} from './visualStyle';
