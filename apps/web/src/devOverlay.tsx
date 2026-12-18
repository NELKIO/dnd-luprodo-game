/**
 * Dev-оверлей игры (клавиша `` ` ``): FPS, draw calls и треугольники (`renderer.info`), seq (ядро / показано / в
 * очереди), режим сцены и ввода, текущий ход, кнопки контрольных точек, атмосферы и шага записи.
 *
 * FPS — свой счётчик кадров браузера (одинаков для всех скинов) и, если рендер его даёт, счётчик цикла рендера.
 * Draw calls — `renderer.stats` (scene3d, запасной рендер) или `renderer.three.renderer.info.render`.
 */
import { CHECKPOINT_IDS, type CheckpointId, type GameSession } from '@luprodo/game';
import type { Renderer } from '@luprodo/render-core';
import { createT, type Lang, type Translate } from '@luprodo/ui';
import { useEffect, useMemo, useState } from 'react';
import type { SkinHostState } from './skinHost';
import { type AtmospherePreset, PRESETS } from './url';

interface RenderNumbers {
  fps?: number;
  calls?: number;
  triangles?: number;
}

type StatsSource = {
  stats?: Partial<RenderNumbers>;
  three?: { renderer?: { info?: { render?: { calls: number; triangles: number } } } };
};

/**
 * Счётчики рендера без знания конкретного скина: `renderer.stats` (scene3d, запасной рендер), затем
 * `renderer.three.renderer.info.render`; у скина-обёртки над scene3d (`renderer.scene3d`) — то же у неё.
 */
export function rendererNumbers(r: Renderer | undefined): RenderNumbers {
  if (!r) return {};
  const outer = r as Renderer & StatsSource & { scene3d?: StatsSource };
  const sources = [outer, outer.scene3d].filter((s): s is StatsSource => !!s && typeof s === 'object');
  for (const s of sources) if (s.stats && typeof s.stats.calls === 'number') return s.stats;
  for (const s of sources) {
    const info = s.three?.renderer?.info?.render;
    if (info) return { calls: info.calls, triangles: info.triangles };
  }
  return {};
}

/** FPS по кадрам браузера (окно 0,5 с). */
function useBrowserFps(): number {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let raf = 0;
    let frames = 0;
    let t0 = performance.now();
    const tick = (now: number) => {
      frames++;
      if (now - t0 >= 500) {
        setFps((frames * 1000) / (now - t0));
        frames = 0;
        t0 = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return fps;
}

function useTicker(ms: number): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return n;
}

export interface DevOverlayProps {
  session: GameSession;
  host: SkinHostState;
  lang: Lang;
  hubT: Translate;
  onJump(cp: CheckpointId): void;
  preset: AtmospherePreset;
  onPreset(preset: AtmospherePreset): void;
  onStep(): void;
  onExit(): void;
}

const fmt = (n: number | undefined, d = 0) => (n === undefined || !Number.isFinite(n) ? '—' : n.toFixed(d));

export function DevOverlay(props: DevOverlayProps) {
  const { session, host, hubT: t } = props;
  useTicker(250);
  const fps = useBrowserFps();
  const ct = useMemo(
    () => createT(props.lang, session.content.loc as Partial<Record<Lang, Record<string, string>>>),
    [props.lang, session],
  );
  const st = session.getState();
  const rn = rendererNumbers(host.ready ? host.renderer : undefined);
  const turn = st.combat;
  const actor = turn ? session.vm.portrait(turn.turn.actorId) : null;
  const active = host.active;
  return (
    <aside className="dev" data-dev-overlay aria-label={t('ui.dev.title')}>
      <div className="dev-row dev-row--head">
        <b>{host.requested}</b> · {props.preset}
        {active?.fallback ? <span className="dev-warn"> fallback:{active.fallback}</span> : null}
        {host.ready ? null : <span className="dev-warn"> loading</span>}
      </div>
      <div className="dev-row">
        fps <b data-dev-fps>{fmt(fps)}</b>
        {rn.fps !== undefined ? <> (loop {fmt(rn.fps)})</> : null} · calls <b data-dev-calls>{fmt(rn.calls)}</b> · tris{' '}
        {rn.triangles === undefined ? '—' : `${fmt(rn.triangles / 1000, 1)}k`}
      </div>
      <div className="dev-row">
        seq <b data-dev-seq>{st.seq}</b> · shown {session.presentation.presentedSeq} · queued{' '}
        {session.presentation.queued().length}
      </div>
      <div className="dev-row">
        mode <b data-dev-mode>{st.mode}</b> · input {session.input.mode.kind}
        {session.debug.checkpoint ? <> · cp {session.debug.checkpoint}</> : null}
      </div>
      <div className="dev-row" data-dev-turn>
        {turn ? (
          <>
            round <b>{turn.round}</b> · turn <b>{actor ? ct(actor.name) : turn.turn.actorId}</b>
          </>
        ) : (
          '—'
        )}
      </div>
      <div className="dev-label">{t('ui.dev.cp')}</div>
      <div className="dev-btns">
        {CHECKPOINT_IDS.map((cp) => (
          <button
            key={cp}
            type="button"
            className={session.debug.checkpoint === cp ? 'is-on' : ''}
            onClick={() => props.onJump(cp)}
            data-cp-btn={cp}
          >
            {cp}
          </button>
        ))}
      </div>
      <div className="dev-label">{t('ui.hub.atmosphere')}</div>
      <div className="dev-btns">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={props.preset === preset ? 'is-on' : ''}
            aria-pressed={props.preset === preset}
            onClick={() => props.onPreset(preset)}
            data-preset-btn={preset}
          >
            {t(`ui.dev.${preset}`)}
          </button>
        ))}
        <button type="button" onClick={props.onStep} data-dev-step>
          {t('ui.dev.play')}
        </button>
        <button type="button" onClick={props.onExit} data-dev-exit>
          {t('ui.dev.hub')}
        </button>
      </div>
    </aside>
  );
}
