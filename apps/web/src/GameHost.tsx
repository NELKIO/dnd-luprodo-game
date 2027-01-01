/**
 * Игра в хабе: одна сессия (`createGameSession`) + рендер текущего скина (`SkinHost`) + `<GameUI>` с раскладкой и
 * оверрайдами скина. F9 (через `session.input` → намерение `nextSkin` → `hub.onNextSkin`) меняет атмосферу без потери
 * состояния. `window.__luprodo` — debug API (контракты §10) и расширения хаба для e2e.
 *
 * Порядок подписок важен: `<GameUI>` — дочерний элемент, его эффекты идут раньше эффектов `GameView`, поэтому UI
 * первым подписан на `input.onIntent` и получает удержанные намерения контрольной точки (окна инвентаря и листа).
 * При смене атмосферы `<GameUI>` не пересоздаётся (окна и настройки остаются); при `jump` — пересоздаётся (см. `jump`).
 */
import type { BattleConfig, ChalkOverlayMark, CheckpointId, CursorKind, LuprodoDebugGlobal } from '@luprodo/game';
import { isEchoEpisode, nextEchoEpisode } from '@luprodo/game';
import type { Renderer, SkinId, UiLayoutId } from '@luprodo/render-core';
import type { HouseRules, MapDef, Vec3 } from '@luprodo/rules';
import type { SceneMood } from '@luprodo/skin-s4';
import {
  Btn,
  createT,
  EndScreen,
  GameUI,
  type HubCallbacks,
  isTypingTarget,
  type Lang,
  type NpcSpeedMultiplier,
  nextNpcSpeed,
  PauseMenu,
  readUiSettings,
  type SlotProps,
  saveUiSettings,
  TopBar,
  type Translate,
  type UiSettings,
  useModalFocus,
  useSessionValue,
  useT,
  useUi,
  useWindows,
  type WorldToScreen,
} from '@luprodo/ui';
import { formatCode } from 'hostless';
import {
  type ComponentType,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { bindSessionAudio, type GameAudio, saveAudioSettings } from './audio';
import { ASSETS_BASE } from './baseUrl';
import { CHALK_TTL } from './battle/chalkMarks';
import { nextBattleSeed } from './battle/lobbyModel';
import { canLaunch, type OnlineMatch, type OnlineRoom } from './battle/onlineRoom';
import { ConfirmAction, type Confirmation } from './ConfirmAction';
import { caravanGoal, receiptOffer, takeReceipt } from './chronicle';
import { DevOverlay } from './devOverlay';
import { hubT } from './i18n/hubT';
import { wt } from './i18n/waveFeaturesLoc';
import { downloadSave, formatSaveMeta, SaveSlotsModal, storageWarning } from './SaveSlotsModal';
import {
  AUTOSAVE_SLOT,
  chapterId,
  createSaveRecord,
  defaultSaveStorage,
  getSaveStorageStatus,
  latestChapterSave,
  latestSave,
  loadGame,
  QUICKSAVE_SLOT,
  SAVE_INDEX_KEY,
  type SaveRecord,
  type SaveSlotId,
  type SaveStorageStatus,
  type SaveWriteResult,
  saveGame,
} from './saves';
import { createGameSession, type HubGame, prepareNextEcho } from './session';
import { SkinHost } from './skinHost';
import { type AnySkin, type FallbackReason, fallbackSkin, loadSkin, SKINS, skinEntry } from './skins';
import { type AtmospherePreset, type GameRoute, normalizeSkinId, selectAtmosphere } from './url';
import './host.css';

/** `window.__luprodo`: контракты §10 + расширения хаба (статус скина, ожидание готовности, шаги записи). */
export interface HubDebug extends LuprodoDebugGlobal {
  /** Запрошенный стиль. */
  readonly skin: SkinId;
  /** Раскладка UI активного стиля. */
  readonly layout: UiLayoutId;
  readonly skins: readonly SkinId[];
  readonly preset: AtmospherePreset;
  setPreset(preset: AtmospherePreset): void;
  setMood(mood: SceneMood): void;
  /** Переход на точку: UI пересоздаётся (окна прошлой точки закрыты), затем `debug.jump`; Promise — после него. */
  jump(cp: CheckpointId): Promise<void>;
  status(): { requested: SkinId; active?: SkinId; fallback: FallbackReason | null; ready: boolean; error?: string };
  /** Разрешается, когда смена стиля закончилась, рендер готов и очередь подачи пуста. */
  ready(): Promise<void>;
  nextSkin(): void;
  renderer(): Renderer | undefined;
  /** Проиграть `n` записанных шагов текущей контрольной точки (`fixture.script`), ждать подачи каждого. */
  playScript(n?: number): Promise<number>;
  quickSave(): SaveRecord | null;
  quickLoad(): SaveRecord | null;
}

declare global {
  interface Window {
    __luprodo?: HubDebug;
  }
}

export type RoutePatch = Partial<Omit<GameRoute, 'page'>>;

export interface GameHostProps {
  audio: GameAudio;
  route: GameRoute;
  initialSave?: SaveRecord;
  battleConfig?: BattleConfig;
  customMap?: MapDef;
  towerGame?: HubGame;
  returnTo?: 'tower' | 'map-editor' | 'dm';
  onBattleRestart?(config: BattleConfig): void;
  match?: OnlineMatch;
  onRoute(patch: RoutePatch): void;
  onExit(): void;
  onHub(): void;
}

const OFFSCREEN = { x: Number.NaN, y: Number.NaN, visible: false };

const CURSOR: Record<CursorKind, string> = {
  default: 'default',
  move: 'pointer',
  attack: 'crosshair',
  cast: 'crosshair',
  talk: 'pointer',
  open: 'pointer',
  loot: 'pointer',
  pickLock: 'pointer',
  climb: 'pointer',
  use: 'pointer',
  invalid: 'not-allowed',
  busy: 'progress',
};

/** Сколько ждать CSS темы и шрифтов скина перед созданием рендера, мс. */
const THEME_WAIT_MS = 2500;
const SAVE_TOAST_MS = 2200;
export const NPC_SPEED_STORAGE_KEY = 'luprodo.npcSpeed.v1';

export function parseNpcSpeed(raw: unknown): NpcSpeedMultiplier {
  const n = Number(raw);
  return n === 1.5 || n === 2 ? n : 1;
}

function readSavedNpcSpeed(): NpcSpeedMultiplier {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 1;
    return readUiSettings().speed ?? parseNpcSpeed(window.localStorage.getItem(NPC_SPEED_STORAGE_KEY));
  } catch {
    return 1;
  }
}

