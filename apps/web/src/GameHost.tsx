/**
 * Игра в хабе: одна сессия (`createGameSession`) + рендер текущего скина (`SkinHost`) + `<GameUI>` с раскладкой и
 * оверрайдами скина. F9 (через `session.input` → намерение `nextSkin` → `hub.onNextSkin`) меняет атмосферу без потери
 * состояния. `window.__luprodo` — debug API (контракты §10) и расширения хаба для e2e.
 *
 * Порядок подписок важен: `<GameUI>` — дочерний элемент, его эффекты идут раньше эффектов `GameView`, поэтому UI
 * первым подписан на `input.onIntent` и получает удержанные намерения контрольной точки (окна инвентаря и листа).
 * При смене атмосферы `<GameUI>` не пересоздаётся (окна и настройки остаются); при `jump` — пересоздаётся (см. `jump`).
 */
import type { BattleConfig, CheckpointId, CursorKind, LuprodoDebugGlobal } from '@luprodo/game';
import type { Renderer, SkinId, UiLayoutId } from '@luprodo/render-core';
import type { HouseRules } from '@luprodo/rules';
import {
  Btn,
  createT,
  DEFAULT_SETTINGS,
  GameUI,
  type HubCallbacks,
  isTypingTarget,
  type Lang,
  type NpcSpeedMultiplier,
  nextNpcSpeed,
  PauseMenu,
  type SlotProps,
  TopBar,
  type Translate,
  type UiSettings,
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
import { attachUnlock, GameAudio, volumesFromSettings } from './audio';
import { ASSETS_BASE } from './baseUrl';
import type { OnlineMatch, OnlineRoom } from './battle/onlineRoom';
import { DevOverlay } from './devOverlay';
import { hubT } from './i18n/hubT';
import { SaveSlotsModal } from './SaveSlotsModal';
import {
  AUTOSAVE_SLOT,
  defaultSaveStorage,
  latestSave,
  loadGame,
  QUICKSAVE_SLOT,
  SAVE_INDEX_KEY,
  type SaveRecord,
  type SaveSlotId,
  saveGame,
} from './saves';
import { createGameSession, type HubGame } from './session';
import { SkinHost } from './skinHost';
import { type AnySkin, type FallbackReason, fallbackSkin, loadSkin, SKINS, skinEntry } from './skins';
import { type AtmospherePreset, type GameRoute, normalizeSkinId } from './url';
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
  route: GameRoute;
  initialSave?: SaveRecord;
  battleConfig?: BattleConfig;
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
    return parseNpcSpeed(window.localStorage.getItem(NPC_SPEED_STORAGE_KEY));
  } catch {
    return 1;
  }
}

function writeSavedNpcSpeed(mult: NpcSpeedMultiplier): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(NPC_SPEED_STORAGE_KEY, String(mult));
  } catch {
    // Хранилище недоступно — пропускаем без ошибки.
  }
}

function partyNamesFor(session: HubGame['session'], lang: Lang): string[] {
  const ct = createT(lang, session.content.loc as Partial<Record<Lang, Record<string, string>>>);
  return session.getState().party.members.map((id) => {
    const p = session.vm.portrait(id);
    return p ? ct(p.name) : id;
  });
}

const isCss = (f: string) => /\.css([?#]|$)/.test(f);
function deadlineTimer(ms: number): { promise: Promise<void>; cancel(): void } {
  let id: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<void>((resolve) => {
    id = setTimeout(() => {
      id = undefined;
      resolve();
    }, ms);
  });
  return {
    promise,
    cancel() {
      if (id !== undefined) {
        clearTimeout(id);
        id = undefined;
      }
    },
  };
}

/**
 * Тема скина: новые `<link>` (`cssUrl`, css-шрифты) грузятся до снятия старых — без кадра без стилей; затем шрифты
 * по именам семейств (`document.fonts.load`). Всё вместе — не дольше `THEME_WAIT_MS`: тема не держит смену стиля.
 */
async function applyTheme(theme: AnySkin['theme']): Promise<void> {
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
        el.addEventListener('load', () => done(), { once: true });
        el.addEventListener('error', () => done(), { once: true });
      }),
    );
    el.href = abs;
    head.append(el);
  }
  const deadline = deadlineTimer(THEME_WAIT_MS);
  try {
    await Promise.race([Promise.all(loads), deadline.promise]);
    for (const el of old) if (!keep.has(el)) el.remove();
    const families = (theme.fonts ?? []).filter((f) => !isCss(f));
    if (families.length > 0 && document.fonts)
      await Promise.race([
        Promise.all(families.map((f) => document.fonts.load(`1em "${f}"`).catch(() => undefined))),
        deadline.promise,
      ]);
  } finally {
    deadline.cancel();
  }
}

function clearTheme() {
  for (const el of document.head.querySelectorAll('link[data-skin-theme]')) el.remove();
}

