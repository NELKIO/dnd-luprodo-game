/// <reference types="vite/client" />
/** Между страницами — pushState, настройки меню и игры — replaceState. */
import type { BattleConfig, CharacterDraft } from '@luprodo/game';
import type { MapDef } from '@luprodo/rules';
import { ArtProvider, applyVisualStyle, currentVisualStyle, readVisualStyle } from '@luprodo/ui';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { attachUiSounds, attachUnlock, createAppAudio, type GameAudio } from './audio';
import { ASSETS_BASE, initAssetCssVars } from './baseUrl';
import { createMapPlaytest, findCustomArena } from './battle/customArenas';
import type { OnlineMatch } from './battle/onlineRoom';
import { DirtyRoute, type LeaveGuard } from './dirtyRoute';
import { ErrorBoundary } from './ErrorBoundary';
import type { RoutePatch } from './GameHost';
import { Hub } from './Hub';
import './styles/visualStyles.css';
import type { SaveRecord } from './saves';
import type { HubGame } from './session';
import {
  ATMOSPHERE_KEY,
  type AtmospherePreset,
  DEFAULT_SKIN,
  type GameRoute,
  type Lang,
  parseRoute,
  type RoomInvite,
  type Route,
  routeSearch,
  savedAtmosphere,
  selectAtmosphere,
  systemHubPreset,
} from './url';

function searchForRoute(route: Route) {
  const preview = new URLSearchParams(window.location.search);
  let search = routeSearch(route);
  if (preview.has('style')) search += `&style=${currentVisualStyle()}`;
  const mood = preview.get('mood');
  if (mood) search += `&mood=${encodeURIComponent(mood)}`;
  return search;
}

const TowerScreen = lazy(() => import('./tower/TowerScreen').then((m) => ({ default: m.TowerScreen })));
const MapEditorScreen = lazy(() => import('./mapEditor/MapEditorScreen').then((m) => ({ default: m.MapEditorScreen })));
const ExamBoard = lazy(() => import('./exams/ExamBoard').then((m) => ({ default: m.ExamBoard })));
const DmDesk = lazy(() => import('./dm/DmDesk').then((m) => ({ default: m.DmDesk })));
const DmProjector = lazy(() => import('./dm/DmProjector').then((m) => ({ default: m.DmProjector })));
const GameHost = lazy(() => import('./GameHost').then((m) => ({ default: m.GameHost })));
const CharacterCreator = lazy(() =>
  import('./creator/CharacterCreator').then((m) => ({ default: m.CharacterCreator })),
);
const BattleLobby = lazy(() => import('./battle/BattleLobby').then((m) => ({ default: m.BattleLobby })));

function OnlineGame({
  audio,
  match,
  lang,
  leave,
  onHub,
  onLang,
}: {
  audio: GameAudio;
  match: OnlineMatch;
  lang: Lang;
  leave(): void;
  onHub(): void;
  onLang(lang: Lang): void;
}) {
  const [route, setRoute] = useState<GameRoute>(() => ({
    page: 'game',
    skin: DEFAULT_SKIN,
    cp: 'combat',
    lang,
    ui: true,
    dev: false,
    sim: true,
    preset: match.config.preset,
    seed: match.config.seed,
  }));
  return (
    <GameHost
      audio={audio}
      match={match}
      battleConfig={match.config}
      route={route}
      onExit={leave}
      onHub={onHub}
      onRoute={(patch) => {
        setRoute((r) => ({ ...r, ...patch }));
        if (patch.lang) onLang(patch.lang);
      }}
    />
  );
}

