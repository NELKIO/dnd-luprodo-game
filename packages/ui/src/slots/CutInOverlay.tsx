/**
 * Аниме-врезка (cut-in) поверх 3D-боя (D18): диагональная лента с портретом, названием приёма и боевой фразой.
 * Появляется на старте пакета подачи (`session.presentation`, `phase === 'start'` — синхронно с анимацией, как
 * `FloatingText`), не перехватывает ввод (`pointer-events: none`) и скрыта от вспомогательных технологий
 * (`aria-hidden`: то же сообщает журнал боя). Логика отбора и очереди — `cutIn.ts`.
 */
import type { GameSession } from '@luprodo/game';
import { type CSSProperties, memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { PortraitImg } from '../components/Art';
import { useT } from '../i18n/useT';
import { CutInDirector, type CutInItem, type CutInVoiceRegistry, extractCutIns } from './cutIn';

export interface CutInOverlayProps {
  session: GameSession;
  /** Личные реплики героев (по `templateId` / `modelKey`). */
  voices?: CutInVoiceRegistry | undefined;
  /** Внешний режиссёр (тесты, общий для нескольких оверлеев); по умолчанию — свой. */
  director?: CutInDirector | undefined;
}

/** Разметка одной врезки (без подписок): удобно для галереи и тестов. */
export function CutInBanner(props: { item: CutInItem }) {
  const t = useT();
  const { item } = props;
  const name = t(item.actorName);
  return (
    <div
      className={`lp-cutin is-${item.kind} is-${item.accent}`}
      data-cutin={item.kind}
      style={{ '--cutin-dur': `${item.durationMs}ms` } as CSSProperties}
    >
      <div className="lp-cutin__band">
        <span className="lp-cutin__lines" />
        <span className="lp-cutin__edge lp-cutin__edge--top" />
        <span className="lp-cutin__edge lp-cutin__edge--bottom" />
        <div className="lp-cutin__portrait">
          <PortraitImg portrait={item.portrait} name={name} className="lp-cutin__img" />
        </div>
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

/**
 * Подписка оверлея на подачу событий и смену состояния сессии: сбрасывает устаревшие врезки при откате `seq`
 * (загрузка сохранения, прыжок к контрольной точке) или выходе из боя (кроме врезки самого завершения боя).
 */
export function bindCutInSession(
  session: Pick<GameSession, 'getState' | 'subscribe' | 'content'> & {
    presentation: Pick<GameSession['presentation'], 'subscribe'>;
  },
  director: CutInDirector,
  getVoices?: () => CutInVoiceRegistry | undefined,
): () => void {
  let lastSeq = session.getState().seq;
  const combatEndIds = new Set<string>();
  const offPres = director.bind(session.presentation, (events) => {
    const voices = getVoices?.();
    const items = extractCutIns(events, session.getState(), session.content, voices ? { voices } : {});
    if (events.some((e) => e.t === 'combatEnded')) {
      for (const item of items) combatEndIds.add(item.id);
    }
    return items;
  });
  const offState = session.subscribe((state) => {
    const seqDropped = state.seq < lastSeq;
    lastSeq = state.seq;
    if (seqDropped) {
      combatEndIds.clear();
      director.reset();
      return;
    }
    if (state.mode !== 'combat') {
      const cur = director.get();
      if (!cur || !combatEndIds.has(cur.id)) {
        combatEndIds.clear();
        director.reset();
      }
    } else if (combatEndIds.size > 0) {
      combatEndIds.clear();
    }
  });
  return () => {
    offPres();
    offState();
  };
}

export const CutInOverlay = memo(function CutInOverlay(props: CutInOverlayProps) {
  const { session } = props;
  const [own] = useState(() => new CutInDirector());
  const director = props.director ?? own;
  const voices = useRef(props.voices);
  voices.current = props.voices;

  useEffect(() => {
    const off = bindCutInSession(session, director, () => voices.current);
    return () => {
      off();
      if (director === own) director.dispose();
    };
  }, [session, director, own]);

  const item = useSyncExternalStore(director.subscribe, director.get, director.get);
  return (
    <div className="lp-cutins" aria-hidden="true">
      {item ? <CutInBanner key={item.id} item={item} /> : null}
    </div>
  );
});
