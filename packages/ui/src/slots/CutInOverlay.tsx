/** The queue owns contact time. React only paints, never holds up a turn. */
import type { GameSession } from '@luprodo/game';
import { type CSSProperties, memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useArt } from '../art';
import { PortraitImg } from '../components/Art';
import { useT } from '../i18n/useT';
import type { WorldToScreen } from '../types';
import { CutInDirector, type CutInItem, type CutInMode, type CutInVoiceRegistry, extractCutIns } from './cutIn';
import './cutInWave3.css';

export interface CutInOverlayProps {
  session: GameSession;
  voices?: CutInVoiceRegistry;
  director?: CutInDirector;
  mode?: CutInMode;
  worldToScreen?: WorldToScreen;
  blocked?(): boolean;
}

export function CutInBanner({ item }: { item: CutInItem }) {
  const t = useT();
  const name = t(item.actorName);
  const [x, y] = item.eyesUV ?? [0.5, 0.28];
  return (
    <div
      className={`lp-cutin is-${item.kind} is-${item.accent} lp-stroke`}
      data-cutin={item.kind}
      data-profile={item.profile ?? 'minor'}
      data-signature={item.signature}
      data-direction={item.direction}
      data-level={item.level}
      data-lane={item.lane}
      data-crit={item.crit}
      data-smite={item.smite}
      style={{ '--cutin-dur': `${item.durationMs}ms`, '--eyes': `${100 * x}% ${100 * y}%` } as CSSProperties}
    >
      <div className="lp-cutin__band">
        <span className="lp-cutin__lines" />
        <span className="lp-cutin__edge lp-cutin__edge--top" />
        <span className="lp-cutin__edge lp-cutin__edge--bottom" />
        <div className="lp-cutin__portrait">
          <PortraitImg portrait={item.portrait} name={name} className="lp-cutin__img" />
        </div>
        <span className="lp-stroke__mark" />
        <div className="lp-cutin__text">
          {item.badge ? <span className="lp-cutin__badge">{t(item.badge)}</span> : null}
          <span className="lp-cutin__title">{t(item.title)}</span>
          <span className="lp-cutin__actor">{name}</span>
          {item.shout ? <span className="lp-cutin__shout">{t('ui.cutin.quote', { text: item.shout })}</span> : null}
        </div>
      </div>
    </div>
  );
}

interface Binding {
  mode?: CutInMode;
  blocked?(): boolean;
  prepare?(item: CutInItem): void;
  project?: WorldToScreen;
}

export function bindCutInSession(
  session: Pick<GameSession, 'getState' | 'subscribe' | 'content'> &
    Partial<Pick<GameSession, 'live' | 'input'>> & {
      presentation: Pick<GameSession['presentation'], 'subscribe'>;
    },
  director: CutInDirector,
  getVoices?: () => CutInVoiceRegistry | undefined,
  options: Binding = {},
): () => void {
  let lastSeq = session.getState().seq;
  const generation = () => ('generation' in session.presentation ? session.presentation.generation : undefined);
  let lastGeneration = generation();
  let finalId: string | undefined;
  let playedRound: number | undefined;
  let packetRound = session.getState().combat?.round;
  let finishRound: number | undefined;
  const blocked = () => {
    const state = session.getState();
    return (
      options.blocked?.() ||
      !!state.pendingReaction ||
      !!state.dialogue ||
      state.mode === 'dialogue' ||
      session.input?.mode.kind === 'targeting'
    );
  };
  const reset = () => {
    finalId = playedRound = finishRound = undefined;
    packetRound = session.getState().combat?.round;
    director.reset();
  };
  const checkGeneration = () => {
    if (generation() !== lastGeneration) reset();
    lastGeneration = generation();
  };
  const offPres = director.bind(
    session.presentation,
    (events) => {
      checkGeneration();
      const state = session.getState();
      if (events.some((e) => e.t === 'combatStarted')) reset();
      finalId = undefined;
      if (blocked()) return [];
      packetRound = state.combat?.round ?? packetRound;
      const items = extractCutIns(events, state, session.content, { voices: getVoices?.(), mode: options.mode });
      const top = items[0];
      if (
        !top ||
        (top.profile &&
          packetRound !== undefined &&
          (top.profile === 'bossFinish' ? finishRound : playedRound) === packetRound)
      )
        return [];
      finalId = events.some((e) => e.t === 'combatEnded') ? top.id : undefined;
      options.prepare?.(top);
      return items;
    },
    (item) => {
      if (blocked() || generation() !== lastGeneration) return;
      const project = options.project;
      if (project) {
        const point = (id: string) => {
          const p = session.live?.get(id)?.pos;
          return p && project({ ...p, y: p.y + 1.9 });
        };
        const from = point(item.actorId);
        const to = item.target ? point(item.target) : undefined;
        if (!from?.visible || (item.target && !to?.visible)) return;
        const reverse = to ? to.x < from.x : item.kind === 'reaction';
        item.direction = reverse ? 'left' : 'right';
        const h = globalThis.innerHeight || 1;
        const occupied = (low: number, high: number) =>
          [from, to].some((p) => p?.visible && p.y / h > low && p.y / h < high);
        if (occupied(0.13, 0.37)) {
          if (occupied(0.47, 0.71)) return;
          item.lane = 'lower';
        }
      }
      if (director.offer(item) && item.profile) {
        playedRound = packetRound;
        if (item.profile === 'bossFinish') finishRound = packetRound;
      }
    },
  );
  const offState = session.subscribe((state) => {
    checkGeneration();
    if (state.seq < lastSeq || (state.mode !== 'combat' && !finalId)) reset();
    else if (blocked()) director.reset();
    lastSeq = state.seq;
  });
  return () => {
    offPres();
    offState();
  };
}

export const CutInOverlay = memo(function CutInOverlay(props: CutInOverlayProps) {
  const { session, mode, worldToScreen, blocked } = props;
  const [own] = useState(() => new CutInDirector());
  const director = props.director ?? own;
  const voices = useRef(props.voices);
  voices.current = props.voices;
  const art = useArt();
  const portraits = useRef(art);
  portraits.current = art;
  useEffect(() => {
    const off = bindCutInSession(session, director, () => voices.current, {
      mode,
      project: worldToScreen,
      blocked,
      prepare(item) {
        const url = portraits.current.portrait(item.portrait);
        if (url && typeof Image !== 'undefined') new Image().src = url;
      },
    });
    return () => {
      off();
      director.reset();
    };
  }, [session, director, mode, worldToScreen, blocked]);
  const item = useSyncExternalStore(director.subscribe, director.get, director.get);
  return (
    <div className="lp-cutins lp-strokes" aria-hidden="true">
      {item ? <CutInBanner key={item.id} item={item} /> : null}
    </div>
  );
});
