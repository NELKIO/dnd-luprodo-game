/** Между страницами — pushState, настройки меню и игры — replaceState. */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RoutePatch } from './GameHost';
import { Hub } from './Hub';
import type { SaveRecord } from './saves';
import { DEFAULT_SKIN, parseRoute, type Route, routeSearch } from './url';

const UiGallery = lazy(() => import('./gallery/UiGallery').then((m) => ({ default: m.UiGallery })));
const GameHost = lazy(() => import('./GameHost').then((m) => ({ default: m.GameHost })));

function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.search));
  const [initialSave, setInitialSave] = useState<SaveRecord | undefined>(undefined);
  const current = useRef(route);
  current.current = route;

  useEffect(() => {
    const onPop = () => {
      setInitialSave(undefined);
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
    setInitialSave(undefined);
    go({ page: 'hub', lang: r.page === 'gallery' ? 'ru' : r.lang, credits: false });
  }, [go]);
  const onContinue = useCallback(
    (record: SaveRecord) => {
      const r = current.current;
      const lang = r.page === 'gallery' ? 'ru' : r.lang;
      setInitialSave(record);
      go({
        page: 'game',
        skin: DEFAULT_SKIN,
        preset: record.preset,
        cp: record.mode === 'combat' ? 'combat' : 'start',
        lang,
        ui: true,
        dev: false,
      });
    },
    [go],
  );

  if (route.page === 'gallery')
    return (
      <Suspense fallback={null}>
        <UiGallery />
      </Suspense>
    );
  if (route.page === 'hub')
    return (
      <Hub
        lang={route.lang}
        credits={route.credits}
        onLang={(lang) => go({ ...route, lang }, true)}
        onCredits={(credits) => go({ ...route, credits })}
        onPlay={(preset, cp) => {
          setInitialSave(undefined);
          go({ page: 'game', skin: DEFAULT_SKIN, preset, cp, lang: route.lang, ui: true, dev: false });
        }}
        onContinue={onContinue}
      />
    );
  return (
    <Suspense fallback={null}>
      <GameHost route={route} {...(initialSave ? { initialSave } : {})} onRoute={patchGame} onExit={toHub} />
    </Suspense>
  );
}

/** Корень React переживает повторное выполнение модуля при HMR (один `createRoot` на контейнер). */
const container = document.getElementById('root') as (HTMLElement & { __lpRoot?: Root }) | null;
if (container) {
  container.__lpRoot ??= createRoot(container);
  container.__lpRoot.render(<App />);
}
