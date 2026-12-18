/**
 * `<GameUI>` — корень UI-кита (контракты §8): HUD поверх рендера скина. Раскладка — CSS grid-areas и переменные
 * темы (`theme/layouts/<id>.css`), слоты можно заменить через `overrides` (например, диалог-вебтун в S3).
 * Клавиатура: всё, что не обрабатывает UI (T, Esc по окнам, цифры в диалоге), уходит в `session.input.key`.
 */
import type { CostVM, GameSession, HoverInfoVM, UiIntent } from '@luprodo/game';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArtProvider, type PortraitStyle } from './art';
import { ArtIcon } from './components/Art';
import { type Toast, type UiApi, UiContext, useSessionTick } from './context';
import { DndContext, DndStore, useDragState } from './dnd/dnd';
import type { Command, GameEvent } from './gameTypes';
import { createT, type Lang, TContext, useT } from './i18n/useT';
import { LAYOUTS, slotVisible } from './layout/layouts';
import { CharacterSheet } from './slots/CharacterSheet';
import { CombatLog } from './slots/CombatLog';
import { DialogueView } from './slots/DialogueView';
import { EndScreen } from './slots/EndScreen';
import { FloatingText } from './slots/FloatingText';
import { Hotbar } from './slots/Hotbar';
import { HoverPreview } from './slots/HoverPreview';
import { InitiativeBar } from './slots/InitiativeBar';
import { Inventory } from './slots/Inventory';
import { LevelUpPreview } from './slots/LevelUpPreview';
import { MainMenu } from './slots/MainMenu';
import { PartyPanel } from './slots/PartyPanel';
import { PauseMenu } from './slots/PauseMenu';
import { ReactionPrompt } from './slots/ReactionPrompt';
import { ResourceBar } from './slots/ResourceBar';
import { RollView } from './slots/RollView';
import { Toasts } from './slots/Toasts';
import { TopBar } from './slots/TopBar';
import { TipStore } from './tooltip/store';
import { TooltipLayer } from './tooltip/TooltipLayer';
import { TipStoreContext } from './tooltip/useTip';
import {
  DEFAULT_SETTINGS,
  type HubCallbacks,
  type SlotName,
  type UiLayoutId,
  type UiOverrides,
  type UiSettings,
  type UiWindows,
  type WorldToScreen,
} from './types';
import './theme/fonts.css';
import './theme/base.css';
import './theme/layouts/bg3.css';
import './theme/layouts/diablo.css';
import './theme/layouts/webtoon.css';
import './theme/layouts/pixel.css';
import './theme/layouts/tabletop.css';

export const DEFAULT_SLOTS: UiOverrides = {
  TopBar,
  PartyPanel,
  InitiativeBar,
  ResourceBar,
  Hotbar,
  CombatLog,
  HoverPreview,
  FloatingText,
  DialogueView,
  RollView,
  ReactionPrompt,
  CharacterSheet,
  Inventory,
  EndScreen,
  LevelUpPreview,
  PauseMenu,
  MainMenu,
  Toasts,
  Tooltip: TooltipLayer,
};

