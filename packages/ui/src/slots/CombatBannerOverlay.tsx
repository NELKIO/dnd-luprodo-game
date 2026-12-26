/**
 * Центральный боевой баннер поверх 3D-арены (верхний центр, под полосой инициативы):
 * кратко и понятно объясняет происходящее в реальном времени (Всплеск действий, доп. атаки 2/2,
 * мультиатаки призывов, пересчёт бросков от «Точного удара» / «Щита», Контрзаклинание и др.).
 * Не перехватывает клики (`pointer-events: none`) и автоматически уступает место аниме-врезке (`CutInOverlay`).
 */
import type { GameSession } from '@luprodo/game';
import { type CSSProperties, memo, useEffect, useState, useSyncExternalStore } from 'react';
import { ArtIcon, PortraitImg } from '../components/Art';
import { useSessionValue } from '../context';
import { useT } from '../i18n/useT';
import { CombatBannerDirector, type CombatBannerItem } from './combatBanner';
import type { CutInDirector } from './cutIn';

export interface CombatBannerProps {
  session: GameSession;
  cutInDirector?: CutInDirector | undefined;
  director?: CombatBannerDirector | undefined;
}

const NOOP_SUB = () => () => {};
const NULL_GET = () => null;

export function CombatBannerCard(props: { item: CombatBannerItem }) {
  const t = useT();
  const { item } = props;
  const title = t(item.title);
  const actorLabel = item.actorName ? t(item.actorName) : title;
  return (
    <div
      className={`lp-cbanner is-${item.tone}`}
      data-combat-banner={item.tone}
      style={{ '--cbanner-dur': `${item.durationMs}ms` } as CSSProperties}
    >
      {item.portrait ? (
        <span className="lp-cbanner__media">
          <PortraitImg portrait={item.portrait} name={actorLabel} className="lp-cbanner__portrait" />
        </span>
      ) : item.icon ? (
        <span className="lp-cbanner__media lp-cbanner__media--icon">
          <ArtIcon icon={item.icon} label={title} className="lp-cbanner__icon" />
        </span>
      ) : null}
      <div className="lp-cbanner__text">
        <strong className="lp-cbanner__title">{title}</strong>
        {item.subtitle ? <span className="lp-cbanner__sub">{t(item.subtitle)}</span> : null}
        {item.description && <span className="lp-cbanner__description">{t(item.description)}</span>}
      </div>
      {item.portrait && item.icon ? (
        <span className="lp-cbanner__badge">
          <ArtIcon icon={item.icon} label={title} className="lp-cbanner__icon" />
        </span>
      ) : null}
    </div>
  );
}

export const CombatBanner = memo(function CombatBanner(props: CombatBannerProps) {
  const { session, cutInDirector } = props;
  const [own] = useState(() => new CombatBannerDirector());
  const director = props.director ?? own;

  useEffect(() => {
    const off = director.bind(session);
    return () => {
      off();
      if (director === own) director.dispose();
    };
  }, [session, director, own]);

  const item = useSyncExternalStore(director.subscribe, director.get, director.get);
  const cutInActive = useSyncExternalStore(
    cutInDirector ? cutInDirector.subscribe : NOOP_SUB,
    cutInDirector ? cutInDirector.get : NULL_GET,
    NULL_GET,
  );
  const reactionOpen = useSessionValue((_vm, s) => Boolean(s.getState().pendingReaction));

  useEffect(() => {
    director.setPaused(Boolean(cutInActive) || reactionOpen);
  }, [director, cutInActive, reactionOpen]);

  if (!item) return null;
  const cls = ['lp-cbanners', cutInActive ? 'is-cutin-hidden' : '', reactionOpen ? 'is-reaction-open' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={cls}
      aria-live="polite"
      aria-atomic="true"
      aria-hidden={cutInActive || reactionOpen ? true : undefined}
    >
      <CombatBannerCard key={item.id} item={item} />
    </div>
  );
});