function writeSavedNpcSpeed(mult: NpcSpeedMultiplier): void {
  saveUiSettings({ speed: mult });
}

function partyNamesFor(session: HubGame['session'], lang: Lang): string[] {
  const ct = createT(lang, session.content.loc as Partial<Record<Lang, Record<string, string>>>);
  return session.getState().party.members.map((id) => {
    const p = session.vm.portrait(id);
    return p ? ct(p.name) : id;
  });
}

const isCss = (f: string) => /\.css([?#]|$)/.test(f);

/**
 * Тема скина: новые `<link>` (`cssUrl`, css-шрифты) грузятся до снятия старых — без кадра без стилей; затем шрифты
 * по именам семейств (`document.fonts.load`). Всё вместе — не дольше `THEME_WAIT_MS`: тема не держит смену стиля.
 */
async function applyTheme(theme: AnySkin['theme'], signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  const pending = new AbortController();
  const head = document.head;
  const old = [...head.querySelectorAll<HTMLLinkElement>('link[data-skin-theme]')];
  const keep = new Set<HTMLLinkElement>();
  const loads: Promise<void>[] = [];
  for (const href of [theme.cssUrl, ...(theme.fonts ?? []).filter(isCss)]) {
    if (!href) continue;
    const abs = new URL(href, document.baseURI).href;
    const same = old.find((l) => l.href === abs);
    if (same) {
      keep.add(same);
      continue;
    }
    const el = document.createElement('link');
    el.rel = 'stylesheet';
    el.dataset.skinTheme = '1';
    loads.push(
      new Promise<void>((done) => {
        const options = { once: true, signal: pending.signal };
        el.addEventListener('load', () => done(), options);
        el.addEventListener('error', () => done(), options);
      }),
    );
    el.href = abs;
    head.append(el);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, THEME_WAIT_MS);
    signal.addEventListener('abort', () => resolve(), { once: true, signal: pending.signal });
  });
  try {
    await Promise.race([Promise.all(loads), deadline]);
    if (signal.aborted) return;
    for (const el of old) if (!keep.has(el)) el.remove();
    const families = (theme.fonts ?? []).filter((f) => !isCss(f));
    if (families.length > 0 && document.fonts)
      await Promise.race([
        Promise.all(families.map((f) => document.fonts.load(`1em "${f}"`).catch(() => undefined))),
        deadline,
      ]);
  } finally {
    clearTimeout(timer);
    pending.abort();
  }
}

function clearTheme() {
  for (const el of document.head.querySelectorAll('link[data-skin-theme]')) el.remove();
}

export function GameHost(props: GameHostProps) {
  const [game, setGame] = useState(() => ({
    n: 0,
    hub:
      props.towerGame ??
      props.match?.game ??
      createGameSession({
        cp: props.route.cp,
        ...(props.route.scenario ? { scenarioId: props.route.scenario } : {}),
        ...(props.route.seed ? { seed: props.route.seed } : {}),
        ...(props.initialSave ? { saveState: props.initialSave.state } : {}),
        ...(props.battleConfig ? { battleConfig: props.battleConfig, customMap: props.customMap } : {}),
        autoAi: false,
      }),
  }));
  const newGame = useCallback(
    (houseRules: HouseRules, seed = game.hub.session.debug.seed) => {
      if (props.match || props.towerGame) return props.onExit();
      const battleConfig = props.battleConfig && { ...props.battleConfig, houseRules, seed };
      const hub = battleConfig
        ? createGameSession({
            cp: props.route.cp,
            battleConfig,
            customMap: props.customMap,
            autoAi: false,
          })
        : createGameSession({
            cp: 'start',
            ...(props.route.scenario ? { scenarioId: props.route.scenario } : {}),
            houseRules,
            autoAi: false,
            ...(props.route.seed ? { seed: props.route.seed } : {}),
          });
      setGame((g) => ({ n: g.n + 1, hub }));
      if (!battleConfig) return props.onRoute({ cp: 'start' });
      props.onRoute({ seed });
      props.onBattleRestart?.(battleConfig);
    },
    [
      game.hub,
      props.onBattleRestart,
      props.towerGame,
      props.customMap,
      props.battleConfig,
      props.route.cp,
      props.route.scenario,
      props.route.seed,
      props.onRoute,
      props.match,
      props.onExit,
    ],
  );
  const loadSave = useCallback(
    (rec: SaveRecord) => {
      if (props.match || props.battleConfig) return;
      const scenarioId = rec.state.scenarioId ?? rec.scenarioId ?? 'stage0-trial';
      const cp: CheckpointId = rec.mode === 'combat' && !isEchoEpisode(scenarioId) ? 'combat' : 'start';
      const hub = createGameSession({
        cp,
        scenarioId,
        saveState: rec.state,
        autoAi: false,
      });
      setGame((g) => ({ n: g.n + 1, hub }));
      props.onRoute({
        preset: rec.preset,
        cp,
        scenario: scenarioId,
      });
    },
    [props.match, props.battleConfig, props.onRoute],
  );
  const advance = useCallback(() => {
    const session = game.hub.session;
    if (props.match || props.battleConfig || props.towerGame || !nextEchoEpisode(session.getState())) return false;
    try {
      const { hub, route } = prepareNextEcho(session, defaultSaveStorage(), partyNamesFor(session, props.route.lang));
      setGame({ n: game.n + 1, hub });
      props.onRoute(route);
      return true;
    } catch {
      return false;
    }
  }, [game, props.match, props.battleConfig, props.towerGame, props.route.lang, props.onRoute]);
  const fork = useCallback(() => {
    if (props.match || props.battleConfig?.mode !== 'pve') return;
    const session = game.hub.session.turnFork?.branch();
    if (!session) return;
    setGame({ n: game.n + 1, hub: { session, seeded: true, script: () => null } });
  }, [game, props.match, props.battleConfig]);
  return (
    <GameView
      key={game.n}
      game={game.hub}
      {...props}
      onNewGame={newGame}
      onLoadSave={loadSave}
      onAdvance={advance}
      onTurnFork={!props.match && !props.towerGame && props.battleConfig?.mode === 'pve' ? fork : undefined}
    />
  );
}

