/**
 * `<GameUI>` — корень UI-кита (контракты §8): HUD поверх рендера скина. Раскладка — CSS grid-areas и переменные
 * темы (`theme/layouts/<id>.css`), слоты можно заменить через `overrides`.
 * Перерисовка точечная: корень не подписан на тики сессии, каждый слот — `memo`-хост со своими подписками
 * (`useSessionValue`, `useUiState`), контекст `useUi()` стабилен. Клавиатура — `keyboard.ts`.
 */
import type { CostVM, GameSession, UiIntent } from '@luprodo/game';
import {
  type ComponentType,
  type CSSProperties,
  memo,
  Profiler,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { ArtProvider, type PortraitStyle } from './art';
import { hasBlockingChoice, installCombatSafety } from './combatSafety';
import { ArtIcon } from './components/Art';
import { type UiApi, UiContext, useScale, useTickerValue } from './context';
import { DndContext, DndStore, useDragState } from './dnd/dnd';
import type { Command, GameEvent } from './gameTypes';
import { createT, type Lang, TContext, useT } from './i18n/useT';
import { handleGameKey, handleGameKeyUp, hasModal, isWorldTarget, lockCamera, setVisionOverlay } from './keyboard';
import { LAYOUTS, type LayoutConfig, slotVisible } from './layout/layouts';
import { readUiSettings, saveUiSettings } from './preferences';
import { BanterOverlay } from './slots/BanterOverlay';
import { CampPanel } from './slots/CampPanel';
import { CharacterSheet } from './slots/CharacterSheet';
import { CombatBanner } from './slots/CombatBannerOverlay';
import { CombatLog } from './slots/CombatLog';
import { CutInOverlay } from './slots/CutInOverlay';
import { CutInDirector, type CutInMode, type CutInVoiceRegistry } from './slots/cutIn';
import { DialogueView } from './slots/DialogueView';
import { EndScreen } from './slots/EndScreen';
import { FieldHud } from './slots/FieldHud';
import { FloatingText } from './slots/FloatingText';
import { EndTurnBanner, Hotbar } from './slots/Hotbar';
import { HoverPreview } from './slots/HoverPreview';
import { IllustratedDialogueView } from './slots/IllustratedDialogueView';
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
import { TurnForkPanel } from './slots/TurnForkPanel';
import { SessionTicker, type Toast, UiStore } from './store';
import { TipStore } from './tooltip/store';
import { TooltipLayer } from './tooltip/TooltipLayer';
import { TipStoreContext } from './tooltip/useTip';
import type {
  HubCallbacks,
  NpcSpeedMultiplier,
  SlotName,
  SlotProps,
  UiLayoutId,
  UiOverrides,
  UiSettings,
  UiWindows,
  WorldToScreen,
} from './types';
import { useVisualStyle } from './visualStyle';
import './theme/fonts.css';
import './theme/base.css';
import './theme/layouts/bg3.css';
import './theme/layouts/diablo.css';
import './theme/layouts/webtoon.css';
import './theme/layouts/pixel.css';
import './theme/layouts/tabletop.css';
import './theme/hotbar.css';
import './theme/mobile.css';
import './theme/mobileOverlays.css';
import './theme/styles.css';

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

/** Фаза коммита поддерева слота (React Profiler). */
export type SlotRenderPhase = 'mount' | 'update' | 'nested-update';

export interface GameUIProps {
  session: GameSession;
  layout: UiLayoutId;
  overrides?: Partial<UiOverrides>;
  /** По умолчанию — классический диалог. Явный `overrides.DialogueView` имеет приоритет. */
  dialogueMode?: 'classic' | 'illustrated';
  /** `Renderer.worldToScreen`: числа урона, знак хода под ногами, превью у цели. Без него — без привязки к миру. */
  worldToScreen?: WorldToScreen;
  onRenderedFrame?: (listener: () => void) => () => void;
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
  /** Цветовая гармония со сценой (`sakura` — дневной двор академии, `twilight` — лунные сумерки). */
  preset?: 'sakura' | 'twilight' | (string & {});
  /** Переключение атмосферы сцены (альтернатива `hub.onTogglePreset` / `hub.onNextSkin`). */
  onTogglePreset?(): void;
  /** Множитель скорости ходов ИИ (`1 | 1.5 | 2`). */
  npcSpeed?: NpcSpeedMultiplier;
  /** Переключение скорости ходов ИИ (`1 → 1.5 → 2 → 1`). */
  onCycleNpcSpeed?(): void;
  /** Аниме-врезки в бою (крит, заклинание, реакция, добивание — D18). По умолчанию включены. */
  cutIns?: boolean | CutInMode;
  /** Optional replacements. null disables an extension without unmounting the game. */
  hudSlots?: Partial<
    Record<'FieldHud' | 'CampPanel' | 'BanterOverlay', ComponentType<{ session: GameSession; blocked: boolean }> | null>
  >;
  /** Личные реплики героев во врезках (по `templateId` / `modelKey`). */
  cutInVoices?: CutInVoiceRegistry;
  className?: string;
  /**
   * Отладка производительности: вызывается при каждом коммите поддерева слота (React Profiler; работает в
   * dev-сборке React). Счётчик в оверлее или e2e проверяет, что лишние слоты не перерисовываются.
   */
  onSlotRender?: (slot: SlotName, phase: SlotRenderPhase) => void;
}

const DefaultField = memo(FieldHud);
const DefaultBanter = memo(BanterOverlay);
const EMPTY_HUB: HubCallbacks = {};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export function fitScale(view: { w: number; h: number }, cfg: LayoutConfig, uiScale: number) {
  const baseFit = Math.min(1, view.w / cfg.canvas.w, view.h / cfg.canvas.h);
  return clamp(baseFit * uiScale, 0.55, 1.45);
}

/** Хост слота: `memo` с неизменными пропсами — перерисовка корня не доходит до слотов. */
const SlotHost = memo(function SlotHost(props: {
  C: ComponentType<SlotProps>;
  session: GameSession;
  layout: UiLayoutId;
  name: SlotName;
  onRender: GameUIProps['onSlotRender'];
}) {
  const { C, name, onRender } = props;
  const el = <C session={props.session} layout={props.layout} slot={name} />;
  if (!onRender) return el;
  return (
    <Profiler id={name} onRender={(_, phase) => onRender(name, phase)}>
      {el}
    </Profiler>
  );
});

const DragGhost = memo(function DragGhost(props: { root: RefObject<HTMLDivElement | null> }) {
  const drag = useDragState();
  const scale = useScale();
  const t = useT();
  const root = props.root.current;
  if (!drag || !root) return null;
  const r = root.getBoundingClientRect();
  return (
    <div
      className={`lp-dragghost rarity-${drag.item.rarity} ${drag.over ? (drag.canDrop ? 'is-ok' : 'is-bad') : ''}`}
      style={
        {
          left: (drag.x - r.left) / scale,
          top: (drag.y - r.top) / scale,
          '--rarity': `var(--rarity-${drag.item.rarity})`,
        } as CSSProperties
      }
    >
      <ArtIcon icon={drag.item.icon} kind={drag.item.kind} label={drag.item.label || t('ui.inv.title')} />
    </div>
  );
});

function reasonToast(reasons: { code: string; params?: Record<string, string | number> }[]): Toast['text'] {
  const r = reasons[0];
  return r
    ? { key: `rules.reason.${r.code}`, ...(r.params ? { params: r.params } : {}) }
    : { key: 'ui.toast.rejected' };
}

const CLOSE_ORDER: (keyof UiWindows)[] = [
  'settings',
  'pause',
  'levelUp',
  'inventory',
  'sheet',
  'logExpanded',
  'mobileParty',
];

export function GameUI(props: GameUIProps) {
  const { session, layout } = props;
  const cfg = LAYOUTS[layout];
  const visualStyle = useVisualStyle();
  const rootRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // Position the targeting controls above the actual dock, including extra rows and wrapped resources.
  useLayoutEffect(() => {
    const dock = dockRef.current;
    const hud = dock?.closest<HTMLElement>('.lp-hud');
    if (!dock || !hud || typeof ResizeObserver === 'undefined') return;
    const position = () => {
      hud.style.setProperty('--ui-targeting-bottom', `${hud.offsetHeight - dock.offsetTop + 8}px`);
    };
    const observer = new ResizeObserver(position);
    observer.observe(dock, { box: 'border-box' });
    observer.observe(hud);
    position();
    return () => observer.disconnect();
  }, []);
  const [view, setView] = useState(() =>
    typeof window === 'undefined'
      ? { w: cfg.canvas.w, h: cfg.canvas.h }
      : { w: window.innerWidth, h: window.innerHeight },
  );
  const mobile = view.w <= 1100 || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  const [store] = useState(() => {
    const settings = { ...readUiSettings(), ...props.settings };
    return new UiStore({
      windows: props.initialWindows ?? {},
      settings,
      preview: null,
      pinnedHover: null,
      focusRoll: null,
      toasts: [],
      scale: mobile ? 1 : fitScale(view, cfg, settings.uiScale),
    });
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new session must not inherit a shot or its timer.
  const cutInDirector = useMemo(() => new CutInDirector(), [session]);
  const [cutInPreference, setCutInPreference] = useState<CutInMode>(() => {
    try {
      if (typeof window === 'undefined') return 'full';
      const saved = window.localStorage.getItem('lp.cutIns');
      if (saved === 'key' || saved === 'off') return saved;
    } catch {
      /* Storage is optional. */
    }
    return 'full';
  });
  const cutInMode = props.cutIns === false ? 'off' : typeof props.cutIns === 'string' ? props.cutIns : cutInPreference;
  const ticker = useMemo(() => new SessionTicker(session), [session]);
  const tipStore = useMemo(() => new TipStore(), []);
  const dnd = useMemo(() => new DndStore(), []);
  useEffect(() => () => tipStore.dispose(), [tipStore]);
  useEffect(() => () => cutInDirector.dispose(), [cutInDirector]);

  // Корень подписан только на то, что меняет его разметку: настройки, «есть модальное окно», режим, таргетинг.
  const settings = useSyncExternalStore(
    store.subscribe,
    () => store.get().settings,
    () => store.get().settings,
  );
  const [motionQuery] = useState(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'));
  const systemReduce = useSyncExternalStore(
    useCallback(
      (update) => {
        motionQuery?.addEventListener?.('change', update);
        return () => motionQuery?.removeEventListener?.('change', update);
      },
      [motionQuery],
    ),
    () => !!motionQuery?.matches,
    () => false,
  );
  const reducedMotion = settings.reducedMotion || systemReduce;
  // The host outlives its renderer mounts. A replacement skin reads the current flag on its first frame.
  useLayoutEffect(() => {
    const host = rootRef.current?.closest('[data-game]') ?? rootRef.current?.parentElement;
    host?.toggleAttribute('data-lp-reduced-motion', reducedMotion);
    return () => host?.removeAttribute('data-lp-reduced-motion');
  }, [reducedMotion]);
  const modal = useSyncExternalStore(
    store.subscribe,
    () => hasModal(store.get().windows),
    () => hasModal(store.get().windows),
  );
  const { mode, cinematic, targeting, reaction, comparing, pinScope } = useTickerValue(
    ticker,
    (vm, s) => {
      const st = s.getState();
      const reaction = !!st.pendingReaction;
      const actor = s.input.actor ?? '';
      return {
        mode: st.mode,
        cinematic: !!vm.dialogue() || !!vm.pendingRoll(),
        targeting: s.input.mode.kind === 'targeting',
        reaction,
        comparing: !!s.turnFork?.comparison,
        pinScope: `${st.mode}|${s.input.mode.kind}|${actor}|${st.combat?.round ?? 0}|${st.combat?.turn.actorId ?? ''}|${reaction}`,
      };
    },
    undefined,
    'hud',
  );
  const choosing = useSyncExternalStore(
    store.subscribe,
    () => hasBlockingChoice(store.get()),
    () => false,
  );
  const endDismissed = useSyncExternalStore(
    store.subscribe,
    () => !!store.get().windows.endScreenDismissed,
    () => !!store.get().windows.endScreenDismissed,
  );
  const hudInert = cinematic || mode === 'dialogue' || (mode === 'ended' && !endDismissed);
  const decision = modal || cinematic || reaction || choosing || mode === 'dialogue' || comparing;
  const cameraLocked = decision || hudInert || props.captureKeyboard === false;
  const accelerated = (props.npcSpeed ?? 1) > 1;
  const hudBusy = decision || targeting;
  const blockStroke = useCallback(() => {
    const ui = store.get();
    return accelerated || hasModal(ui.windows) || hasBlockingChoice(ui) || !!session.vm.pendingRoll();
  }, [store, session, accelerated]);
  const strokeActive = useSyncExternalStore(cutInDirector.subscribe, cutInDirector.get, cutInDirector.get);
  const {
    FieldHud: Field = DefaultField,
    CampPanel: Camp = CampPanel,
    BanterOverlay: Banter = DefaultBanter,
  } = props.hudSlots ?? {};
  const presenting = useSyncExternalStore(
    useCallback((fn) => session.presentation.subscribe(fn), [session]),
    () => !session.presentation.isIdle(),
    () => false,
  );
  useLayoutEffect(() => {
    const host = rootRef.current?.closest('[data-game]') ?? rootRef.current?.parentElement;
    host?.toggleAttribute('data-lp-block-beat', hudBusy || accelerated || cutInMode === 'off');
    if (hudBusy || accelerated) cutInDirector.reset();
    return () => host?.removeAttribute('data-lp-block-beat');
  }, [hudBusy, accelerated, cutInMode, cutInDirector]);

  // A state commit invalidates the pinned forecast, not the entire HUD. Input
  // and presentation notifications alone must not unpin it.
  useEffect(
    () =>
      session.subscribe(() => {
        if (!store.get().pinnedHover) return;
        store.update((s) => ({ ...s, pinnedHover: null }));
      }),
    [session, store],
  );
  const pinKey = `${pinScope}|${modal ? 1 : 0}`;
  const prevPinKey = useRef(pinKey);
  useEffect(() => {
    if (prevPinKey.current === pinKey) return;
    prevPinKey.current = pinKey;
    store.update((s) => (s.pinnedHover ? { ...s, pinnedHover: null } : s));
  }, [store, pinKey]);

  const scale = mobile ? 1 : fitScale(view, cfg, settings.uiScale);
  useEffect(() => store.update((s) => (s.scale === scale ? s : { ...s, scale })), [store, scale]);

  const t = useMemo(
    () => createT(settings.lang, session.content.loc as Partial<Record<Lang, Record<string, string>>>),
    [settings.lang, session],
  );

  const hubRef = useRef<HubCallbacks>(props.hub ?? EMPTY_HUB);
  hubRef.current = props.hub ?? EMPTY_HUB;
  const toastSeq = useRef(0);

  const setWindows = useCallback(
    (fn: (w: UiWindows) => UiWindows) => store.update((s) => ({ ...s, windows: fn(s.windows) })),
    [store],
  );
  // Хаб узнаёт о новых настройках из обработчика события, не из функции обновления состояния React.
  const setSettings = useCallback(
    (fn: (s: UiSettings) => UiSettings) => {
      const prev = store.get().settings;
      const next = fn(prev);
      if (next === prev) return;
      store.update((s) => ({ ...s, settings: next }));
      const { speed: _hostSpeed, ...preferences } = next;
      saveUiSettings(preferences);
      hubRef.current.onSettingsChange?.(next);
    },
    [store],
  );
  const pushToast = useCallback(
    (x: Omit<Toast, 'id' | 'at'>) => {
      toastSeq.current += 1;
      const toast: Toast = { ...x, id: toastSeq.current, at: Date.now() };
      const text = t(toast.text);
      store.update((s) => {
        const remaining = s.toasts.filter((item) => t(item.text) !== text);
        return { ...s, toasts: [...remaining.slice(-5), toast] };
      });
    },
    [store, t],
  );
  const dismissToast = useCallback(
    (id: number) => store.update((s) => ({ ...s, toasts: s.toasts.filter((x) => x.id !== id) })),
    [store],
  );
  const send = useCallback(
    (cmd: Command) => {
      const r = session.send(cmd);
      if (!r.ok) pushToast({ text: reasonToast(r.reasons), tone: 'warn' });
      return r.ok;
    },
    [session, pushToast],
  );
  const closeTop = useCallback((): boolean => {
    const key = CLOSE_ORDER.find((k) => !!store.get().windows[k]);
    if (!key) return false;
    store.update((s) => ({ ...s, windows: { ...s.windows, [key]: undefined } }));
    return true;
  }, [store]);

  const setPreview = useCallback((preview: CostVM[] | null) => store.setPreview(preview), [store]);
  const effectivePreset: 'sakura' | 'twilight' =
    (props.preset ?? props.hub?.preset) === 'twilight' ? 'twilight' : 'sakura';
  const effectiveTogglePreset = props.onTogglePreset ?? props.hub?.onTogglePreset ?? props.hub?.onNextSkin;
  const effectiveNpcSpeed = props.npcSpeed ?? props.hub?.npcSpeed;
  const effectiveCycleNpcSpeed = props.onCycleNpcSpeed ?? props.hub?.onCycleNpcSpeed;
  const api = useMemo<UiApi>(
    () => ({
      mobile,
      captureKeyboard: props.captureKeyboard,
      session,
      layout,
      worldToScreen: props.worldToScreen,
      onRenderedFrame: props.onRenderedFrame,
      hub: props.hub ?? EMPTY_HUB,
      preset: effectivePreset,
      ...(effectiveTogglePreset ? { onTogglePreset: effectiveTogglePreset } : {}),
      ...(effectiveNpcSpeed !== undefined ? { npcSpeed: effectiveNpcSpeed } : {}),
      ...(effectiveCycleNpcSpeed ? { onCycleNpcSpeed: effectiveCycleNpcSpeed } : {}),
      store,
      ticker,
      cutInDirector,
      setWindows,
      closeTop,
      setSettings,
      setPreview,
      setPinnedHover: (pinnedHover) => store.update((s) => ({ ...s, pinnedHover })),
      setFocusRoll: (focusRoll) => store.update((s) => ({ ...s, focusRoll })),
      pushToast,
      dismissToast,
      send,
    }),
    [
      mobile,
      props.captureKeyboard,
      session,
      layout,
      props.worldToScreen,
      props.onRenderedFrame,
      props.hub,
      effectivePreset,
      effectiveTogglePreset,
      effectiveNpcSpeed,
      effectiveCycleNpcSpeed,
      store,
      ticker,
      cutInDirector,
      setWindows,
      closeTop,
      setSettings,
      setPreview,
      pushToast,
      dismissToast,
      send,
    ],
  );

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
            return setWindows((w) => ({
              ...w,
              sheet: i.open ? i.actor : w.sheet === i.actor ? undefined : i.actor,
            }));
          case 'toggleInventory':
            return setWindows((w) => {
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
            if (!closeTop()) setWindows((w) => ({ ...w, pause: true }));
            return;
          case 'rejected':
            return pushToast({ text: reasonToast(i.reasons), tone: 'warn' });
          default:
            return;
        }
      }),
    [session, closeTop, pushToast, setWindows],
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
                  run: () => setWindows((w) => ({ ...w, sheet: e.who })),
                },
              });
          } else if (
            e.t === 'item' &&
            (e.op === 'transferred' || e.op === 'gained') &&
            state.mode === 'exploration' &&
            state.party.members.includes(e.who) &&
            state.items[e.itemId]?.defId === 'trialSeal'
          ) {
            pushToast({ text: { key: 'ui.toast.trialSeal' }, tone: 'good' });
          } else if (
            e.t === 'item' &&
            (e.op === 'transferred' || e.op === 'gained') &&
            state.mode === 'exploration' &&
            state.party.members.includes(e.who) &&
            state.items[e.itemId]?.defId === 'caravanManifest'
          ) {
            pushToast({ text: { key: 'ui.toast.caravanManifest' }, tone: 'good' });
          }
        }
      }),
    [session, pushToast, setWindows],
  );

  // Сброс устаревшего превью движения/наведения при уходе с холста, наведении на HUD или вращении/зуме камеры.
  useEffect(() => {
    const clearHover = () => {
      store.update((s) => (s.hoverSuppressed ? s : { ...s, hoverSuppressed: true }));
      if (session.input.clearHover) session.input.clearHover();
      else session.input.pointerMove({});
    };
    const isCameraDrag = (buttons: number, altKey: boolean) => (buttons & 6) !== 0 || ((buttons & 1) !== 0 && altKey);
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const portraitTarget =
        session.input.mode.kind === 'targeting' &&
        e.target instanceof Element &&
        Boolean(e.target.closest('[data-lp-portrait-target]'));
      const onPreview =
        e.target instanceof Element &&
        e.target.closest('.lp-hover.has-angles, .lp-angles, .lp-hand-preview, .lp-hand-vision');
      if (portraitTarget || (onPreview && !isCameraDrag(e.buttons, e.altKey))) {
        store.update((s) => (s.hoverSuppressed ? { ...s, hoverSuppressed: false } : s));
        return;
      }
      if (isCameraDrag(e.buttons, e.altKey) || !isWorldTarget(e.target)) {
        clearHover();
        return;
      }
      store.update((s) => (s.hoverSuppressed ? { ...s, hoverSuppressed: false } : s));
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        store.update((s) => (s.hoverSuppressed ? { ...s, hoverSuppressed: false } : s));
      } else if (e.button === 1 || (e.button === 0 && e.altKey)) clearHover();
    };
    const onWheel = () => clearHover();
    const onLeave = (e: Event) => {
      if ('pointerType' in e && e.pointerType === 'touch') return;
      clearHover();
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
    window.addEventListener('wheel', onWheel, { passive: true, capture: true });
    window.addEventListener('blur', onLeave);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove, { capture: true });
      window.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('blur', onLeave);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [session, store]);

  useEffect(() => installCombatSafety(session, store), [session, store]);

  // Клавиатура.
  const capture = props.captureKeyboard !== false;
  // A host dialog (saves, exam result) can own the keyboard even without a UiWindow.
  useLayoutEffect(() => {
    if (cameraLocked) return lockCamera(window);
  }, [cameraLocked]);
  useEffect(() => {
    if (!capture) return;
    const onKey = (e: KeyboardEvent) => {
      if (session.turnFork?.comparison) {
        if (e.code === 'Escape') session.turnFork.dismiss();
        return;
      }
      handleGameKey(e, { session, tips: tipStore, ui: store, closeTop, send });
    };
    const onKeyUp = (e: KeyboardEvent) => handleGameKeyUp(e, session);
    const onBlur = () => setVisionOverlay(session, false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      setVisionOverlay(session, false);
    };
  }, [capture, session, tipStore, store, closeTop, send]);

  const settingsOpen = useSyncExternalStore(
    store.subscribe,
    () => !!store.get().windows.settings,
    () => false,
  );
  // Keep the control inside the stock slot's focus trap. A custom menu need not expose this anchor.
  const showCutInSetting = props.cutIns !== false && typeof props.cutIns !== 'string';
  const preference = useRef(cutInPreference);
  useLayoutEffect(() => {
    if (!settingsOpen || !showCutInSetting) return;
    const column = rootRef.current?.querySelector('.lp-settings-window .lp-settings__col');
    if (!column) return;
    const row = document.createElement('label');
    row.className = 'lp-setting lp-stroke-setting';
    row.textContent = t('ui.cutin.mode');
    const select = document.createElement('select');
    for (const mode of ['full', 'key', 'off'] as const) select.add(new Option(t(`ui.cutin.mode.${mode}`), mode));
    select.value = preference.current;
    select.onchange = () => {
      preference.current = select.value as CutInMode;
      setCutInPreference(preference.current);
      try {
        window.localStorage.setItem('lp.cutIns', select.value);
      } catch {
        /* Session-only preference. */
      }
    };
    row.append(select);
    column.append(row);
    return () => row.remove();
  }, [settingsOpen, showCutInSetting, t]);

  const dialogue = props.dialogueMode === 'illustrated' ? IllustratedDialogueView : DialogueView;
  const slot = (name: SlotName) =>
    slotVisible(layout, name) ? (
      <SlotHost
        C={props.overrides?.[name] ?? (name === 'DialogueView' ? dialogue : DEFAULT_SLOTS[name])}
        session={session}
        layout={layout}
        name={name}
        onRender={props.onSlotRender}
      />
    ) : null;

  const rootCls = [
    'lp-ui',
    mobile ? 'lp-mobile' : '',
    cinematic ? 'is-cinematic' : '',
    `lp-ui--${layout}`,
    `mode-${mode}`,
    targeting ? 'is-targeting' : '',
    modal ? 'has-modal' : '',
    reducedMotion ? 'is-reduced-motion' : '',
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
                data-visual-style={visualStyle}
                data-preset={props.preset ?? 'sakura'}
                lang={settings.lang}
                style={{ '--ui-scale': scale } as CSSProperties}
              >
                <div className="lp-hud">
                  <div className="lp-hud__controls" inert={hudInert}>
                    <div className="lp-area lp-area--top">{slot('TopBar')}</div>
                    {!mobile && <div className="lp-area lp-area--party">{slot('PartyPanel')}</div>}
                    {!mobile && <div className="lp-area lp-area--init">{slot('InitiativeBar')}</div>}
                    {!cinematic && <div className="lp-area lp-area--log">{slot('CombatLog')}</div>}
                    <div ref={dockRef} className="lp-area lp-area--dock">
                      {slot('ResourceBar')}
                      {slot('Hotbar')}
                    </div>
                    <div className="lp-layer lp-layer--world">{slot('FloatingText')}</div>
                    <div className="lp-layer lp-layer--hover">{slot('HoverPreview')}</div>
                    {mode === 'combat' && <EndTurnBanner />}
                  </div>
                  <div className="lp-notices" inert={hudInert}>
                    {!decision && mode === 'combat' && Field && <Field session={session} blocked={false} />}
                    {!hudBusy && (
                      <div className="lp-layer lp-layer--banner">
                        <CombatBanner session={session} cutInDirector={cutInDirector} />
                      </div>
                    )}
                    <div className="lp-layer lp-layer--toasts">{slot('Toasts')}</div>
                  </div>
                  {!hudBusy && !strokeActive && !presenting && mode === 'exploration' && Camp && (
                    <Camp session={session} blocked={false} />
                  )}
                  {!hudBusy && !accelerated && !strokeActive && mode === 'combat' && Banter && (
                    <Banter session={session} blocked={false} />
                  )}
                  {cutInMode !== 'off' ? (
                    <div className="lp-layer lp-layer--cutin" hidden={hudBusy || accelerated}>
                      <CutInOverlay
                        blocked={blockStroke}
                        mode={cutInMode}
                        worldToScreen={props.worldToScreen}
                        session={session}
                        voices={props.cutInVoices}
                        director={cutInDirector}
                      />
                    </div>
                  ) : null}
                  <div className="lp-layer lp-layer--scene">
                    {slot('DialogueView')}
                    {slot('RollView')}
                    {slot('ReactionPrompt')}
                  </div>
                  <div className="lp-layer lp-layer--windows">
                    {slot('CharacterSheet')}
                    {slot('Inventory')}
                  </div>
                  <div className="lp-layer lp-layer--end">
                    {slot('EndScreen')}
                    <TurnForkPanel />
                  </div>
                  <div className="lp-layer lp-layer--levelup">{slot('LevelUpPreview')}</div>
                  <div className="lp-layer lp-layer--menu">
                    {slot('PauseMenu')}
                    {slot('MainMenu')}
                  </div>
                  <div className="lp-layer lp-layer--tips">{slot('Tooltip')}</div>
                  <DragGhost root={rootRef} />
                </div>
              </div>
            </DndContext.Provider>
          </TipStoreContext.Provider>
        </UiContext.Provider>
      </ArtProvider>
    </TContext.Provider>
  );
}
