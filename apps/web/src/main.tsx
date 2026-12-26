/// <reference types="vite/client" />
/** Между страницами — pushState, настройки меню и игры — replaceState. */
import type { BattleConfig } from '@luprodo/game';
import { ArtProvider } from '@luprodo/ui';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { attachUiSounds, attachUnlock, createAppAudio, type GameAudio } from './audio';
import { ASSETS_BASE, initAssetCssVars } from './baseUrl';
import type { OnlineMatch } from './battle/onlineRoom';
import { ErrorBoundary } from './ErrorBoundary';
import type { RoutePatch } from './GameHost';
import { Hub } from './Hub';
import type { SaveRecord } from './saves';
import {
  type AtmospherePreset,
  DEFAULT_SKIN,
  type GameRoute,
  type Lang,
  parseRoute,
  type RoomInvite,
  type Route,
  routeSearch,
  systemHubPreset,
} from './url';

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

const SIM_BATTLE_KEY = 'luprodo.activeSimBattle.v1';

function readStoredSimBattle(): BattleConfig | undefined {
  try {
    const raw = window.sessionStorage.getItem(SIM_BATTLE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as BattleConfig | null;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.arenaId !== 'string') return undefined;
    return parsed;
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

function App() {
  const [route, setRoute] = useState<Route>(() => {
    const parsed = parseRoute(window.location.search);
    if (parsed.page === 'game' && parsed.sim && !readStoredSimBattle()) {
      return { page: 'battle', lang: parsed.lang };
    }
    return parsed;
  });
  const [hubPreset, setHubPreset] = useState<AtmospherePreset>(() => systemHubPreset());
  const hubPresetManual = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof mq.addEventListener !== 'function') return;
    const onChange = (e: MediaQueryListEvent) => {
      if (!hubPresetManual.current) setHubPreset(e.matches ? 'twilight' : 'sakura');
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
    else if (route.page === 'battle' || route.page === 'creator') audio.setScene('prep', null);
  }, [route.page, hubPreset, audio]);
  const [initialSave, setInitialSave] = useState<SaveRecord | undefined>(undefined);
  const [battleConfig, setBattleConfig] = useState<BattleConfig | undefined>(() => {
    const parsed = parseRoute(window.location.search);
    return parsed.page === 'game' && parsed.sim ? readStoredSimBattle() : undefined;
  });
  const [lastBattleConfig, setLastBattleConfig] = useState<BattleConfig | undefined>(undefined);
  const [returnFromCreator, setReturnFromCreator] = useState(false);
  const [navigation, setNavigation] = useState(0);
  const current = useRef(route);
  current.current = route;

  useEffect(() => {
    const onPop = () => {
      setNavigation((n) => n + 1);
      setInitialSave(undefined);
      setBattleConfig(undefined);
      setRoute(parseRoute(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((next: Route, replace = false) => {
    const search = routeSearch(next);
    if (search !== window.location.search)
      window.history[replace ? 'replaceState' : 'pushState'](null, '', `${window.location.pathname}${search}`);
    current.current = next;
    setRoute(next);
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
    setBattleConfig(undefined);
    go({ page: 'hub', lang: r.lang, credits: false });
  }, [go]);

  const toCreator = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    setBattleConfig(undefined);
    go({ page: 'creator', lang: r.lang });
  }, [go]);

  const toCreatorFromBattle = useCallback(
    (cfg: BattleConfig) => {
      setLastBattleConfig(cfg);
      setReturnFromCreator(true);
      toCreator();
    },
    [toCreator],
  );

  const toBattle = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    setBattleConfig(undefined);
    go({ page: 'battle', lang: r.lang });
  }, [go]);

  const onContinue = useCallback(
    (record: SaveRecord) => {
      const r = current.current;
      const lang = r.lang;
      const scenario = record.state.scenarioId ?? record.scenarioId;
      setInitialSave(record);
      setBattleConfig(undefined);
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
    (cfg: BattleConfig) => {
      const r = current.current;
      const lang = r.lang;
      setInitialSave(undefined);
      setBattleConfig(cfg);
      setLastBattleConfig(cfg);
      setReturnFromCreator(false);
      writeStoredSimBattle(cfg);
      go({
        page: 'game',
        skin: DEFAULT_SKIN,
        preset: cfg.preset,
        cp: 'combat',
        seed: cfg.seed,
        lang,
        ui: true,
        dev: false,
        sim: true,
      });
    },
    [go],
  );

  const onExitGame = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    setBattleConfig(undefined);
    if (r.page === 'game' && r.sim) {
      go({ page: 'battle', lang: r.lang });
    } else {
      go({ page: 'hub', lang: r.lang, credits: false });
    }
  }, [go]);

  if (route.page === 'creator')
    return (
      <Suspense fallback={null}>
        <ArtProvider base={ASSETS_BASE} style="painted" pixelate={false}>
          <CharacterCreator
            lang={route.lang}
            onBack={toHub}
            onBattle={toBattle}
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
          {...(returnFromCreator ? { preserveBetaAuto: true } : {})}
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
        onPresetChange={(next) => {
          hubPresetManual.current = true;
          setHubPreset(next);
        }}
        onLang={(lang) => go({ ...route, lang }, true)}
        onCredits={(credits) => go({ ...route, credits })}
        onPlay={(preset, cp, scenario) => {
          setInitialSave(undefined);
          setBattleConfig(undefined);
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
        onSimulator={toBattle}
        onCreator={toCreator}
      />
    );

  return (
    <Suspense fallback={null}>
      <GameHost
        audio={audio}
        route={route}
        {...(initialSave ? { initialSave } : {})}
        {...(battleConfig ? { battleConfig } : {})}
        onBattleRestart={(config) => {
          setBattleConfig(config);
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
  initAssetCssVars();
  // Standalone windows: never mount the hub, audio or private editor on the player display.
  const query = new URLSearchParams(window.location.search);
  const page = query.get('page');
  const lang = query.get('lang') === 'en' ? 'en' : 'ru';
  container.__lpRoot.render(
    <ErrorBoundary onReset={() => window.location.assign(window.location.pathname)}>
      {page === 'dm' || page === 'dm-projector' ? (
        <Suspense fallback={null}>
          {page === 'dm' ? <DmDesk lang={lang} /> : <DmProjector id={query.get('desk') ?? ''} lang={lang} />}
        </Suspense>
      ) : (
        <App />
      )}
    </ErrorBoundary>,
  );
}