function useChalk(
  session: HubGame['session'],
  match: OnlineMatch | undefined,
  host: SkinHost,
  world: React.RefObject<HTMLDivElement | null>,
) {
  const channel = match?.config.mode === 'coop' ? match.room : undefined;
  const enabled = !match || !!channel;
  const [marks, setMarks] = useState<{ mark: ChalkOverlayMark; expires: number }[]>([]);
  const [kind, select] = useState<ChalkOverlayMark['kind']>();
  const [draft, preview] = useState<ChalkOverlayMark>();
  const [hidden, hide] = useState(false);
  const clear = useCallback(() => {
    select(undefined);
    preview(undefined);
  }, []);
  // A local planning layer: no game commands, board packets, save data or AI targets.
  useEffect(() => {
    if (match) return;
    let round = session.getState().combat?.round;
    let history = session.debug.events();
    const off = session.subscribe((s) => {
      if (s.combat?.round === round && history === session.debug.events()) return;
      history = session.debug.events();
      round = s.combat?.round;
      clear();
      setMarks([]);
    });
    return () => {
      off();
      session.input.setChalkMarks?.([]);
    };
  }, [match, session, clear]);
  useEffect(() => {
    if (match) return;
    const visible = hidden ? [] : marks.map((m) => m.mark);
    session.input.setChalkMarks?.(draft ? [...visible, draft] : visible);
    const next = marks[0];
    if (!next) return;
    const timer = setTimeout(
      () => setMarks((current) => current.filter((m) => m.expires > performance.now())),
      Math.max(1, next.expires - performance.now()),
    );
    return () => clearTimeout(timer);
  }, [match, session, marks, draft, hidden]);
  useEffect(() => {
    if (!match || !enabled || !channel) return;
    let round = session.getState().combat?.round;
    let resets = channel.get().resets;
    const refresh = () => {
      const view = channel.get();
      const next = session.getState().combat?.round;
      if (round !== next || resets !== view.resets || view.connection !== 'online') {
        round = next;
        resets = view.resets;
        clear();
      }
      const marks = hidden || view.match?.matchId !== match.matchId ? [] : view.chalkMarks;
      session.input.setChalkMarks?.(draft ? [...marks, draft] : marks);
    };
    refresh();
    return channel.subscribe(refresh);
  }, [session, match, enabled, channel, hidden, draft, clear]);
  useEffect(() => {
    const el = world.current;
    if (!el || !enabled || !kind) return;
    let start: { id: number; point: Vec3 } | undefined;
    const pick = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const { renderer, ready } = host.get();
      return ready ? renderer?.pick(e.clientX - box.left, e.clientY - box.top).point : undefined;
    };
    const pointer = (e: PointerEvent) => {
      e.stopPropagation();
      if (!e.isPrimary) return;
      if (e.type === 'pointerdown') {
        if (e.button === 2) return clear();
        if (e.button !== 0) return;
        const point = pick(e);
        if (!point) return;
        el.setPointerCapture(e.pointerId);
        start = { id: e.pointerId, point };
      }
      if (!start || e.pointerId !== start.id) return;
      if (e.type === 'pointercancel') {
        start = undefined;
        return clear();
      }
      const to = pick(e);
      const origin = start.point;
      if (e.type === 'pointerup') start = undefined;
      if (!to) return;
      preview((prev) => {
        const from = e.pointerType === 'touch' && prev ? (prev.from ?? prev.to) : origin;
        const arrow = (kind === 'go' || kind === 'push') && Math.hypot(to.x - from.x, to.z - from.z) > 0.05;
        return { kind, to, ...(arrow ? { from } : {}), draft: true };
      });
    };
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      clear();
    };
    const events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
    for (const event of events) el.addEventListener(event, pointer, true);
    window.addEventListener('keydown', key, true);
    return () => {
      for (const event of events) el.removeEventListener(event, pointer, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [enabled, kind, host, world, clear]);
  return useMemo<HubCallbacks>(
    () =>
      enabled
        ? {
            onChalkMark: (next) => {
              preview(undefined);
              select(next ?? undefined);
            },
            chalkHidden: hidden,
            chalkReady: !!draft,
            chalkKind: kind,
            onToggleChalk: () => hide((h) => !h),
            onShowChalk: () => {
              if (draft && !match && session.getState().combat) {
                const mark = { kind: draft.kind, from: draft.from, to: draft.to };
                const expires = performance.now() + CHALK_TTL;
                hide(false);
                setMarks((current) => [...current.slice(-1), { mark, expires }]);
              }
              if (draft && channel && channel.get().match?.matchId === match?.matchId)
                channel.sendMark({ kind: draft.kind, from: draft.from, to: draft.to });
              clear();
            },
          }
        : {},
    [enabled, kind, draft, hidden, clear, channel, match, session],
  );
}

const noRoomSubscription = () => () => {};

function GameView(
  props: GameHostProps & {
    game: HubGame;
    onNewGame(houseRules: HouseRules, seed?: string): void;
    onTurnFork?(): void;
    onLoadSave(record: SaveRecord): void;
    onAdvance(): boolean;
  },
) {
  const { game, route, match, audio } = props;
  const { session } = game;
  const worldRef = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [dev, setDev] = useState(import.meta.env.DEV && route.dev);
  const [npcSpeed, setNpcSpeed] = useState<NpcSpeedMultiplier>(() => readSavedNpcSpeed());
  const script = useRef<{ cp: CheckpointId | undefined; i: number }>({ cp: session.debug.checkpoint, i: 0 });

  const [lifetime] = useState(() => new AbortController());
  const [host] = useState(
    () =>
      new SkinHost(
        {
          session,
          load: loadSkin,
          fallback: fallbackSkin,
          mount: () => {
            const el = document.createElement('div');
            el.className = 'gh-render';
            worldRef.current?.append(el);
            return el;
          },
          unmount: (el) => el.remove(),
          applyTheme: (theme) => applyTheme(theme, lifetime.signal),
          assetsBase: ASSETS_BASE,
          quality: 'high',
        },
        route.skin,
        route.preset,
        npcSpeed,
      ),
  );
  const hs = useSyncExternalStore(host.subscribe, host.get);
  const entry = skinEntry(hs.active?.entry.id ?? hs.requested);
  const layout: UiLayoutId = hs.active?.module.theme.layout ?? entry.layout;
  const t = hubT(route.lang);

  const setSkin = useCallback(
    (id: SkinId) => {
      void host.show(id);
      latest.current.onRoute({ skin: id });
    },
    [host],
  );
  useLayoutEffect(() => host.setPreset(route.preset), [host, route.preset]);
  const setPreset = useCallback(
    (preset: AtmospherePreset, remember = true) => {
      if (remember) selectAtmosphere(preset);
      host.setPreset(preset);
      latest.current.onRoute({ preset });
    },
    [host],
  );
  // F9 и кнопка атмосферы в нижней панели переключают время суток.
  const nextSkin = useCallback(
    () => setPreset(host.get().preset === 'sakura' ? 'twilight' : 'sakura'),
    [host, setPreset],
  );
  const cycleNpcSpeed = useCallback(() => setNpcSpeed((cur) => nextNpcSpeed(cur)), []);
  useEffect(() => {
    const live = session.live as typeof session.live & { setNpcSpeed?(mult: NpcSpeedMultiplier): void };
    live.setNpcSpeed?.(npcSpeed);
    host.setNpcSpeed(npcSpeed);
    writeSavedNpcSpeed(npcSpeed);
  }, [session, host, npcSpeed]);

  /**
   * Переход на контрольную точку: сначала новый экземпляр `<GameUI>` (окна прошлой точки закрываются), затем — в
   * эффекте после его подписки — `debug.jump`: намерения окон точки (переключатели!) доходят до чистого UI. Без
   * пересоздания открытый инвентарь прошлой точки закрылся бы намерением `toggleInventory` новой.
   */
  const [uiEpoch, setUiEpoch] = useState(0);
  const jumps = useRef<{ cp: CheckpointId; done(): void }[]>([]);
  const jumpDone = useRef<Promise<void>>(Promise.resolve());
  const jump = useCallback(
    (cp: CheckpointId): Promise<void> => {
      if (latest.current.match || lifetime.signal.aborted) return Promise.resolve();
      const p = new Promise<void>((done) => jumps.current.push({ cp, done }));
      jumpDone.current = p;
      setUiEpoch((e) => e + 1);
      return p;
    },
    [lifetime],
  );
  useEffect(() => {
    void uiEpoch;
    const queue = jumps.current;
    jumps.current = [];
    const last = queue[queue.length - 1];
    if (!last) return;
    session.debug.jump(last.cp);
    script.current = { cp: last.cp, i: 0 };
    host.resync();
    latest.current.onRoute({ cp: last.cp });
    for (const j of queue) j.done();
  }, [uiEpoch, session, host]);
  const playScript = useCallback(
    async (n = Number.POSITIVE_INFINITY) => {
      const cp = session.debug.checkpoint;
      if (!cp) return 0;
      if (script.current.cp !== cp) script.current = { cp, i: 0 };
      const steps = game.script(cp) ?? [];
      let played = 0;
      while (!lifetime.signal.aborted && played < n && script.current.i < steps.length) {
        const step = steps[script.current.i++];
        if (!step) break;
        const r = session.send(step.cmd);
        if (!r.ok)
          throw new Error(`[hub] script step ${script.current.i} of ${cp} rejected: ${JSON.stringify(r.reasons)}`);
        played++;
        await session.presentation.idle();
      }
      return played;
    },
    [session, game, lifetime],
  );

  // Рендер: первый стиль, ввод мыши, размер мира.
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const offPointer = host.bindPointer(world);
    const ro = new ResizeObserver(() => {
      const s = host.get();
      if (s.ready) s.renderer?.resize(world.clientWidth, world.clientHeight);
    });
    ro.observe(world);
    void host.show(host.get().requested);
    return () => {
      lifetime.abort();
      for (const j of jumps.current.splice(0)) j.done();
      offPointer();
      ro.disconnect();
      host.dispose();
      session.dispose?.();
      clearTheme();
    };
  }, [host, session, lifetime]);

  // Курсор мира и намерения камеры (после `<GameUI>`: он подписан первым).
  useEffect(() => {
    const world = worldRef.current;
    const offInput = session.input.subscribe((s) => {
      const cursor = CURSOR[s.cursor] ?? 'default';
      if (world && world.style.cursor !== cursor) world.style.cursor = cursor;
    });
    const offIntent = session.input.onIntent((i) => {
      if (i.t !== 'focus') return;
      host.get().renderer?.camera.focus({
        ...(i.entity !== undefined ? { entity: i.entity } : {}),
        ...(i.point ? { point: i.point } : {}),
      });
    });
    return () => {
      offInput();
      offIntent();
    };
  }, [session, host]);

  // Настройки UI переживают пересоздание `<GameUI>` при переходе на контрольную точку и загрузке.
  const { muted, ...volume } = audio.getVolumes();
  const uiSettings = useRef<Partial<UiSettings>>({ lang: route.lang, volume, muted });
  const isBattleSim = Boolean(props.battleConfig);
  const [canQuickLoad, setCanQuickLoad] = useState<boolean>(
    () => !isBattleSim && latestSave(defaultSaveStorage()) !== null,
  );
  const [savesOpen, setSavesOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [storageIssue, setStorageIssue] = useState<SaveStorageStatus & { auto?: boolean; previous?: number }>(() =>
    isBattleSim ? { storage: 'persistent' } : getSaveStorageStatus(),
  );
  const [ended, setEnded] = useState(() => session.getState().mode === 'ended');
  const [goal, setGoal] = useState(() => caravanGoal(session.getState()));
  useEffect(
    () =>
      session.subscribe((state) => {
        setEnded(state.mode === 'ended');
        setGoal(caravanGoal(state));
      }),
    [session],
  );
  const backup = useRef<SaveRecord | null>(null);
  const notice = storageIssue.reason
    ? storageWarning(route.lang, storageIssue, storageIssue.auto) +
      (storageIssue.previous !== undefined
        ? ` · ${wt(route.lang, 'last', { time: new Date(storageIssue.previous).toLocaleString(route.lang) })}`
        : '')
    : undefined;
  const savesOpenRef = useRef(savesOpen);
  savesOpenRef.current = savesOpen || !!confirmation;
  const [saveToast, setSaveToast] = useState<{ id: number; text: string; tone: 'ok' | 'warn' } | null>(null);
  const toastId = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showSaveToast = useCallback((text: string, tone: 'ok' | 'warn' = 'ok') => {
    if (toastTimer.current !== null) clearTimeout(toastTimer.current);
    toastId.current += 1;
    setSaveToast({ id: toastId.current, text, tone });
    toastTimer.current = setTimeout(() => {
      toastTimer.current = null;
      setSaveToast(null);
    }, SAVE_TOAST_MS);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current !== null) clearTimeout(toastTimer.current);
    },
    [],
  );

  // The app owns the context; only presentation and game-state subscriptions belong to this session.
  const localPlayerId = props.battleConfig?.localPlayerId;
  useEffect(() => {
    const offAudio = bindSessionAudio(audio, session, host.get().preset, localPlayerId);
    return () => {
      offAudio();
      audio.stopEffects();
      // Online matches are nested in the lobby: leaving doesn't change the route.
      if (match) audio.setScene('prep', null);
    };
  }, [audio, session, host, localPlayerId, match]);
  useEffect(() => {
    audio.setAtmosphere(hs.preset);
  }, [audio, hs.preset]);

  // Включаем тактический ИИ только после готовности рендера (или ошибки), чтобы ходы врагов не шли до монтажа WebGL и звука.
  useEffect(() => {
    if (hs.ready || hs.error) {
      if (match) match.room.rendererReady(match.matchId);
      else session.setAutoAi?.(!savesOpenRef.current);
    }
  }, [session, hs.ready, hs.error, match]);

  useEffect(() => {
    if (!match) return;
    const { room } = match;
    let last = room.get().resets;
    return room.subscribe(() => {
      const { resets } = room.get();
      if (last === resets) return;
      last = resets;
      host.resync();
    });
  }, [match, host]);

  const exportBackup = () => {
    try {
      const state = session.getState();
      const record =
        state.mode === 'ended'
          ? (backup.current ?? latestChapterSave(defaultSaveStorage(), state.scenarioId))
          : createSaveRecord(QUICKSAVE_SLOT, state, {
              preset: host.get().preset,
              partyNames: partyNamesFor(session, route.lang),
            });
      if (record) downloadSave(record);
      else setSavesOpen(true);
    } catch {
      showSaveToast(wt(route.lang, 'downloadFailed'), 'warn');
    }
  };

  const saveToSlot = useCallback(
    (slot: SaveSlotId): (SaveRecord & SaveWriteResult) | null => {
      if (latest.current.match || latest.current.battleConfig) return null;
      const lang = latest.current.route.lang;
      const tr = hubT(lang);
      const st = session.getState();
      const auto = slot === AUTOSAVE_SLOT;
      if (st.mode === 'ended') {
        if (!auto) showSaveToast(tr('ui.game.saveUnavailable'), 'warn');
        return null;
      }
      try {
        const storage = defaultSaveStorage();
        const rec = saveGame(storage, slot, st, {
          preset: host.get().preset,
          partyNames: partyNamesFor(session, lang),
        });
        if (rec.ok) setCanQuickLoad(true);
        if (rec.ok && rec.storage === 'persistent' && !rec.reason) {
          setStorageIssue((prev) => (!auto && prev.auto ? prev : { storage: 'persistent' }));
          if (!auto && !savesOpenRef.current) showSaveToast(tr('ui.game.saved'));
        } else {
          backup.current = rec;
          setSaveToast(null);
          const previous = !rec.ok ? loadGame(storage, slot)?.savedAt : undefined;
          setStorageIssue({ storage: rec.storage, reason: rec.reason, auto, previous });
        }
        return rec;
      } catch {
        if (auto) setStorageIssue({ storage: 'persistent', reason: 'storageUnavailable', auto });
        else showSaveToast(tr('ui.game.saveFailed'), 'warn');
        return null;
      }
    },
    [session, host, showSaveToast],
  );

  // Автосейв при начале боя, новом раунде и победе (в симуляторе не перезаписываем слот кампании).
  useEffect(() => {
    if (isBattleSim) return;
    return session.onEvents((events) => {
      const isVictory = events.some((e) => e.t === 'combatEnded' && e.result === 'victory');
      const shouldSave = isVictory || events.some((e) => e.t === 'combatStarted' || e.t === 'roundStarted');
      if (!shouldSave) return;
      if (events.some((e) => e.t === 'combatEnded' && e.result === 'defeat')) return;
      saveToSlot(AUTOSAVE_SLOT);
    });
  }, [session, saveToSlot, isBattleSim]);
  useEffect(() => {
    // Probing save storage writes a key. Don't echo those writes (or seat journals) between tabs.
    if (isBattleSim) return;
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === SAVE_INDEX_KEY) setCanQuickLoad(latestSave(defaultSaveStorage()) !== null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isBattleSim]);

  const quickSave = useCallback((): SaveRecord | null => {
    const rec = saveToSlot(QUICKSAVE_SLOT);
    return rec?.ok ? rec : null;
  }, [saveToSlot]);

  const loadFromRecord = useCallback(
    (rec: SaveRecord): SaveRecord | null => {
      if (latest.current.match || latest.current.battleConfig) return null;
      const tr = hubT(latest.current.route.lang);
      const curState = session.getState();
      const targetScenario = rec.state.scenarioId ?? rec.scenarioId;
      const sameWorld = curState.mapId === rec.state.mapId && curState.scenarioId === targetScenario;
      if (!sameWorld) {
        latest.current.onLoadSave(rec);
        return rec;
      }
      try {
        session.debug.load(rec.state);
      } catch {
        latest.current.onLoadSave(rec);
        return rec;
      }
      const superseded = jumps.current;
      jumps.current = [];
      for (const j of superseded) j.done();
      script.current = { cp: undefined, i: 0 };
      setPreset(rec.preset, false);
      host.resync();
      setUiEpoch((e) => e + 1);
      setCanQuickLoad(true);
      showSaveToast(tr('ui.game.loaded'), 'ok');
      return rec;
    },
    [session, host, setPreset, showSaveToast],
  );

  const quickLoad = useCallback((): SaveRecord | null => {
    if (latest.current.match || latest.current.battleConfig) return null;
    const tr = hubT(latest.current.route.lang);
    const storage = defaultSaveStorage();
    const rec = loadGame(storage, QUICKSAVE_SLOT) ?? latestSave(storage);
    if (!rec) {
      setCanQuickLoad(false);
      showSaveToast(tr('ui.game.noSave'), 'warn');
      return null;
    }
    if (chapterId(session.getState().scenarioId) !== chapterId(rec.scenarioId)) {
      setConfirmation({
        question: wt(tr.lang, 'crossChapter', { save: formatSaveMeta(rec, tr.lang, tr) }),
        action: tr('ui.saves.load'),
        run: () => loadFromRecord(rec),
      });
      return null;
    }
    return loadFromRecord(rec);
  }, [loadFromRecord, showSaveToast, session]);

  // Клавиши хаба: `` ` `` — dev-оверлей; F5/F8 — сохранение/загрузка (только в кампании); F9 без HUD.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (savesOpenRef.current) return;
      if (e.repeat || isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (import.meta.env.DEV && (e.code === 'Backquote' || e.code === 'IntlBackslash')) {
        e.preventDefault();
        setDev((d) => !d);
      } else if (e.code === 'F5' && !latest.current.battleConfig && !latest.current.match) {
        e.preventDefault();
        quickSave();
      } else if (e.code === 'F8' && !latest.current.battleConfig && !latest.current.match) {
        e.preventDefault();
        quickLoad();
      } else if (e.code === 'F9' && !latest.current.route.ui) {
        e.preventDefault();
        nextSkin();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [nextSkin, quickSave, quickLoad]);

  // Debug API (контракты §10).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const api: HubDebug = {
      session,
      send: (cmd) => session.send(cmd),
      state: () => session.getState(),
      setSkin: (id) => {
        const s = normalizeSkinId(id);
        if (!s) throw new Error(`[hub] unknown skin: ${id}`);
        setSkin(s);
      },
      jump,
      get seed() {
        return session.debug.seed;
      },
      get skin() {
        return host.get().requested;
      },
      get layout() {
        const s = host.get();
        return s.active?.module.theme.layout ?? skinEntry(s.requested).layout;
      },
      skins: SKINS.map((s) => s.id),
      get preset() {
        return host.get().preset;
      },
      setPreset,
      setMood: (mood) => host.setMood(mood),
      status: () => {
        const s = host.get();
        return {
          requested: s.requested,
          ...(s.active ? { active: s.active.entry.id } : {}),
          fallback: s.active?.fallback ?? null,
          ready: s.ready,
          ...(s.error || s.active?.error ? { error: s.error ?? s.active?.error } : {}),
        };
      },
      ready: async () => {
        await jumpDone.current;
        await host.idle();
        await session.presentation.idle();
      },
      nextSkin,
      renderer: () => host.get().renderer,
      playScript,
      quickSave,
      quickLoad,
    };
    window.__luprodo = api;
    return () => {
      if (window.__luprodo === api) delete window.__luprodo;
    };
  }, [session, host, setSkin, setPreset, nextSkin, jump, playScript, quickSave, quickLoad]);

  useEffect(() => {
    document.documentElement.lang = route.lang;
    document.title = t('ui.hub.title');
  }, [route.lang, t]);

  const worldToScreen = useCallback<WorldToScreen>(
    (p) => {
      const s = host.get();
      return s.ready && s.renderer ? s.renderer.worldToScreen(p) : OFFSCREEN;
    },
    [host],
  );
  const settings = useMemo(() => {
    void uiEpoch;
    return { ...uiSettings.current };
  }, [uiEpoch]);
  const chalk = useChalk(session, match, host, worldRef);
  const rematchBlocked = useSyncExternalStore(match?.room.subscribe ?? noRoomSubscription, () => {
    if (!match?.room.isHost) return undefined;
    const { lobby, offline, connection } = match.room.get();
    if (connection !== 'online' || offline.length) return t('ui.online.absent');
    return lobby && canLaunch(lobby, offline) ? undefined : t('ui.online.waiting');
  });
  const hub = useMemo<HubCallbacks>(
    () => ({
      ...chalk,
      onTurnFork: props.onTurnFork,
      onNextSkin: nextSkin,
      preset: hs.preset,
      onTogglePreset: nextSkin,
      npcSpeed,
      onCycleNpcSpeed: cycleNpcSpeed,
      onNewGame: match || props.towerGame ? undefined : (rules) => latest.current.onNewGame(rules),
      onMainMenu: () => latest.current.onHub(),
      ...(isBattleSim
        ? {
            battle: {
              returnTo: props.returnTo,
              ...(!props.towerGame && (!match || match.room.isHost)
                ? {
                    rematchBlocked,
                    rematch: () =>
                      match
                        ? match.room.rematch()
                        : latest.current.onNewGame(session.getState().houseRules, nextBattleSeed(session.debug.seed)),
                  }
                : {}),
              lobby: () => (match?.room.isHost ? match.room.returnToLobby() : latest.current.onExit()),
            },
          }
        : {}),
      onQuickSave: match || isBattleSim ? undefined : quickSave,
      onQuickLoad: match || isBattleSim ? undefined : quickLoad,
      onOpenSaves: match || isBattleSim ? undefined : () => setSavesOpen(true),
      canQuickLoad,
      onSettingsChange: (s: UiSettings) => {
        uiSettings.current = s;
        saveAudioSettings(audio, s);
        if (latest.current.route.lang !== s.lang) latest.current.onRoute({ lang: s.lang });
      },
    }),
    [
      chalk,
      rematchBlocked,
      props.onTurnFork,
      props.returnTo,
      props.towerGame,
      nextSkin,
      hs.preset,
      npcSpeed,
      cycleNpcSpeed,
      quickSave,
      quickLoad,
      canQuickLoad,
      isBattleSim,
      session,
      match,
      audio,
    ],
  );
  // Keep the badge in the scaled HUD grid, below the active skin's controls and inspected target.
  const skinUi = hs.active?.module.ui;
  const overrides = useMemo(
    () =>
      match
        ? { ...skinUi, TopBar: OnlineTopBar, PauseMenu: OnlinePause }
        : { ...skinUi, EndScreen: LocalEndScreen, PauseMenu: LocalPause },
    [match, skinUi],
  );
  const onlineHudValue = useMemo(
    () => (match ? { Controls: skinUi?.TopBar ?? TopBar, room: match.room, t, onExit: props.onExit } : null),
    [match, skinUi?.TopBar, t, props.onExit],
  );
  const name = t(entry.titleKey);

  return (
    <div className={`gh gh--${layout}`} data-game data-skin={hs.requested} data-ready={hs.ready ? '1' : '0'}>
      <div className="gh-world" ref={worldRef} data-lp-world />
      {hs.ready || hs.error ? null : (
        <div className="gh-veil" role="status">
          {t('ui.game.loading', { name })}
        </div>
      )}
      {route.ui ? (
        <OnlineHud.Provider value={onlineHudValue}>
          <NextEntry.Provider value={props.onAdvance}>
            <LocalLoad.Provider value={loadFromRecord}>
              <GameUI
                key={`ui-${uiEpoch}`}
                session={session}
                layout={layout}
                preset={hs.preset}
                onTogglePreset={nextSkin}
                npcSpeed={npcSpeed}
                onCycleNpcSpeed={cycleNpcSpeed}
                dialogueMode={hs.active?.module.theme.dialogueMode}
                {...(hs.active?.module.theme.portraitStyle
                  ? { portraitStyle: hs.active.module.theme.portraitStyle }
                  : {})}
                {...(overrides ? { overrides } : {})}
                worldToScreen={worldToScreen}
                onRenderedFrame={hs.ready ? hs.renderer?.onRenderedFrame : undefined}
                assetsBase={ASSETS_BASE}
                settings={settings}
                captureKeyboard={!confirmation && !(savesOpen && !match && !isBattleSim)}
                hub={hub}
              />
            </LocalLoad.Provider>
          </NextEntry.Provider>
        </OnlineHud.Provider>
      ) : null}
      {hs.ready && hs.active?.fallback ? (
        <div
          className="gh-badge"
          data-fallback={hs.active.fallback}
          title={t(`ui.game.reason.${hs.active.fallback}`, { error: hs.active.error ?? '' })}
        >
          {t(hs.active.fallback === 'missing' ? 'ui.game.fallback' : 'ui.game.failed', { name })}
        </div>
      ) : null}
      {hs.error ? (
        <SkinError
          t={t}
          name={name}
          error={hs.error}
          onRetry={() => setSkin(hs.requested)}
          onExit={() => latest.current.onExit()}
        />
      ) : null}
      {saveToast ? (
        <div
          key={`toast-${saveToast.id}`}
          className={`gh-toast ${saveToast.tone === 'warn' ? 'gh-toast--warn' : ''}`}
          role="status"
          data-save-toast={saveToast.tone}
        >
          {saveToast.text}
        </div>
      ) : null}
      {!savesOpen && !isBattleSim && (notice || goal) && (
        <div className="gh-toast gh-toast--warn" style={{ zIndex: 42, maxWidth: '80%', textAlign: 'center' }}>
          {notice && (
            <div role="status" data-save-warning>
              {notice}{' '}
              <button
                type="button"
                className="gh-error__primary"
                style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                onClick={exportBackup}
              >
                {wt(route.lang, 'download')}
              </button>
            </div>
          )}
          {goal && <CaravanObjective goal={goal} lang={route.lang} />}
        </div>
      )}
      {confirmation && (
        <ConfirmAction request={confirmation} cancel={t('ui.saves.cancel')} close={() => setConfirmation(undefined)} />
      )}
      {savesOpen && !match && !isBattleSim ? (
        <SaveSlotsModal
          lang={route.lang}
          mode={ended ? 'load' : 'manage'}
          warning={notice}
          onBackup={exportBackup}
          onClose={() => setSavesOpen(false)}
          onSaveToSlot={saveToSlot}
          onLoad={(rec) => {
            setSavesOpen(false);
            loadFromRecord(rec);
          }}
          onChanged={() => setCanQuickLoad(latestSave(defaultSaveStorage()) !== null)}
        />
      ) : null}
      {match && !route.ui && <OnlineBadge room={match.room} t={t} onExit={props.onExit} />}
      {import.meta.env.DEV && dev && !match ? (
        <DevOverlay
          session={session}
          host={hs}
          lang={route.lang}
          hubT={t}
          onJump={(cp) => void jump(cp)}
          preset={hs.preset}
          onPreset={setPreset}
          onStep={() => void playScript(1)}
          onExit={() => latest.current.onExit()}
        />
      ) : null}
    </div>
  );
}

