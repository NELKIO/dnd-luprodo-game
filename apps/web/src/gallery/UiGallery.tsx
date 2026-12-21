/**
 * Галерея UI-кита (`?gallery=1`): все слоты во всех пяти раскладках на MockSession. Сверху — переключатели
 * раскладки, сцены и языка; параметры дублируются в URL (`layout`, `scene`, `lang`) для e2e-скриншотов.
 * «Сыграть ход» воспроизводит записанные команды контрольной точки — для чисел урона и знака хода.
 */
import { type GameSession, loadFixture } from '@luprodo/game';
import { GameUI, type GameUIProps, type Lang, UI_LAYOUT_IDS, type UiLayoutId } from '@luprodo/ui';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ASSETS_BASE } from '../baseUrl';
import { createSceneSession, SCENES, type Scene } from './scenes';
import { fitView, makeWorldToScreen, WorldStub } from './WorldStub';
import './gallery.css';

const LAYOUT_LABEL: Record<UiLayoutId, string> = {
  bg3: 'BG3',
  diablo: 'Diablo',
  webtoon: 'Webtoon',
  pixel: 'Pixel',
  tabletop: 'Tabletop',
};

const GROUP_LABEL: Record<Lang, { layout: string; scene: string; lang: string }> = {
  ru: { layout: 'Раскладка', scene: 'Сцена', lang: 'Язык' },
  en: { layout: 'Layout', scene: 'Scene', lang: 'Language' },
};

declare global {
  interface Window {
    /** `?probe=1`: сколько раз коммитилось поддерево каждого слота (e2e проверяет точечные перерисовки). */
    __lpSlotRenders?: Record<string, number>;
  }
}

/** Счётчик перерисовок слотов для e2e; включается параметром `probe=1`. */
const countSlotRender: NonNullable<GameUIProps['onSlotRender']> = (slot) => {
  const counts = window.__lpSlotRenders ?? {};
  counts[slot] = (counts[slot] ?? 0) + 1;
  window.__lpSlotRenders = counts;
};

function readParams() {
  const q = new URLSearchParams(window.location.search);
  const layout = (UI_LAYOUT_IDS as readonly string[]).includes(q.get('layout') ?? '')
    ? (q.get('layout') as UiLayoutId)
    : 'bg3';
  const scene = SCENES.find((s) => s.id === q.get('scene')) ?? (SCENES[3] as Scene);
  const lang: Lang = q.get('lang') === 'en' ? 'en' : 'ru';
  return { layout, scene, lang, probe: q.get('probe') === '1' };
}

function writeParams(p: { layout: UiLayoutId; scene: Scene; lang: Lang }) {
  const q = new URLSearchParams(window.location.search);
  q.set('gallery', '1');
  q.set('layout', p.layout);
  q.set('scene', p.scene.id);
  q.set('lang', p.lang);
  window.history.replaceState(null, '', `?${q.toString()}`);
}

function useSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 1280, h: 720 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Кадровый цикл галереи вместо рендера: `live.tick` раз в кадр и перерисовка мира. */
function useFrameLoop(session: GameSession) {
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let raf = 0;
    const offs = [session.subscribe(bump), session.input.subscribe(bump)];
    const frame = () => {
      session.live.tick();
      if (session.live.isMoving()) bump();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      for (const off of offs) off();
    };
  }, [session]);
  return tick;
}

export function UiGallery() {
  const initial = useMemo(readParams, []);
  const [layout, setLayout] = useState<UiLayoutId>(initial.layout);
  const [scene, setScene] = useState<Scene>(initial.scene);
  const [lang, setLang] = useState<Lang>(initial.lang);
  const [epoch, setEpoch] = useState(0);
  const session = useMemo(() => {
    void epoch;
    return createSceneSession(scene);
  }, [scene, epoch]);
  const step = useRef(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(stageRef);
  const tick = useFrameLoop(session);
  const view = useMemo(() => fitView(session, w, h), [session, w, h]);
  const worldToScreen = useMemo(() => makeWorldToScreen(view, w, h), [view, w, h]);

  useEffect(() => writeParams({ layout, scene, lang }), [layout, scene, lang]);
  useEffect(() => {
    void session;
    step.current = 0;
  }, [session]);

  const script = useMemo(() => loadFixture(scene.cp).script, [scene.cp]);
  const playStep = useCallback(() => {
    const next = script[step.current];
    if (!next) return;
    step.current += 1;
    session.send(next.cmd);
  }, [script, session]);

  const nextLayout = useCallback(() => {
    setLayout((l) => UI_LAYOUT_IDS[(UI_LAYOUT_IDS.indexOf(l) + 1) % UI_LAYOUT_IDS.length] as UiLayoutId);
  }, []);
  const hub = useMemo(
    () => ({
      onNextSkin: nextLayout,
      onNewGame: () => setEpoch((n) => n + 1),
      onMainMenu: () => undefined,
      onSettingsChange: (s: { lang: Lang }) => setLang(s.lang),
    }),
    [nextLayout],
  );

  return (
    <div className={`gal gal--${layout}`}>
      <header className="gal-bar">
        <span className="gal-bar__brand">LUPRODO · UI</span>
        <nav className="gal-bar__group" aria-label={GROUP_LABEL[lang].layout}>
          {UI_LAYOUT_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className={id === layout ? 'is-on' : ''}
              onClick={() => setLayout(id)}
              data-layout-btn={id}
            >
              {LAYOUT_LABEL[id]}
            </button>
          ))}
        </nav>
        <nav className="gal-bar__group gal-bar__group--scenes" aria-label={GROUP_LABEL[lang].scene}>
          {SCENES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={s.id === scene.id ? 'is-on' : ''}
              onClick={() => setScene(s)}
              data-scene-btn={s.id}
            >
              {s.label[lang]}
            </button>
          ))}
        </nav>
        <nav className="gal-bar__group" aria-label={GROUP_LABEL[lang].lang}>
          {(['ru', 'en'] as const).map((l) => (
            <button key={l} type="button" className={l === lang ? 'is-on' : ''} onClick={() => setLang(l)}>
              {l.toUpperCase()}
            </button>
          ))}
        </nav>
        <span className="gal-bar__spacer" />
        <button
          type="button"
          className="gal-bar__act"
          onClick={playStep}
          disabled={step.current >= script.length}
          data-play
        >
          ▶ {lang === 'ru' ? 'Сыграть ход' : 'Play step'} ({step.current}/{script.length})
        </button>
        <button type="button" className="gal-bar__act" onClick={() => setEpoch((n) => n + 1)}>
          ↺
        </button>
      </header>
      <main className="gal-stage" ref={stageRef}>
        <WorldStub session={session} layout={layout} view={view} w={w} h={h} tick={tick} />
        <GameUI
          key={`${scene.id}-${epoch}-${lang}`}
          session={session}
          layout={layout}
          worldToScreen={worldToScreen}
          assetsBase={ASSETS_BASE}
          settings={{ lang }}
          hub={hub}
          {...(initial.probe ? { onSlotRender: countSlotRender } : {})}
          {...(scene.windows ? { initialWindows: scene.windows } : {})}
        />
      </main>
    </div>
  );
}
