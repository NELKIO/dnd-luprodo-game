/**
 * Общий контекст UI-кита. `useUi()` отдаёт только стабильное: сессию, раскладку, хранилища и действия — его смена
 * не перерисовывает слоты. Данные слоты берут точечными подписками:
 * - `useSessionValue((vm, session) => …)` — выборка из сессии; перерисовка, только если выборка изменилась
 *   (глубокое сравнение), VM считается один раз на версию сессии;
 * - `useUiState(s => …)` и обёртки `useWindows`, `useSettings`, … — локальное состояние UI.
 * UI читает только `session.vm`, `session.input`, `session.live`, `session.getState()` и пишет только через
 * `session.send` / `session.input` (Global Constraints).
 */
import type { CostVM, GameSession, HoverInfoVM } from '@luprodo/game';
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { Command } from './gameTypes';
import type { CutInDirector } from './slots/cutIn';
import { deepEqual, SelectCache, type SessionTicker, type Toast, type UiLocal, type UiStore } from './store';
import type { HubCallbacks, NpcSpeedMultiplier, UiLayoutId, UiSettings, UiWindows, WorldToScreen } from './types';

export type { Toast, UiLocal } from './store';

/** Стабильная часть UI: не меняется от тика к тику. */
export interface UiApi {
  mobile: boolean;
  /** False while a host dialog owns input, including capture-phase shortcuts. */
  captureKeyboard?: boolean;
  session: GameSession;
  layout: UiLayoutId;
  worldToScreen: WorldToScreen | undefined;
  onRenderedFrame?: (listener: () => void) => () => void;
  hub: HubCallbacks;
  /** Текущая атмосфера сцены (`sakura` / `twilight`). */
  preset: 'sakura' | 'twilight';
  /** Переключение атмосферы сцены. */
  onTogglePreset?: () => void;
  /** Множитель скорости ходов/анимаций неписей (`1 | 1.5 | 2`). */
  npcSpeed?: NpcSpeedMultiplier;
  /** Циклическое переключение скорости неписей (`1 → 1.5 → 2 → 1`). */
  onCycleNpcSpeed?: () => void;
  /** Локальное состояние UI (окна, настройки, превью, тосты, масштаб). */
  store: UiStore;
  /** Версия сессии и VM с кэшем на версию. */
  ticker: SessionTicker;
  /** Общий режиссёр аниме-врезок (EndScreen ждёт окончания добивающей врезки перед показом). */
  cutInDirector?: CutInDirector;
  setWindows(fn: (w: UiWindows) => UiWindows): void;
  /** Esc: закрыть верхнее окно; `false` — закрывать нечего. */
  closeTop(): boolean;
  setSettings(fn: (s: UiSettings) => UiSettings): void;
  setPreview(c: CostVM[] | null): void;
  setPinnedHover(h: HoverInfoVM | null): void;
  setFocusRoll(id: string | null): void;
  pushToast(t: Omit<Toast, 'id' | 'at'>): void;
  dismissToast(id: number): void;
  /** Отправить команду; отказ — тостом с причинами. */
  send(cmd: Command): boolean;
}

export const UiContext = createContext<UiApi | null>(null);

export function useUi(): UiApi {
  const ui = useContext(UiContext);
  if (!ui) throw new Error('ui.noProvider: компонент UI вне <GameUI>');
  return ui;
}

/** Выборка из локального состояния UI; селектор должен возвращать уже существующие значения (поля). */
export function useUiState<T>(select: (s: UiLocal) => T): T {
  const { store } = useUi();
  const get = () => select(store.get());
  return useSyncExternalStore(store.subscribe, get, get);
}

export const useWindows = (): UiWindows => useUiState((s) => s.windows);
export const useSettings = (): UiSettings => useUiState((s) => s.settings);
export const usePreview = (): CostVM[] | null => {
  const { store } = useUi();
  return useSyncExternalStore(store.subscribePreview, store.getPreview, store.getPreview);
};
export const usePinnedHover = (): HoverInfoVM | null => useUiState((s) => s.pinnedHover);
export const useFocusRoll = (): string | null => useUiState((s) => s.focusRoll);
export const useToasts = (): Toast[] => useUiState((s) => s.toasts);
export const useScale = (): number => useUiState((s) => s.scale);

/** Выборка из сессии через тикер. В deps передаются все захваченные селектором props и локальные значения. */
export function useTickerValue<T>(
  ticker: SessionTicker,
  select: (vm: GameSession['vm'], session: GameSession) => T,
  eq: (a: T, b: T) => boolean = deepEqual,
  scope: 'all' | 'hud' | 'state' = 'all',
  deps?: readonly unknown[],
): T {
  // Versions are local to one ticker/stream. Keep the closure local to this render,
  // but use its captured values (not its identity) as the snapshot key.
  // biome-ignore lint/correctness/useExhaustiveDependencies: independent cache per version stream
  const cache = useMemo(() => new SelectCache<T>(), [ticker, scope]);
  const thunk = () => select(ticker.vm, ticker.session);
  const get = () =>
    cache.read(
      scope === 'all' ? ticker.version : scope === 'hud' ? ticker.hudVersion : ticker.stateVersion,
      thunk,
      eq,
      deps,
    );
  const subscribe = scope === 'all' ? ticker.subscribe : scope === 'hud' ? ticker.subscribeHud : ticker.subscribeState;
  return useSyncExternalStore(subscribe, get, get);
}

/**
 * Выборка из сессии: `(vm, session) => …`. Слот перерисовывается, только когда результат изменился по `eq`
 * (по умолчанию — глубокое сравнение). `vm` кэширует каждую view-модель на версию сессии.
 */
export function useSessionValue<T>(
  select: (vm: GameSession['vm'], session: GameSession) => T,
  eq?: (a: T, b: T) => boolean,
  deps?: readonly unknown[],
): T {
  const { ticker } = useUi();
  return useTickerValue(ticker, select, eq, 'all', deps);
}

/**
 * Выборка из сессии только при изменении состояния/событий/подачи (игнорирует `input` / `pointermove`).
 */
export function useSessionStateValue<T>(
  select: (vm: GameSession['vm'], session: GameSession) => T,
  eq: (a: T, b: T) => boolean = deepEqual,
  deps?: readonly unknown[],
): T {
  const { ticker } = useUi();
  return useTickerValue(ticker, select, eq, 'state', deps);
}

/** State and controls (selection, inspection, targeting), but not world hover. */
export function useHudValue<T>(
  select: (vm: GameSession['vm'], session: GameSession) => T,
  eq?: (a: T, b: T) => boolean,
  deps?: readonly unknown[],
): T {
  return useTickerValue(useUi().ticker, select, eq, 'hud', deps);
}

/** Текущий персонаж игрока (в бою — чей ход, если свой; иначе первый выбранный). */
export function useActor(): string | undefined {
  return useHudValue((vm, s) => s.input.actor ?? vm.party().members[0]?.id);
}