function CaravanObjective({ goal, lang }: { goal: NonNullable<ReturnType<typeof caravanGoal>>; lang: Lang }) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      style={{
        pointerEvents: 'auto',
        cursor: 'pointer',
        color: 'inherit',
        background: 'transparent',
        border: 0,
        font: 'inherit',
        padding: 5,
      }}
      onClick={() => setCollapsed(!collapsed)}
    >
      {collapsed ? `▸ ${wt(lang, 'goal')}` : `▾ ${wt(lang, goal)}`}
    </button>
  );
}

const LocalLoad = createContext<((record: SaveRecord) => void) | null>(null);
const NextEntry = createContext<(() => boolean) | null>(null);

/** During an AI turn even a stale movement selection must not eat Escape. */
function LocalPause(slot: SlotProps) {
  const { session, hub, setWindows, store, captureKeyboard } = useUi();
  const { pause } = useWindows();
  const paused = pause || captureKeyboard === false;
  useEffect(() => {
    if (!paused) return;
    session.setAutoAi?.(false);
    return () => session.setAutoAi?.(true);
  }, [paused, session]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        (e.code !== 'Escape' && e.key !== 'Escape') ||
        e.defaultPrevented ||
        e.repeat ||
        isTypingTarget(e.target) ||
        hub.chalkKind ||
        document.querySelector('[data-save-slots-modal], .confirm-action[open]') ||
        document.querySelector('.lp-tip.is-pinned')
      )
        return;
      const ui = store.get();
      // Let GameUI dismiss even a non-modal end-turn reminder before Escape can pause presentation.
      if (ui.confirmation) return;
      const s = session.getState();
      const actor = s.combat?.turn.actorId;
      if (
        !actor ||
        s.mode !== 'combat' ||
        s.pendingReaction ||
        session.turnFork?.comparison ||
        ui.focusRoll ||
        ui.pinnedHover ||
        Object.values(ui.windows).some(Boolean)
      )
        return;
      if (s.entities[actor]?.controller !== 'ai' && session.presentation.isIdle()) return;
      if (session.input.mode.kind === 'targeting') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setWindows((w) => ({ ...w, pause: true }));
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [session, hub.chalkKind, store, setWindows]);
  return <PauseMenu {...slot} />;
}

