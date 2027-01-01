import type { Renderer, ScreenPoint } from '@luprodo/render-core';
import type { Vec3 } from '@luprodo/rules';
import { ArtProvider, GameUI, Glyph, useArt } from '@luprodo/ui';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { bindSessionAudio, type GameAudio, saveAudioSettings } from '../audio';
import { ASSETS_BASE } from '../baseUrl';
import { examsLoc } from '../i18n/examsLoc';
import { SkinHost } from '../skinHost';
import { fallbackSkin, loadSkin } from '../skins';
import { DEFAULT_SKIN, type Lang } from '../url';
import type { LessonV1 } from './examCatalog';
import { openExam, type PreparedLesson, resultOf } from './examRunner';
import { recordPass } from './progress';
import '../host.css';

interface PlayProps {
  lesson: LessonV1;
  prepared: PreparedLesson;
  lang: Lang;
  audio: GameAudio;
  onLang(lang: Lang): void;
  onBack(): void;
  onNext: (() => void) | undefined;
}

export function extractionCirclePoints(projected: readonly (ScreenPoint & { z?: number })[]) {
  // Render-core returns NaN behind the camera; depth-aware projections can also report z > 1.
  if (projected.some(({ x, y, z }) => !Number.isFinite(x) || !Number.isFinite(y) || (z !== undefined && z > 1)))
    return '';
  return projected.some((p) => p.visible) ? projected.map((p) => `${p.x},${p.y}`).join(' ') : '';
}

// Project the actual ground boundary, not a screen-space badge: it follows zoom, pan and orbit.
function ExtractionCircle({ renderer, center, radius }: { renderer: Renderer; center: Vec3; radius: number }) {
  const ring = useRef<SVGPolygonElement>(null);
  useLayoutEffect(() => {
    const points = Array.from({ length: 48 }, (_, i) => {
      const a = (i * Math.PI) / 24;
      return { x: center.x + radius * Math.cos(a), y: center.y + 0.03, z: center.z + radius * Math.sin(a) };
    });
    const draw = () => {
      const projected = points.map((p) => renderer.worldToScreen(p));
      ring.current?.setAttribute('points', extractionCirclePoints(projected));
    };
    draw();
    if (renderer.onRenderedFrame) return renderer.onRenderedFrame(draw);
    const id = window.setInterval(draw, 50);
    return () => window.clearInterval(id);
  }, [renderer, center, radius]);
  return (
    <svg className="ex-circle" aria-hidden="true">
      <polygon ref={ring} />
    </svg>
  );
}

function Panel({ children, label, onClose }: { children: ReactNode; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="ex-panel ex-frame"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {children}
    </dialog>
  );
}

function Goals({ checks, done }: Pick<ReturnType<typeof resultOf>, 'checks' | 'done'>) {
  return (
    <ul className="ex-goals" aria-live="polite">
      {checks.map((check) => (
        <li key={check.reason} data-ok={check.ok} data-failed={!check.ok && (done || check.irreversible)}>
          <b>{check.ok ? '✓' : done || check.irreversible ? '×' : '◇'}</b>
          {done && !check.ok ? check.reason : check.label}
        </li>
      ))}
    </ul>
  );
}

function EmptyEndScreen() {
  return null;
}

export function ExamPlayView(props: PlayProps) {
  // Start loading the shared GameUI art index in parallel with the renderer.
  return (
    <ArtProvider base={ASSETS_BASE} style="manhwa" pixelate={false}>
      <ExamStage {...props} />
    </ArtProvider>
  );
}