export function GameHost(props: GameHostProps) {
  const [game, setGame] = useState(() => ({
    n: 0,
    hub:
      props.match?.game ??
      createGameSession({
        cp: props.route.cp,
        ...(props.route.scenario ? { scenarioId: props.route.scenario } : {}),
        ...(props.route.seed ? { seed: props.route.seed } : {}),
        ...(props.initialSave ? { saveState: props.initialSave.state } : {}),
        ...(props.battleConfig ? { battleConfig: props.battleConfig } : {}),
        autoAi: false,
      }),
  }));
  const newGame = useCallback(
    (houseRules: HouseRules) => {
      if (props.match) return props.onExit();
      const hub = props.battleConfig
        ? createGameSession({
            cp: props.route.cp,
            battleConfig: { ...props.battleConfig, houseRules },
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
      if (!props.battleConfig) props.onRoute({ cp: 'start' });
    },
    [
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
      const cp: CheckpointId = rec.mode === 'combat' ? 'combat' : 'start';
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
  return <GameView key={game.n} game={game.hub} {...props} onNewGame={newGame} onLoadSave={loadSave} />;
}

function GameView(
  props: GameHostProps & {
    game: HubGame;
    onNewGame(houseRules: HouseRules): void;
    onLoadSave(record: SaveRecord): void;
  },
) {
  const { game, route, match } = props;
  const { session } = game;
  const worldRef = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [dev, setDev] = useState(import.meta.env.DEV && route.dev);
  const [npcSpeed, setNpcSpeed] = useState<NpcSpeedMultiplier>(() => readSavedNpcSpeed());
  const script = useRef<{ cp: CheckpointId | undefined; i: number }>({ cp: session.debug.checkpoint, i: 0 });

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
          applyTheme,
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
    (preset: AtmospherePreset) => {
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
  const jump = useCallback((cp: CheckpointId): Promise<void> => {
    if (latest.current.match) return Promise.resolve();
    const p = new Promise<void>((done) => jumps.current.push({ cp, done }));
    jumpDone.current = p;
    setUiEpoch((e) => e + 1);
    return p;
  }, []);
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
      while (played < n && script.current.i < steps.length) {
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
    [session, game],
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
      offPointer();
      ro.disconnect();
      host.dispose();
      session.dispose?.();
      clearTheme();
    };
  }, [host, session]);

  // Курсор мира и намерения камеры (после `<GameUI>`: он подписан первым).
  useEffect(() => {
    const world = worldRef.current;
    const offInput = session.input.subscribe((s) => {
      if (world) world.style.cursor = CURSOR[s.cursor] ?? 'default';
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
  const uiSettings = useRef<Partial<UiSettings>>({ lang: route.lang });
  const audioRef = useRef<GameAudio | null>(null);
  const isBattleSim = Boolean(props.battleConfig);
  const [canQuickLoad, setCanQuickLoad] = useState<boolean>(
    () => !isBattleSim && latestSave(defaultSaveStorage()) !== null,
  );
  const [savesOpen, setSavesOpen] = useState(false);
  const savesOpenRef = useRef(savesOpen);
  savesOpenRef.current = savesOpen;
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

  // WebAudio: один контроллер на игровую сессию, разблокировка по первому жесту,
  // разделённая озвучка: `start` (каст/движение/начало) и `impact` (попадание/промах/лечение/смерть/итог).
  useEffect(() => {
    const audio = new GameAudio({
      volumes: volumesFromSettings({ volume: uiSettings.current.volume ?? DEFAULT_SETTINGS.volume }),
      atmosphere: host.get().preset,
    });
    audioRef.current = audio;
    const detachUnlock = attachUnlock(audio, window);
    const offAudio = session.presentation.subscribe((p) => {
      if (p.phase === 'start') audio.onEvents(p.events, { phase: 'start' });
      else if (p.phase === 'impact') audio.onEvents(p.events, { phase: 'impact' });
    });
    return () => {
      offAudio();
      detachUnlock();
      audio.dispose();
      if (audioRef.current === audio) audioRef.current = null;
    };
  }, [session, host]);
  useEffect(() => {
    audioRef.current?.setAtmosphere(hs.preset);
  }, [hs.preset]);

  // Включаем тактический ИИ только после готовности рендера (или ошибки), чтобы ходы врагов не шли до монтажа WebGL и звука.
  useEffect(() => {
    if (hs.ready || hs.error) {
      if (match) match.room.rendererReady(match.matchId);
      else session.setAutoAi?.(true);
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

  // Автосейв при начале боя, новом раунде и победе (в симуляторе не перезаписываем слот кампании).
  useEffect(() => {
    if (isBattleSim) return;
    return session.onEvents((events) => {
      const isVictory = events.some((e) => e.t === 'combatEnded' && e.result === 'victory');
      const shouldSave = isVictory || events.some((e) => e.t === 'combatStarted' || e.t === 'roundStarted');
      if (!shouldSave) return;
      if (events.some((e) => e.t === 'combatEnded' && e.result === 'defeat')) return;
      const st = session.getState();
      if (!isVictory && st.mode === 'ended') return;
      try {
        saveGame(defaultSaveStorage(), AUTOSAVE_SLOT, st, {
          preset: host.get().preset,
          title: st.mapId,
          ...(st.scenarioId ? { scenarioId: st.scenarioId } : {}),
          partyNames: partyNamesFor(session, latest.current.route.lang),
        });
        setCanQuickLoad(true);
      } catch {
        // Хранилище недоступно или переполнено — не мешаем игре.
      }
    });
  }, [session, host, isBattleSim]);
  useEffect(() => {
    // Probing save storage writes a key. Don't echo those writes (or seat journals) between tabs.
    if (isBattleSim) return;
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === SAVE_INDEX_KEY) setCanQuickLoad(latestSave(defaultSaveStorage()) !== null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isBattleSim]);

  const saveToSlot = useCallback(
    (slot: SaveSlotId): SaveRecord | null => {
      if (latest.current.match || latest.current.battleConfig) return null;
      const lang = latest.current.route.lang;
      const tr = hubT(lang);
      const st = session.getState();
      if (st.mode === 'ended') {
        showSaveToast(tr('ui.game.saveUnavailable'), 'warn');
        return null;
      }
      try {
        const rec = saveGame(defaultSaveStorage(), slot, st, {
          preset: host.get().preset,
          title: st.mapId,
          ...(st.scenarioId ? { scenarioId: st.scenarioId } : {}),
          partyNames: partyNamesFor(session, lang),
        });
        setCanQuickLoad(true);
        showSaveToast(tr('ui.game.saved'), 'ok');
        return rec;
      } catch {
        showSaveToast(tr('ui.game.saveFailed'), 'warn');
        return null;
      }
    },
    [session, host, showSaveToast],
  );

  const quickSave = useCallback((): SaveRecord | null => saveToSlot(QUICKSAVE_SLOT), [saveToSlot]);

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
      setPreset(rec.preset);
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
    return loadFromRecord(rec);
  }, [loadFromRecord, showSaveToast]);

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
  const hub = useMemo<HubCallbacks>(
    () => ({
      onNextSkin: nextSkin,
      preset: hs.preset,
      onTogglePreset: nextSkin,
      npcSpeed,
      onCycleNpcSpeed: cycleNpcSpeed,
      onNewGame: match ? undefined : (rules) => latest.current.onNewGame(rules),
      onMainMenu: () => latest.current.onHub(),
      ...(isBattleSim
        ? {
            battle: {
              ...(!match || match.room.isHost
                ? {
                    rematch: () =>
                      match ? match.room.rematch() : latest.current.onNewGame(session.getState().houseRules),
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
        audioRef.current?.applySettings(s);
        latest.current.onRoute({ lang: s.lang });
      },
    }),
    [nextSkin, hs.preset, npcSpeed, cycleNpcSpeed, quickSave, quickLoad, canQuickLoad, isBattleSim, session, match],
  );
  // Keep the badge in the scaled HUD grid, below the active skin's controls and inspected target.
  const skinUi = hs.active?.module.ui;
  const overrides = useMemo(
    () => (match ? { ...skinUi, TopBar: OnlineTopBar, PauseMenu: OnlinePause } : skinUi),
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
          <GameUI
            key={`ui-${uiEpoch}`}
            session={session}
            layout={layout}
            preset={hs.preset}
            onTogglePreset={nextSkin}
            npcSpeed={npcSpeed}
            onCycleNpcSpeed={cycleNpcSpeed}
            dialogueMode={hs.active?.module.theme.dialogueMode}
            {...(hs.active?.module.theme.portraitStyle ? { portraitStyle: hs.active.module.theme.portraitStyle } : {})}
            {...(overrides ? { overrides } : {})}
            worldToScreen={worldToScreen}
            assetsBase={ASSETS_BASE}
            settings={settings}
            captureKeyboard={!(savesOpen && !match && !isBattleSim)}
            hub={hub}
          />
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
      {savesOpen && !match && !isBattleSim ? (
        <SaveSlotsModal
          lang={route.lang}
          mode="manage"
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
  if (!pause || settings || !hub.battle) return <PauseMenu {...slot} />;
  return (
    <div className="lp-modal">
      <nav className="lp-pause lp-frame" role="dialog" aria-modal="true" aria-label={t('ui.menu.pause')}>
        <h2 className="lp-title lp-pause__title">{t('ui.menu.pause')}</h2>
        <Btn variant="primary" onClick={() => setWindows((w) => ({ ...w, pause: false }))} hotkey="Esc">
          {t('ui.menu.resume')}
        </Btn>
        {hub.battle.rematch && <Btn onClick={hub.battle.rematch}>{t('ui.endScreen.rematch')}</Btn>}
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
  const { connection, turn, lobby, offline, route, countdown, canSkip } = useSyncExternalStore(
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