/** Chapter resume is local to the result sheet. F8 and pause keep Quick Load. */
function LocalEndScreen(slot: SlotProps) {
  const { session, hub } = useUi();
  const t = useT();
  const load = useContext(LocalLoad);
  const advance = useContext(NextEntry);
  const [failed, setFailed] = useState(false);
  const tr = hubT(t.lang);
  const battle = hub.battle;
  const ended = useSessionValue((_, s) => s.getState().mode === 'ended');
  const [target, setTarget] = useState<SaveRecord | null>(null);
  useLayoutEffect(() => {
    if (!ended || battle) return;
    const refresh = () => setTarget(latestChapterSave(defaultSaveStorage(), session.getState().scenarioId));
    const changed = (event: StorageEvent) => {
      if (!event.key || event.key === SAVE_INDEX_KEY) refresh();
    };
    refresh();
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [ended, session, battle]);
  if (battle) {
    if (!hub.onNewGame) return <EndScreen {...slot} />;
    return (
      <EndScreen
        {...slot}
        rematchLabel={wt(t.lang, 'rematch')}
        replay={
          <Btn title={session.debug.seed} onClick={() => hub.onNewGame?.(session.getState().houseRules)}>
            {wt(t.lang, 'replay')}
          </Btn>
        }
      />
    );
  }
  const detail = ended ? receiptOffer(session.getState(), session.debug.events()) : null;
  const resume = () => {
    const current = latestChapterSave(defaultSaveStorage(), session.getState().scenarioId);
    if (!target || !current || current.slot !== target.slot || current.savedAt !== target.savedAt) hub.onOpenSaves?.();
    else load?.(current);
  };
  const label = target
    ? wt(t.lang, 'resume', { save: formatSaveMeta(target, t.lang, hubT(t.lang)) })
    : wt(t.lang, 'choose');
  return (
    <EndScreen {...slot} resume={{ label, onClick: resume }}>
      {advance && nextEchoEpisode(session.getState()) && (
        <div style={{ textAlign: 'center' }}>
          <p>{tr('ui.hub.echoCarry')}</p>
          <Btn variant="primary" onClick={() => setFailed(!advance())}>
            {tr('ui.hub.echoNext')}
          </Btn>
          {failed && <p role="alert">{tr('ui.hub.echoRetry')}</p>}
        </div>
      )}
      {detail && <ReceiptButton detail={detail} lang={t.lang} />}
    </EndScreen>
  );
}

function ReceiptButton({ detail, lang }: { detail: 'standard' | 'flourRuse'; lang: Lang }) {
  const [result, setResult] = useState<SaveWriteResult>();
  return (
    <div style={{ textAlign: 'center' }}>
      {!result?.ok && <Btn onClick={() => setResult(takeReceipt(detail))}>{wt(lang, 'take')}</Btn>}
      <div role="status">
        {result &&
          (result.ok
            ? `${wt(lang, 'taken')}${result.storage === 'memory' ? ` · ${wt(lang, 'temporary')}` : ''}`
            : wt(lang, result.reason === 'quotaExceeded' ? 'quotaStorage' : 'unavailable'))}
      </div>
    </div>
  );
}

interface BadgeProps {
  room: OnlineRoom;
  t: Translate;
  onExit(): void;
}
const OnlineHud = createContext<(BadgeProps & { Controls: ComponentType<SlotProps> }) | null>(null);

function OnlinePause(slot: SlotProps) {
  const { hub, setWindows } = useUi();
  const { pause, settings } = useWindows();
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  useModalFocus(ref, !!pause && !settings && !!hub.battle);
  if (!pause || settings || !hub.battle) return <PauseMenu {...slot} />;
  return (
    <div className="lp-modal">
      <nav
        ref={ref}
        tabIndex={-1}
        className="lp-pause lp-frame"
        role="dialog"
        aria-modal="true"
        aria-label={t('ui.menu.pause')}
      >
        <h2 className="lp-title lp-pause__title">{t('ui.menu.pause')}</h2>
        <Btn variant="primary" onClick={() => setWindows((w) => ({ ...w, pause: false }))} hotkey="Esc">
          {t('ui.menu.resume')}
        </Btn>
        {hub.battle.rematch && (
          <Btn onClick={hub.battle.rematch} disabled={!!hub.battle.rematchBlocked}>
            {t('ui.endScreen.rematch')}
            {hub.battle.rematchBlocked && ` · ${hub.battle.rematchBlocked}`}
          </Btn>
        )}
        <Btn onClick={hub.battle.lobby}>{t('ui.endScreen.lobby')}</Btn>
        <Btn onClick={() => setWindows((w) => ({ ...w, settings: true }))}>{t('ui.menu.settings')}</Btn>
        <Btn onClick={() => hub.onNextSkin?.()} hotkey="F9">
          {t('ui.menu.nextSkin')}
        </Btn>
        <Btn variant="ghost" onClick={() => hub.onMainMenu?.()}>
          {t('ui.menu.mainMenu')}
        </Btn>
      </nav>
    </div>
  );
}

function OnlineTopBar(slot: SlotProps) {
  const hud = useContext(OnlineHud);
  if (!hud) return null;
  const { Controls, ...badge } = hud;
  return (
    <div className="gh-online-stack">
      <Controls {...slot} />
      <OnlineBadge {...badge} />
    </div>
  );
}

function OnlineBadge({ room, t, onExit }: BadgeProps) {
  const { connection, turn, lobby, offline, route, countdown, canSkip, retryReaction } = useSyncExternalStore(
    room.subscribe,
    room.get,
  );
  const [confirm, setConfirm] = useState(false);
  const indicator = offline.length && turn !== 'ended' ? 'absent' : turn;
  return (
    <div className="gh-online" data-connection={connection} data-turn={indicator}>
      <strong title={t('ui.online.code')}>
        {lobby?.roomId ? formatCode(lobby.roomId, lobby.roomId.length / 2) : ''}
      </strong>
      <span role="status">
        {t(`ui.online.${connection === 'online' ? route : connection}`)}
        {connection === 'online' && <b>{t(`ui.online.${turn}`)}</b>}
        {countdown !== undefined && <b>{t('ui.online.decline', { n: countdown })}</b>}
      </span>
      {retryReaction && (
        <button type="button" onClick={() => room.retryReaction()}>
          {t.lang === 'ru' ? 'Не удалось отклонить реакцию · Повторить' : 'Could not decline reaction · Retry'}
        </button>
      )}
      {canSkip && (
        <div className="gh-online-confirm">
          <button type="button" onClick={() => room.skipTurn()}>
            {t('ui.online.skip')}
          </button>
        </div>
      )}
      {confirm ? (
        <div className="gh-online-confirm">
          <button className="gh-online-leave" type="button" onClick={onExit}>
            {t('ui.online.leave')}
          </button>
          <button type="button" onClick={() => setConfirm(false)}>
            {t('ui.online.cancel')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          aria-label={t('ui.online.leave')}
          title={t('ui.online.leave')}
          onClick={() => setConfirm(true)}
        >
          ×
        </button>
      )}
    </div>
  );
}

/** Стиль не запустился (даже запасной рендер): что случилось и куда дальше — повторить или в меню. */
function SkinError(props: { t: Translate; name: string; error: string; onRetry(): void; onExit(): void }) {
  const { t } = props;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="gh-error" role="alert" aria-labelledby="gh-error-title" data-game-error>
      <h2 id="gh-error-title" className="gh-error__title">
        {t('ui.game.error', { name: props.name })}
      </h2>
      <p className="gh-error__hint">{t('ui.game.errorHint')}</p>
      <code className="gh-error__detail">{props.error}</code>
      <div className="gh-error__btns">
        <button type="button" className="gh-error__primary" ref={first} onClick={props.onExit} data-error-hub>
          {t('ui.game.toHub')}
        </button>
        <button type="button" onClick={props.onRetry} data-error-retry>
          {t('ui.game.retry')}
        </button>
      </div>
    </div>
  );
}