function ExamStage({ lesson, prepared, lang, audio, onLang, onBack, onNext }: PlayProps) {
  const t = examsLoc(lang);
  const ticket = t.tickets[lesson.id];
  const world = useRef<HTMLDivElement>(null);
  const [session] = useState(() => openExam(lesson, prepared));
  const [host] = useState(
    () =>
      new SkinHost(
        {
          session,
          load: loadSkin,
          fallback: fallbackSkin,
          assetsBase: ASSETS_BASE,
          quality: window.innerWidth < 700 ? 'low' : 'high',
          mount: () => {
            const el = document.createElement('div');
            el.className = 'gh-render';
            world.current?.append(el);
            return el;
          },
          unmount: (el) => el.remove(),
        },
        DEFAULT_SKIN,
        'twilight',
        2,
      ),
  );
  const hs = useSyncExternalStore(host.subscribe, host.get);
  const [attempt, setAttempt] = useState(0);
  const [help, setHelp] = useState<'rule' | 'position' | 'solutions' | null>(null);
  const [usedHelp, setUsedHelp] = useState(false);
  const [saved, setSaved] = useState(true);
  const [showVerdict, setShowVerdict] = useState(false);
  useSyncExternalStore(session.subscribe, session.getState);
  const result = resultOf(lesson, session, lang);
  const circle = lesson.goals.find((g) => g.kind === 'circle');
  const renderer = hs.ready ? hs.renderer : undefined;
  const skin = hs.active?.module;
  const theme = skin?.theme;
  const art = useArt();
  const [imagesReady, setImagesReady] = useState(false);
  const [cssReady, setCssReady] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const portraits = Object.values(prepared.saveState.entities).map((c) => art.portrait(c.portrait));
    if (!portraits.some(Boolean)) return; // ArtProvider still has an empty index.
    const icons = session.vm
      .hotbar(lesson.startActor)
      .tabs.flatMap((tab) => tab.slots.map((slot) => art.icon(slot.icon)));
    let live = true;
    const urls = new Set([...portraits, ...icons].filter((url) => url !== undefined));
    const requests = Array.from(urls, (url) => {
      const image = new Image();
      image.src = url;
      return image.decode();
    });
    void Promise.allSettled(requests).then(() => {
      if (live) setImagesReady(true);
    });
    return () => {
      live = false;
    };
  }, [art, session, lesson.startActor, prepared]);
  const ready = hs.ready && (timedOut || (imagesReady && (!theme?.cssUrl || cssReady)));
  useEffect(() => {
    if (!hs.ready || ready) return;
    // Missing art or a stalled stylesheet must not prevent an attempt.
    const timer = window.setTimeout(() => setTimedOut(true), 1500);
    return () => window.clearTimeout(timer);
  }, [hs.ready, ready]);

  useEffect(() => {
    const el = world.current;
    if (!el) return;
    const pointer = host.bindPointer(el);
    const ro = new ResizeObserver(() => host.get().renderer?.resize(el.clientWidth, el.clientHeight));
    ro.observe(el);
    const focus = session.input.onIntent((i) => {
      if (i.t === 'focus') host.get().renderer?.camera.focus(i);
    });
    const sound = bindSessionAudio(audio, session, 'twilight', 'player');
    void host.show(DEFAULT_SKIN);
    return () => {
      sound();
      audio.stopEffects();
      focus();
      pointer();
      ro.disconnect();
      host.dispose();
      session.dispose();
    };
  }, [host, session, audio]);
  useLayoutEffect(() => {
    if (!renderer) return;
    // Reframe the same opening even if the player panned away during the previous attempt.
    void attempt;
    const hero = prepared.saveState.entities.hero;
    const target = circle?.center ?? prepared.saveState.entities.red1?.pos;
    if (hero && target)
      renderer.camera.focus(
        { point: { x: (hero.pos.x + target.x) / 2, y: 0, z: (hero.pos.z + target.z) / 2 } },
        { instant: true },
      );
  }, [renderer, prepared, circle, attempt]);
  useEffect(() => {
    if (!result.done) return;
    let active = true;
    if (result.passed) setSaved(recordPass(lesson, usedHelp));
    void session.presentation.idle().then(() => {
      if (active) setShowVerdict(true);
    });
    return () => {
      active = false;
    };
  }, [result.done, result.passed, lesson, usedHelp, session]);

  function reset() {
    audio.stopEffects();
    session.debug.load(prepared.saveState);
    host.resync();
    setAttempt((n) => n + 1);
    setHelp(null);
    setUsedHelp(false);
    setShowVerdict(false);
    setSaved(true);
  }
  function reveal(page: NonNullable<typeof help>) {
    if (!result.done) setUsedHelp(true);
    setHelp(page);
  }
  const review = (
    <button type="button" onClick={() => reveal('solutions')}>
      {t.review}
    </button>
  );
  const closeHelp = () => setHelp(null);
  const back = (
    <button type="button" onClick={onBack}>
      <Glyph name="arrow" className="ex-back" /> {t.board}
    </button>
  );
  const locked = result.done || help !== null;
  const { muted, ...volume } = audio.getVolumes();
  return (
    <main className="ex-play" data-exam={lesson.id}>
      {theme?.cssUrl && (
        <link rel="stylesheet" href={theme.cssUrl} onLoad={() => setCssReady(true)} onError={() => setCssReady(true)} />
      )}
      <header className="ex-top ex-frame">
        <div className="ex-caption">
          <button type="button" onClick={onBack} aria-label={t.board} title={t.board}>
            <Glyph name="arrow" className="ex-back" />
          </button>
          <div>
            <h1>{ticket.title}</h1>
            <small>{result.submitted && !result.done ? t.response : t.turn}</small>
          </div>
        </div>
        <Goals checks={result.checks} done={false} />
        <div className="ex-controls">
          {lesson.hints.map((key, i) => (
            <button
              type="button"
              key={key}
              title={t.cost}
              aria-haspopup="dialog"
              disabled={result.submitted || result.done}
              onClick={() => reveal(key)}
            >
              {t.hint} {i + 1}
            </button>
          ))}
          <button type="button" title={t.instant} onClick={reset}>
            <Glyph name="restore" /> {t.reset}
          </button>
        </div>
      </header>
      <div className="gh ex-stage" inert={locked} data-game data-ready={ready ? '1' : '0'} data-skin={hs.requested}>
        <div className="gh-world" ref={world} data-lp-world />
        {renderer && circle && <ExtractionCircle renderer={renderer} {...circle} />}
        {renderer && ready ? (
          <GameUI
            key={attempt}
            session={session}
            layout={theme?.layout ?? 'bg3'}
            preset={hs.preset}
            overrides={{ ...skin?.ui, EndScreen: EmptyEndScreen }}
            assetsBase={ASSETS_BASE}
            captureKeyboard={!locked}
            settings={{ lang, volume, muted }}
            worldToScreen={(p) => renderer.worldToScreen(p)}
            onRenderedFrame={renderer.onRenderedFrame}
            {...(theme?.portraitStyle ? { portraitStyle: theme.portraitStyle } : {})}
            npcSpeed={hs.npcSpeed}
            onCycleNpcSpeed={() => host.setNpcSpeed(hs.npcSpeed === 2 ? 1 : 2)}
            onTogglePreset={() => host.setPreset(hs.preset === 'twilight' ? 'sakura' : 'twilight')}
            hub={{
              onMainMenu: onBack,
              onSettingsChange: (s) => {
                saveAudioSettings(audio, s);
                if (s.lang !== lang) onLang(s.lang);
              },
            }}
          />
        ) : hs.error ? (
          <div className="ex-frame ex-error">
            <button type="button" onClick={() => void host.show(DEFAULT_SKIN)}>
              {t.renderError}
            </button>
          </div>
        ) : (
          <div className="gh-veil" role="status">
            {t.loading}
          </div>
        )}
      </div>
      {help ? (
        <Panel key={help} label={help === 'solutions' ? t.examples : t[help]} onClose={closeHelp}>
          <div className="ex-overline">{ticket.title}</div>
          <h2>{help === 'solutions' ? t.examples : t[help]}</h2>
          <p className="ex-brief">{ticket.objective}</p>
          {help === 'solutions' ? (
            <ol>
              {ticket.solutions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          ) : (
            <p>{ticket[help]}</p>
          )}
          {!result.done && <small>{t.cost}</small>}
          <div className="ex-buttons">
            {help === 'rule' && (
              <button type="button" onClick={() => reveal('position')}>
                {t.hint} 2
              </button>
            )}
            {help !== 'solutions' && review}
            <button type="button" className="ex-primary" onClick={closeHelp}>
              {t.close}
            </button>
          </div>
        </Panel>
      ) : (
        showVerdict && (
          <Panel label={ticket.title} onClose={onBack}>
            <div className="ex-overline">{ticket.title}</div>
            <h2 className={result.passed ? undefined : 'ex-alert'}>
              {result.passed ? (usedHelp ? t.success : t.perfect) : t.failure}
            </h2>
            {result.passed && !usedHelp && (
              <div className="ex-seal">
                <Glyph name="crown" />
                {t.gold}
              </div>
            )}
            <Goals checks={result.checks} done />
            {!saved && <p className="ex-alert">{t.storageError}</p>}
            <div className="ex-buttons">
              <button type="button" className={result.passed ? '' : 'ex-primary'} onClick={reset}>
                {result.passed ? t.retry : t.instant}
              </button>
              {result.passed && onNext && (
                <button type="button" className="ex-primary" onClick={onNext}>
                  {t.next} ›
                </button>
              )}
              {review}
              {back}
            </div>
          </Panel>
        )
      )}
    </main>
  );
}