/** Preserve the live desk, editor history and tower archive while playing a local encounter. */
function AcademyScreen({
  page,
  lang,
  audio,
  onBack,
  onLang,
  onPlaytestHub,
}: {
  onPlaytestHub(): void;
  page: 'tower' | 'map-editor' | 'dm';
  lang: Lang;
  audio: GameAudio;
  onBack(): void;
  onLang(lang: Lang): void;
}) {
  const [battle, setBattle] = useState<{
    route: GameRoute;
    config: BattleConfig;
    towerGame?: HubGame;
    customMap?: MapDef;
  }>();
  function launch(config: BattleConfig, options?: { towerGame?: HubGame; customMap?: MapDef }) {
    setBattle({
      config,
      ...options,
      route: {
        page: 'game',
        skin: DEFAULT_SKIN,
        cp: 'combat',
        lang,
        ui: true,
        dev: false,
        sim: true,
        preset: config.preset,
        seed: config.seed,
      },
    });
  }
  function leave() {
    setBattle(undefined);
    audio.setScene(page === 'dm' ? null : 'prep', null);
  }
  return (
    <>
      <div hidden={!!battle}>
        {page === 'tower' ? (
          <TowerScreen
            lang={lang}
            onBack={onBack}
            onLang={onLang}
            onLaunchFloor={({ config, game }) => launch(config, { towerGame: game })}
          />
        ) : page === 'map-editor' ? (
          <MapEditorScreen
            lang={lang}
            onBack={onBack}
            onLang={onLang}
            suspended={!!battle}
            onPlaytestMap={(map) => launch(createMapPlaytest(map), { customMap: map })}
          />
        ) : (
          <DmDesk lang={lang} onLaunch3D={(config) => launch(config)} />
        )}
      </div>
      {battle && (
        <Suspense fallback={null}>
          <GameHost
            audio={audio}
            route={battle.route}
            battleConfig={battle.config}
            customMap={battle.customMap}
            towerGame={battle.towerGame}
            returnTo={page}
            onExit={leave}
            onHub={onPlaytestHub}
            onRoute={(patch) => {
              setBattle((prev) => prev && { ...prev, route: { ...prev.route, ...patch } });
              if (patch.lang && page !== 'dm') onLang(patch.lang);
            }}
            onBattleRestart={(config) => setBattle((prev) => prev && { ...prev, config })}
          />
        </Suspense>
      )}
    </>
  );
}

const SIM_BATTLE_KEY = 'luprodo.activeSimBattle.v1';

interface LocalBattle {
  config: BattleConfig;
  customMap?: MapDef;
}

function readStoredSimBattle(): LocalBattle | undefined {
  try {
    const raw = window.sessionStorage.getItem(SIM_BATTLE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as BattleConfig | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.arenaId !== 'string') return undefined;
    const customMap = findCustomArena(parsed.arenaId);
    if (parsed.arenaId.startsWith('custom_') && !customMap) return undefined;
    return { config: parsed, customMap };
  } catch {
    return undefined;
  }
}

function writeStoredSimBattle(cfg: BattleConfig | undefined): void {
  try {
    if (cfg) window.sessionStorage.setItem(SIM_BATTLE_KEY, JSON.stringify(cfg));
    else window.sessionStorage.removeItem(SIM_BATTLE_KEY);
  } catch {
    // Private mode / blocked sessionStorage
  }
}

function currentRoute(): { route: Route; battle?: LocalBattle } {
  const route = parseRoute(window.location.search);
  if (route.page !== 'game' || !route.sim) return { route };
  const battle = readStoredSimBattle();
  return battle && (!route.seed || route.seed === battle.config.seed)
    ? { route, battle }
    : { route: { page: 'battle', lang: route.lang } };
}

function App() {
  const guard = useRef<LeaveGuard | null>(null);
  return (
    <DirtyRoute.Provider value={guard}>
      <Routes guard={guard} />
    </DirtyRoute.Provider>
  );
}

