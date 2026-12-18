/**
 * Общее состояние UI-кита: сессия и «тик» её изменений, окна, настройки, тосты, превью трат, фокус журнала.
 * UI читает только `session.vm`, `session.input`, `session.live`, `session.getState()` и пишет только через
 * `session.send` / `session.input` (Global Constraints).
 */
import type { CostVM, GameSession, HoverInfoVM, UiText } from '@luprodo/game';
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { Command } from './gameTypes';
import type { HubCallbacks, UiLayoutId, UiSettings, UiWindows, WorldToScreen } from './types';

export interface Toast {
  id: number;
  text: UiText;
  tone: 'info' | 'warn' | 'good';
  /** Кнопка действия в тосте («Режим» у авто-реакции). */
  action?: { label: UiText; run(): void };
  at: number;
}

export interface UiApi {
  session: GameSession;
  layout: UiLayoutId;
  /** Меняется при любом изменении состояния, ввода или подачи. */
  tick: number;
  worldToScreen: WorldToScreen | undefined;
  windows: UiWindows;
  setWindows(fn: (w: UiWindows) => UiWindows): void;
  /** Esc: закрыть верхнее окно; `false` — закрывать нечего. */
  closeTop(): boolean;
  settings: UiSettings;
  setSettings(fn: (s: UiSettings) => UiSettings): void;
  hub: HubCallbacks;
  /** Траты, которые сейчас подсвечены (наведение на кнопку хотбара). */
  preview: CostVM[] | null;
  setPreview(c: CostVM[] | null): void;
  /** Закреплённое превью наведения (T). */
  pinnedHover: HoverInfoVM | null;
  setPinnedHover(h: HoverInfoVM | null): void;
  /** Бросок, на который смотрит игрок («кость с историей»: число урона → строка журнала). */
  focusRoll: string | null;
  setFocusRoll(id: string | null): void;
  toasts: Toast[];
  pushToast(t: Omit<Toast, 'id' | 'at'>): void;
  dismissToast(id: number): void;
  /** Итоговый масштаб HUD (подгонка под окно × настройка). */
  scale: number;
  /** Отправить команду; отказ — тостом с причинами. */
  send(cmd: Command): boolean;
}

export const UiContext = createContext<UiApi | null>(null);

export function useUi(): UiApi {
  const ui = useContext(UiContext);
  if (!ui) throw new Error('ui.noProvider: компонент UI вне <GameUI>');
  return ui;
}

/** Счётчик изменений сессии: состояние, события, ввод, очередь подачи. */
export function useSessionTick(session: GameSession): number {
  const store = useMemo(() => {
    let tick = 0;
    return {
      subscribe(fn: () => void) {
        const bump = () => {
          tick += 1;
          fn();
        };
        const offs = [
          session.subscribe(bump),
          session.onEvents(bump),
          session.input.subscribe(bump),
          session.presentation.subscribe(bump),
        ];
        return () => {
          for (const off of offs) off();
        };
      },
      get: () => tick,
    };
  }, [session]);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** Текущий персонаж игрока (в бою — чей ход, если свой; иначе первый выбранный). */
export function useActor(): string | undefined {
  const { session } = useUi();
  return session.input.actor ?? session.vm.party().members[0]?.id;
}
