/**
 * Маршруты `apps/web` по строке запроса (`url.ts`): `?gallery=1` — галерея UI-кита, `?skin=…&cp=…` — игра
 * (`GameHost`), иначе — хаб стилей (`?credits=1` — экран «Авторы»). Хаб → игра — `pushState` (Назад возвращает в
 * хаб); смена стиля, точки и языка в игре — `replaceState`.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RoutePatch } from './GameHost';
import { Hub } from './Hub';
import { type GameRoute, parseRoute, type Route, routeSearch } from './url';

const UiGallery = lazy(() => import('./gallery/UiGallery').then((m) => ({ default: m.UiGallery })));
const GameHost = lazy(() => import('./GameHost').then((m) => ({ default: m.GameHost })));

function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.search));
  const current = useRef(route);
  current.current = route;

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.search));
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
      if (r.page === 'game') go({ ...r, ...patch } as GameRoute, true);
    },
    [go],
  );
  const toHub = useCallback(() => {
    const r = current.current;
    go({ page: 'hub', lang: r.page === 'gallery' ? 'ru' : r.lang, credits: false });
  }, [go]);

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
        onPlay={(skin, cp) => go({ page: 'game', skin, cp, lang: route.lang, ui: true, dev: false })}
      />
    );
  return (
    <Suspense fallback={null}>
      <GameHost route={route} onRoute={patchGame} onExit={toHub} />
    </Suspense>
  );
}

/** Корень React переживает повторное выполнение модуля при HMR (один `createRoot` на контейнер). */
const container = document.getElementById('root') as (HTMLElement & { __lpRoot?: Root }) | null;
if (container) {
  container.__lpRoot ??= createRoot(container);
  container.__lpRoot.render(<App />);
}