function Routes({ guard }: { guard: React.RefObject<LeaveGuard | null> }) {
  const [{ route, battle }, setPage] = useState(currentRoute);
  const [chosenPreset, setChosenPreset] = useState(savedAtmosphere);
  const [systemPreset, setSystemPreset] = useState(systemHubPreset);
  const hubPreset = chosenPreset ?? systemPreset;
  useEffect(() => {
    const choose = (event: Event) => setChosenPreset((event as CustomEvent<AtmospherePreset>).detail);
    window.addEventListener(ATMOSPHERE_KEY, choose);
    return () => window.removeEventListener(ATMOSPHERE_KEY, choose);
  }, []);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof mq.addEventListener !== 'function') return;
    const onChange = (e: MediaQueryListEvent) => {
      setSystemPreset(e.matches ? 'twilight' : 'sakura');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const [audio] = useState(createAppAudio);
  useEffect(() => {
    const unlock = attachUnlock(audio, window);
    const ui = attachUiSounds(document, audio);
    return () => {
      ui();
      unlock();
      audio.dispose();
    };
  }, [audio]);
  useEffect(() => {
    if (route.page === 'hub') audio.setScene(`hub-${hubPreset}`, hubPreset);
    else if (
      route.page === 'battle' ||
      route.page === 'creator' ||
      route.page === 'tower' ||
      route.page === 'map-editor'
    )
      audio.setScene('prep', null);
  }, [route.page, hubPreset, audio]);
  const [initialSave, setInitialSave] = useState<SaveRecord | undefined>(undefined);
  const [lastBattleConfig, setLastBattleConfig] = useState<BattleConfig | undefined>(undefined);
  const [betaManual, setBetaManual] = useState(true);
  const [returnHero, setReturnHero] = useState<CharacterDraft>();
  const [navigation, setNavigation] = useState(0);
  const current = useRef(route);
  current.current = route;
  const historyIndex = useRef<number>(window.history.state?.luprodoIndex ?? 0);

  useEffect(() => {
    const history = window.history;
    history.replaceState({ ...history.state, luprodoIndex: historyIndex.current }, '');
    let restoring = false;
    const onPop = (event: PopStateEvent) => {
      const index = event.state?.luprodoIndex;
      if (restoring && index === historyIndex.current) {
        restoring = false;
        return;
      }
      restoring = false;
      const next = currentRoute();
      const previous = current.current;
      // A language/hash change keeps the editor mounted. The lobby, including its
      // embedded creator, is keyed by navigation and is remounted on traversal.
      const leaving = previous.page !== next.route.page || previous.page === 'battle';
      if (leaving && guard.current && !guard.current()) {
        // Traverse back to the existing entry: pushing instead would destroy Forward history.
        if (Number.isSafeInteger(index) && index !== historyIndex.current) {
          restoring = true;
          history.go(historyIndex.current - index);
        } else {
          // Older or external entries have no SPA position.
          history.pushState(
            { luprodoIndex: historyIndex.current },
            '',
            `${window.location.pathname}${searchForRoute(previous)}`,
          );
        }
        return;
      }
      if (Number.isSafeInteger(index)) historyIndex.current = index;
      if (new URLSearchParams(window.location.search).has('style')) applyVisualStyle(readVisualStyle());
      current.current = next.route;
      setNavigation((n) => n + 1);
      setInitialSave(undefined);
      setPage(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [guard]);

  const go = useCallback((next: Route, replace = false, launch?: LocalBattle) => {
    const search = searchForRoute(next);
    if (search !== window.location.search) {
      if (!replace) historyIndex.current++;
      window.history[replace ? 'replaceState' : 'pushState'](
        { luprodoIndex: historyIndex.current },
        '',
        `${window.location.pathname}${search}`,
      );
    }
    current.current = next;
    setPage((prev) => ({
      route: next,
      battle: next.page === 'game' && next.sim ? (launch ?? prev.battle) : undefined,
    }));
  }, []);

  const patchGame = useCallback(
    (patch: RoutePatch) => {
      const r = current.current;
      if (r.page === 'game') go({ ...r, ...patch }, true);
    },
    [go],
  );

  const onInvite = useCallback(
    (invite?: RoomInvite) => {
      const r = current.current;
      if (r.page === 'battle' && (r.room !== invite?.room || r.host !== invite?.host))
        go({ page: 'battle', lang: r.lang, ...invite }, true);
    },
    [go],
  );

  const toHub = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    go({ page: 'hub', lang: r.lang, credits: false });
  }, [go]);

  const toCreator = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    go({ page: 'creator', lang: r.lang });
  }, [go]);

  const toCreatorFromBattle = useCallback(
    (cfg: BattleConfig, manual: boolean) => {
      setLastBattleConfig(cfg);
      setBetaManual(manual);
      toCreator();
    },
    [toCreator],
  );

  const toBattle = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    go({ page: 'battle', lang: r.lang });
  }, [go]);

  const onContinue = useCallback(
    (record: SaveRecord) => {
      const r = current.current;
      const lang = r.lang;
      const scenario = record.state.scenarioId ?? record.scenarioId;
      setInitialSave(record);
      writeStoredSimBattle(undefined);
      go({
        page: 'game',
        skin: DEFAULT_SKIN,
        preset: record.preset,
        cp: record.mode === 'combat' ? 'combat' : 'start',
        ...(scenario ? { scenario } : {}),
        lang,
        ui: true,
        dev: false,
      });
    },
    [go],
  );

  const onStartBattle = useCallback(
    (cfg: BattleConfig, customMap?: MapDef) => {
      const r = current.current;
      const lang = r.lang;
      setInitialSave(undefined);
      setLastBattleConfig(cfg);
      setBetaManual(true);
      setReturnHero(undefined);
      writeStoredSimBattle(cfg);
      go(
        {
          page: 'game',
          skin: DEFAULT_SKIN,
          preset: cfg.preset,
          cp: 'combat',
          seed: cfg.seed,
          lang,
          ui: true,
          dev: false,
          sim: true,
        },
        false,
        { config: cfg, customMap },
      );
    },
    [go],
  );

  const onExitGame = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    if (r.page === 'game' && r.sim) {
      go({ page: 'battle', lang: r.lang });
    } else {
      go({ page: 'hub', lang: r.lang, credits: false });
    }
  }, [go]);

  if (route.page === 'exams')
    return (
      <Suspense fallback={null}>
        <ExamBoard audio={audio} lang={route.lang} onBack={toHub} onLang={(lang) => go({ ...route, lang }, true)} />
      </Suspense>
    );

  if (route.page === 'creator')
    return (
      <Suspense fallback={null}>
        <ArtProvider base={ASSETS_BASE} style="painted" pixelate={false}>
          <CharacterCreator
            lang={route.lang}
            onBack={toHub}
            onBattle={(hero) => {
              setReturnHero(hero);
              toBattle();
            }}
            onLang={(lang) => go({ ...route, lang }, true)}
          />
        </ArtProvider>
      </Suspense>
    );

  if (route.page === 'battle')
    return (
      <Suspense fallback={null}>
        <BattleLobby
          key={navigation}
          lang={route.lang}
          invite={route.room ? { room: route.room, host: route.host } : undefined}
          onInvite={onInvite}
          renderMatch={(match, leave) => (
            <OnlineGame
              key={match.matchId}
              audio={audio}
              match={match}
              lang={route.lang}
              leave={leave}
              onHub={toHub}
              onLang={(lang) => go({ ...route, lang }, true)}
            />
          )}
          renderCreator={(close) => (
            <ArtProvider base={ASSETS_BASE} style="painted" pixelate={false}>
              <CharacterCreator
                lang={route.lang}
                onBack={close}
                onBattle={close}
                onLang={(lang) => go({ ...route, lang }, true)}
              />
            </ArtProvider>
          )}
          {...(lastBattleConfig ? { initialConfig: lastBattleConfig } : {})}
          preferredPreset={chosenPreset}
          betaManual={betaManual}
          {...(returnHero ? { returnHero } : {})}
          onBack={toHub}
          onOpenCreator={toCreatorFromBattle}
          onStart={onStartBattle}
          onLang={(lang) => go({ ...route, lang }, true)}
        />
      </Suspense>
    );

  if (route.page === 'hub')
    return (
      <Hub
        lang={route.lang}
        credits={route.credits}
        preset={hubPreset}
        onPresetChange={selectAtmosphere}
        onLang={(lang) => go({ ...route, lang }, true)}
        onCredits={(credits) => go({ ...route, credits })}
        onPlay={(preset, cp, scenario) => {
          setInitialSave(undefined);
          writeStoredSimBattle(undefined);
          go({
            page: 'game',
            skin: DEFAULT_SKIN,
            preset,
            cp,
            ...(scenario ? { scenario } : {}),
            lang: route.lang,
            ui: true,
            dev: false,
          });
        }}
        onContinue={onContinue}
        onSimulator={() => {
          setReturnHero(undefined);
          toBattle();
        }}
        onTower={() => go({ page: 'tower', lang: route.lang })}
        onMapEditor={() => go({ page: 'map-editor', lang: route.lang })}
        onExams={() => go({ page: 'exams', lang: route.lang })}
        onCreator={toCreator}
      />
    );

  if (route.page !== 'game')
    return (
      <Suspense fallback={null}>
        <AcademyScreen
          key={route.page}
          page={route.page}
          lang={route.lang}
          audio={audio}
          onBack={toHub}
          onLang={(lang) => go({ ...route, lang }, true)}
          onPlaytestHub={() => {
            if (!guard.current || guard.current()) toHub();
          }}
        />
      </Suspense>
    );

  return (
    <Suspense fallback={null}>
      <GameHost
        key={navigation}
        audio={audio}
        route={route}
        customMap={battle?.customMap}
        {...(initialSave ? { initialSave } : {})}
        battleConfig={battle?.config}
        onBattleRestart={(config) => {
          setPage((prev) => ({ ...prev, battle: { ...prev.battle, config } }));
          setLastBattleConfig(config);
          writeStoredSimBattle(config);
        }}
        onRoute={patchGame}
        onExit={onExitGame}
        onHub={toHub}
      />
    </Suspense>
  );
}

/** Корень React переживает повторное выполнение модуля при HMR (один `createRoot` на контейнер). */
const container = document.getElementById('root') as (HTMLElement & { __lpRoot?: Root }) | null;
if (container) {
  container.__lpRoot ??= createRoot(container);
  applyVisualStyle(readVisualStyle());
  initAssetCssVars();
  // Standalone windows: never mount the hub, audio or private editor on the player display.
  const query = new URLSearchParams(window.location.search);
  const page = query.get('page');
  const lang = query.get('lang') === 'en' ? 'en' : 'ru';
  container.__lpRoot.render(
    <ErrorBoundary onReset={() => window.location.assign(window.location.pathname)}>
      {page === 'dm-projector' ? (
        <Suspense fallback={null}>
          <DmProjector id={query.get('desk') ?? ''} lang={lang} />
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>,
  );
}
