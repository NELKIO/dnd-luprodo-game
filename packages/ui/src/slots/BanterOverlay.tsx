import {
  type BanterCue,
  banterBlocked,
  canSpeak,
  createBanterTracker,
  type GameSession,
  isEchoEpisode,
} from '@luprodo/game';
import { useEffect, useState } from 'react';
import { hasBlockingChoice } from '../combatSafety';
import { PortraitImg } from '../components/Art';
import { useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import './echo.css';

// The HUD arbiter can unmount subtitles during targeting or a cut-in. Keep the
// cooldown, not the subtitle or an event queue, across these short gaps.
const trackers = new WeakMap<
  GameSession,
  { history: ReturnType<GameSession['debug']['events']>; tracker: ReturnType<typeof createBanterTracker> }
>();
const key = 'luprodo.echo.banter';
function preference() {
  try {
    return window.localStorage.getItem(key) !== 'off';
  } catch {
    return true;
  }
}
export function BanterOverlay({ session, blocked: suppressed = false }: { session: GameSession; blocked?: boolean }) {
  const t = useT();
  const { cutInDirector } = useUi();
  const busy = useUiState((s) => hasBlockingChoice(s) || !!s.pinnedHover || !!s.windows.logExpanded) || suppressed;
  const [enabled, setEnabled] = useState(preference);
  const [visible, show] = useState<{ cue: BanterCue; reply: boolean }>();
  const echo = isEchoEpisode(session.getState().scenarioId);
  useEffect(() => {
    if (!echo || busy || !enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let talking: BanterCue | undefined;
    let generation: number | undefined;
    let headless = false;
    const clear = () => {
      clearTimeout(timer);
      talking = undefined;
      show(undefined);
    };
    const blocked = () =>
      session.presentation.fastForwarding ||
      !!cutInDirector?.get() ||
      document.hidden ||
      banterBlocked(session.getState(), []);
    const off = session.presentation.subscribe((p) => {
      if (generation !== p.generation) {
        clear();
        generation = p.generation;
      }
      if (p.phase === 'start') headless = false;
      if (p.impactOrigin === 'headless') headless = true;
      if (
        headless ||
        p.quick ||
        p.impactOrigin === 'skip' ||
        p.impactOrigin === 'timeout' ||
        p.phase === 'timeout' ||
        p.phase === 'skipped' ||
        blocked() ||
        banterBlocked(session.getState(), p.events)
      ) {
        clear();
        return;
      }
      if (p.phase !== 'done' || !p.events.length || p.events.at(-1)?.seq !== session.getState().seq) return;
      const history = session.debug.events();
      let record = trackers.get(session);
      if (!record || record.history !== history) {
        record = { history, tracker: createBanterTracker() };
        trackers.set(session, record);
      }
      const cue = record.tracker.observe({
        state: session.getState(),
        content: session.content,
        map: session.map,
        events: p.events,
        now: performance.now(),
      });
      if (!cue) return;
      clear();
      talking = cue;
      show({ cue, reply: false });
      timer = setTimeout(() => {
        if (!cue.reply || !cue.replyBy || !canSpeak(session.getState(), cue.replyBy) || blocked()) return clear();
        show({ cue, reply: true });
        timer = setTimeout(clear, 2100);
      }, 2200);
    });
    const reset = session.subscribe((s) => {
      if (
        trackers.get(session)?.history !== session.debug.events() ||
        blocked() ||
        (talking && (!canSpeak(s, talking.speaker) || (talking.replyBy && !canSpeak(s, talking.replyBy))))
      )
        clear();
    });
    document.addEventListener('visibilitychange', clear);
    return () => {
      clear();
      off();
      reset();
      document.removeEventListener('visibilitychange', clear);
    };
  }, [session, echo, enabled, busy, cutInDirector]);
  if (!echo || busy) return null;
  const id = visible?.reply ? visible.cue.replyBy : visible?.cue.speaker;
  const c = id && session.getState().entities[id];
  return (
    <aside className="lp-echo-voice">
      <div role="status" aria-live="polite" aria-atomic="true">
        {enabled && visible && c && (
          <div className="lp-echo-subtitle lp-frame">
            <PortraitImg portrait={c.portrait} name={t(c.name)} />
            <span>
              <b>{t(c.name)}</b>
              <br />
              {t(visible.reply ? (visible.cue.reply ?? visible.cue.line) : visible.cue.line)}
            </span>
          </div>
        )}
      </div>
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={() => {
            setEnabled(!enabled);
            try {
              window.localStorage.setItem(key, enabled ? 'off' : 'on');
            } catch {
              /* Session only. */
            }
          }}
        />
        {t('ui.echo.voice')}
      </label>
    </aside>
  );
}
