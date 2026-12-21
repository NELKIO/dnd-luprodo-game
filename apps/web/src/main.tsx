/** Между страницами — pushState, настройки меню и игры — replaceState. */
import type { BattleConfig } from '@luprodo/game';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OnlineMatch } from './battle/onlineRoom';
import type { RoutePatch } from './GameHost';
import { Hub } from './Hub';
import type { SaveRecord } from './saves';
import { DEFAULT_SKIN, parseRoute, type Route, routeSearch } from './url';

const UiGallery = lazy(() => import('./gallery/UiGallery').then((m) => ({ default: m.UiGallery })));
const GameHost = lazy(() => import('./GameHost').then((m) => ({ default: m.GameHost })));
const CharacterCreator = lazy(() =>
  import('./creator/CharacterCreator').then((m) => ({ default: m.CharacterCreator })),
);
const BattleLobby = lazy(() => import('./battle/BattleLobby').then((m) => ({ default: m.BattleLobby })));

function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.search));
  const [initialSave, setInitialSave] = useState<SaveRecord | undefined>(undefined);
  const [battleConfig, setBattleConfig] = useState<BattleConfig | undefined>(undefined);
  const [lastBattleConfig, setLastBattleConfig] = useState<BattleConfig | undefined>(undefined);
  const [match, setMatch] = useState<OnlineMatch>();
  useEffect(() => () => match?.room.leave(), [match]);
  const current = useRef(route);
  current.current = route;

  useEffect(() => {
    const onPop = () => {
      setMatch(undefined);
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

  const toHub = useCallback(() => {
    const r = current.current;
    setMatch(undefined);
    setInitialSave(undefined);
    setBattleConfig(undefined);
    go({ page: 'hub', lang: r.page === 'gallery' ? 'ru' : r.lang, credits: false });
  }, [go]);

  const toCreator = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    setBattleConfig(undefined);
    go({ page: 'creator', lang: r.page === 'gallery' ? 'ru' : r.lang });
  }, [go]);

  const toCreatorFromBattle = useCallback(
    (cfg: BattleConfig) => {
      setLastBattleConfig(cfg);
      toCreator();
    },
    [toCreator],
  );

  const toBattle = useCallback(() => {
    const r = current.current;
    setInitialSave(undefined);
    setBattleConfig(undefined);
    go({ page: 'battle', lang: r.page === 'gallery' ? 'ru' : r.lang });
  }, [go]);

  const onContinue = useCallback(
    (record: SaveRecord) => {
      const r = current.current;
      const lang = r.page === 'gallery' ? 'ru' : r.lang;
      const scenario = record.state.scenarioId ?? record.scenarioId;
      setInitialSave(record);
      setBattleConfig(undefined);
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
    (cfg: BattleConfig, online?: OnlineMatch) => {
      const r = current.current;
      const lang = r.page === 'gallery' ? 'ru' : r.lang;
      setInitialSave(undefined);
      setBattleConfig(cfg);
      setMatch(online);
      if (!online) setLastBattleConfig(cfg);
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
    setMatch(undefined);
    setInitialSave(undefined);
    setBattleConfig(undefined);
    if (r.page === 'game' && r.sim) {
      go({ page: 'battle', lang: r.lang });
    } else {
      go({ page: 'hub', lang: r.page === 'gallery' ? 'ru' : r.lang, credits: false });
    }
  }, [go]);

  if (route.page === 'gallery')
    return (
      <Suspense fallback={null}>
        <UiGallery />
      </Suspense>
    );

  if (route.page === 'creator')
    return (
      <Suspense fallback={null}>
        <CharacterCreator
          lang={route.lang}
          onBack={toHub}
          onBattle={toBattle}
          onLang={(lang) => go({ ...route, lang }, true)}
        />
      </Suspense>
    );

  if (route.page === 'battle')
    return (
      <Suspense fallback={null}>
        <BattleLobby
          lang={route.lang}
          {...(lastBattleConfig ? { initialConfig: lastBattleConfig } : {})}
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
        onLang={(lang) => go({ ...route, lang }, true)}
        onCredits={(credits) => go({ ...route, credits })}
        onPlay={(preset, cp, scenario) => {
          setInitialSave(undefined);
          setBattleConfig(undefined);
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
        key={match?.room.playerId ?? 'local'}
        match={match}
        route={route}
        {...(initialSave ? { initialSave } : {})}
        {...(battleConfig ? { battleConfig } : {})}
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
  container.__lpRoot.render(<App />);
}