export interface GameUIProps {
  session: GameSession;
  layout: UiLayoutId;
  overrides?: Partial<UiOverrides>;
  /** `Renderer.worldToScreen`: числа урона, знак хода под ногами, превью у цели. Без него — без привязки к миру. */
  worldToScreen?: WorldToScreen;
  /** База ассетов (`/assets`): арт — `<base>/art/index.json`. */
  assetsBase?: string;
  /** Начальные настройки (язык и т. п.); дальше UI хранит их сам и сообщает `hub.onSettingsChange`. */
  settings?: Partial<UiSettings>;
  hub?: HubCallbacks;
  /** Окна, открытые сразу (галерея, тесты). Окна контрольной точки приходят намерениями сессии. */
  initialWindows?: UiWindows;
  /** Слушать клавиатуру окна (по умолчанию да). */
  captureKeyboard?: boolean;
  /** Набор портретов; по умолчанию — из раскладки. */
  portraitStyle?: PortraitStyle;
  className?: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

function DragGhost(props: { root: HTMLElement | null; scale: number }) {
  const drag = useDragState();
  const t = useT();
  if (!drag || !props.root) return null;
  const r = props.root.getBoundingClientRect();
  return (
    <div
      className={`lp-dragghost rarity-${drag.item.rarity} ${drag.over ? (drag.canDrop ? 'is-ok' : 'is-bad') : ''}`}
      style={
        {
          left: (drag.x - r.left) / props.scale,
          top: (drag.y - r.top) / props.scale,
          '--rarity': `var(--rarity-${drag.item.rarity})`,
        } as CSSProperties
      }
    >
      <ArtIcon icon={drag.item.icon} kind={drag.item.kind} label={drag.item.label || t('ui.inv.title')} />
    </div>
  );
}

function reasonToast(reasons: { code: string; params?: Record<string, string | number> }[]): Toast['text'] {
  const r = reasons[0];
  return r
    ? { key: `rules.reason.${r.code}`, ...(r.params ? { params: r.params } : {}) }
    : { key: 'ui.toast.rejected' };
}

export function GameUI(props: GameUIProps) {
  const { session, layout } = props;
  const cfg = LAYOUTS[layout];
  const tick = useSessionTick(session);
  const [windows, setWindowsState] = useState<UiWindows>(props.initialWindows ?? {});
  const [settings, setSettingsState] = useState<UiSettings>({ ...DEFAULT_SETTINGS, ...props.settings });
  const [preview, setPreview] = useState<CostVM[] | null>(null);
  const [pinnedHover, setPinnedHover] = useState<HoverInfoVM | null>(null);
  const [focusRoll, setFocusRoll] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(() =>
    typeof window === 'undefined'
      ? { w: cfg.canvas.w, h: cfg.canvas.h }
      : { w: window.innerWidth, h: window.innerHeight },
  );
  const scale = clamp(Math.min(view.w / cfg.canvas.w, view.h / cfg.canvas.h) * settings.uiScale, 0.55, 2.4);

  const t = useMemo(
    () => createT(settings.lang, session.content.loc as Partial<Record<Lang, Record<string, string>>>),
    [settings.lang, session],
  );
  const tipStore = useMemo(() => new TipStore(), []);
  const dnd = useMemo(() => new DndStore(), []);
  useEffect(() => () => tipStore.dispose(), [tipStore]);

  const hubRef = useRef<HubCallbacks>(props.hub ?? {});
  hubRef.current = props.hub ?? {};
  const toastSeq = useRef(0);

  const setWindows = useCallback((fn: (w: UiWindows) => UiWindows) => setWindowsState(fn), []);
  const setSettings = useCallback((fn: (s: UiSettings) => UiSettings) => setSettingsState(fn), []);
  // Хаб узнаёт об изменении настроек после коммита (не из функции обновления состояния).
  const settingsSeen = useRef(settings);
  useEffect(() => {
    if (settingsSeen.current === settings) return;
    settingsSeen.current = settings;
    hubRef.current.onSettingsChange?.(settings);
  }, [settings]);
  const pushToast = useCallback((x: Omit<Toast, 'id' | 'at'>) => {
    setToasts((cur) => [...cur.slice(-5), { ...x, id: ++toastSeq.current, at: Date.now() }]);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((cur) => cur.filter((x) => x.id !== id)), []);
  const send = useCallback(
    (cmd: Command) => {
      const r = session.send(cmd);
      if (!r.ok) pushToast({ text: reasonToast(r.reasons), tone: 'warn' });
      return r.ok;
    },
    [session, pushToast],
  );

  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  const closeTop = useCallback((): boolean => {
    const w = windowsRef.current;
    const order: (keyof UiWindows)[] = ['levelUp', 'settings', 'inventory', 'sheet', 'logExpanded', 'pause'];
    const key = order.find((k) => !!w[k]);
    if (!key) return false;
    setWindowsState((cur) => ({ ...cur, [key]: undefined }));
    return true;
  }, []);

  // Размер корня → масштаб HUD.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setView({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Намерения контроллера ввода: окна, смена стиля, Esc, отказы.
  useEffect(
    () =>
      session.input.onIntent((i: UiIntent) => {
        switch (i.t) {
          case 'toggleCharacterSheet':
            return setWindowsState((w) => ({ ...w, sheet: w.sheet === i.actor ? undefined : i.actor }));
          case 'toggleInventory':
            return setWindowsState((w) => {
              const same =
                w.inventory?.owner === i.actor &&
                JSON.stringify(w.inventory?.container) === JSON.stringify(i.container);
              return {
                ...w,
                inventory: same ? undefined : { owner: i.actor, ...(i.container ? { container: i.container } : {}) },
              };
            });
          case 'nextSkin':
            return hubRef.current.onNextSkin?.();
          case 'closeTop':
            if (!closeTop()) setWindowsState((w) => ({ ...w, pause: true }));
            return;
          case 'rejected':
            return pushToast({ text: reasonToast(i.reasons), tone: 'warn' });
          default:
            return;
        }
      }),
    [session, closeTop, pushToast],
  );

  // События → тосты: повышение уровня, автоматическая реакция (UX-5: «Режим» открывает лист с переключателем).
  useEffect(
    () =>
      session.onEvents((events: GameEvent[]) => {
        const state = session.getState();
        for (const e of events) {
          if (e.t === 'levelUpAvailable') {
            const p = session.vm.portrait(e.who);
            if (p)
              pushToast({ text: { key: 'ui.toast.levelUp', params: { who: p.name, level: e.level } }, tone: 'good' });
          } else if (e.t === 'reactionUsed' && state.entities[e.who]?.reactionPolicy[e.reaction] === 'auto') {
            const p = session.vm.portrait(e.who);
            const def = session.content.reactions[e.reaction];
            if (p && def)
              pushToast({
                text: { key: 'ui.toast.autoReaction', params: { who: p.name, reaction: { key: def.name } } },
                tone: 'info',
                action: {
                  label: { key: 'ui.toast.changeMode' },
                  run: () => setWindowsState((w) => ({ ...w, sheet: e.who })),
                },
              });
          }
        }
      }),
    [session, pushToast],
  );

  const api: UiApi = {
    session,
    layout,
    tick,
    worldToScreen: props.worldToScreen,
    windows,
    setWindows,
    closeTop,
    settings,
    setSettings,
    hub: props.hub ?? {},
    preview,
    setPreview,
    pinnedHover,
    setPinnedHover,
    focusRoll,
    setFocusRoll,
    toasts,
    pushToast,
    dismissToast,
    scale,
    send,
  };
  const apiRef = useRef(api);
  apiRef.current = api;

  // Клавиатура.
  const capture = props.captureKeyboard !== false;
  useEffect(() => {
    if (!capture) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.defaultPrevented) return;
      const ui = apiRef.current;
      const code = e.code;
      const mods = { shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey };
      if (code === 'KeyT' && !e.repeat) {
        if (tipStore.pin()) return;
        if (ui.pinnedHover) ui.setPinnedHover(null);
        else {
          const h = session.vm.hoverInfo();
          if (h) ui.setPinnedHover(h);
        }
        return;
      }
      if (code === 'Escape') {
        e.preventDefault();
        if (tipStore.closeAll()) return;
        if (ui.pinnedHover) return ui.setPinnedHover(null);
        if (ui.focusRoll) return ui.setFocusRoll(null);
        if (ui.windows.mainMenu) return;
        if (ui.closeTop()) return;
        session.input.key('Escape', mods);
        return;
      }
      if (ui.windows.pause || ui.windows.mainMenu) return;
      const roll = session.vm.pendingRoll();
      if (roll) {
        if ((code === 'Space' || code === 'Enter') && roll.canContinue) {
          e.preventDefault();
          ui.send({ t: 'dialogueContinue' });
        }
        return;
      }
      const dlg = session.vm.dialogue();
      if (dlg) {
        const n = /^Digit([1-9])$/.exec(code);
        const opt = n ? dlg.options[Number(n[1]) - 1] : undefined;
        if (opt?.enabled) ui.send({ t: 'dialogueChoose', optionId: opt.id });
        else if ((code === 'Space' || code === 'Enter') && dlg.canContinue && dlg.options.length === 0) {
          e.preventDefault();
          ui.send({ t: 'dialogueContinue' });
        }
        return;
      }
      if (code === 'Space' || code === 'Tab' || code === 'F9') e.preventDefault();
      if (/^(Digit\d|Space|Tab|KeyC|KeyI|KeyG|F9)$/.test(code) && !e.repeat) session.input.key(code, mods);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [capture, session, tipStore]);

  const slot = (name: SlotName) => {
    if (!slotVisible(layout, name)) return null;
    const C = props.overrides?.[name] ?? DEFAULT_SLOTS[name];
    return <C session={session} layout={layout} slot={name} />;
  };

  const state = session.getState();
  const modal = !!(windows.pause || windows.mainMenu || windows.sheet || windows.inventory || windows.levelUp);
  const rootCls = [
    'lp-ui',
    `lp-ui--${layout}`,
    `mode-${state.mode}`,
    session.input.mode.kind === 'targeting' ? 'is-targeting' : '',
    modal ? 'has-modal' : '',
    settings.reducedMotion ? 'is-reduced-motion' : '',
    props.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <TContext.Provider value={t}>
      <ArtProvider
        base={props.assetsBase ?? '/assets'}
        style={props.portraitStyle ?? cfg.portraitStyle}
        pixelate={cfg.pixelate}
      >
        <UiContext.Provider value={api}>
          <TipStoreContext.Provider value={tipStore}>
            <DndContext.Provider value={dnd}>
              <div
                ref={rootRef}
                className={rootCls}
                data-layout={layout}
                lang={settings.lang}
                style={{ '--ui-scale': scale } as CSSProperties}
              >
                <div className="lp-hud">
                  <div className="lp-area lp-area--top">{slot('TopBar')}</div>
                  <div className="lp-area lp-area--party">{slot('PartyPanel')}</div>
                  <div className="lp-area lp-area--init">{slot('InitiativeBar')}</div>
                  <div className="lp-area lp-area--log">{slot('CombatLog')}</div>
                  <div className="lp-area lp-area--dock">
                    {slot('ResourceBar')}
                    {slot('Hotbar')}
                  </div>
                  <div className="lp-layer lp-layer--world">{slot('FloatingText')}</div>
                  <div className="lp-layer lp-layer--hover">{slot('HoverPreview')}</div>
                  <div className="lp-layer lp-layer--scene">
                    {slot('DialogueView')}
                    {slot('RollView')}
                    {slot('ReactionPrompt')}
                  </div>
                  <div className="lp-layer lp-layer--windows">
                    {slot('CharacterSheet')}
                    {slot('Inventory')}
                    {slot('LevelUpPreview')}
                  </div>
                  <div className="lp-layer lp-layer--end">{slot('EndScreen')}</div>
                  <div className="lp-layer lp-layer--menu">
                    {slot('PauseMenu')}
                    {slot('MainMenu')}
                  </div>
                  <div className="lp-layer lp-layer--toasts">{slot('Toasts')}</div>
                  <div className="lp-layer lp-layer--tips">{slot('Tooltip')}</div>
                  <DragGhost root={rootRef.current} scale={scale} />
                </div>
              </div>
            </DndContext.Provider>
          </TipStoreContext.Provider>
        </UiContext.Provider>
      </ArtProvider>
    </TContext.Provider>
  );
}
