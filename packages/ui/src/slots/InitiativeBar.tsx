/**
 * Полоса инициативы (`09_ui_ux.md` §1.4): только в бою; портреты в порядке ходов, текущий крупнее и с золотой
 * подсветкой активного хода, мини-полосы HP под портретами, двусторонняя связь с осмотром/фокусом:
 * — клик по врагу на сцене подсвечивает его портрет в полосе;
 * — клик по любому портрету в полосе (союзник ИЛИ враг) фокусирует камеру и подсвечивает существо на карте.
 */
import type { InitiativeEntryVM } from '@luprodo/game';
import type { CSSProperties } from 'react';
import { PortraitImg } from '../components/Art';
import { TurnBadge } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

export function InitiativeBar(_: SlotProps) {
  const t = useT();
  const data = useSessionValue((vm, s) => ({
    init: vm.initiative(),
    inspected: s.input.snapshot().inspected,
  }));
  if (!data.init.inCombat) return null;
  return (
    <div className="lp-initiative">
      <div className="lp-initiative__round">
        <span className="lp-initiative__roundlabel">{t('ui.hud.round', { n: data.init.round })}</span>
      </div>
      <ol className="lp-initiative__list">
        {data.init.entries.map((e, i) => (
          <InitEntry key={e.entityId} e={e} index={i} inspected={!!e.inspected || data.inspected === e.entityId} />
        ))}
      </ol>
    </div>
  );
}

function InitEntry(props: { e: InitiativeEntryVM; index: number; inspected: boolean }) {
  const { session } = useUi();
  const t = useT();
  const e = props.e;
  const tip = useTip({ kind: 'entity', id: e.entityId });
  const party = e.faction === 'party';
  const cls = [
    'lp-init',
    `is-${e.faction}`,
    e.current ? 'is-current' : '',
    e.acted ? 'is-acted' : '',
    e.life !== 'alive' ? `is-${e.life}` : '',
    e.linkedWithPrev ? 'is-linked' : '',
    props.inspected ? 'is-inspected' : '',
    e.hovered ? 'is-hovered' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const name = t(e.name);
  const hpPct = e.hp && e.hp.max > 0 ? Math.max(0, Math.min(100, (e.hp.shown / e.hp.max) * 100)) : 0;

  return (
    <li
      className={cls}
      style={{ '--i': props.index } as CSSProperties}
      data-init-entity={e.entityId}
      data-inspected={props.inspected ? '1' : undefined}
    >
      <button
        type="button"
        className="lp-init__frame lp-portrait-frame"
        aria-label={name}
        aria-current={e.current ? 'true' : undefined}
        aria-pressed={props.inspected || undefined}
        title={t('ui.hud.focusTarget', { who: name })}
        onClick={() => {
          session.input.focus?.(e.entityId);
          if (party) session.input.select([e.entityId]);
        }}
        {...tip}
      >
        <PortraitImg portrait={e.portrait} name={name} />
        {e.life === 'dead' ? (
          <span className="lp-init__dead">
            <Glyph name="skull" />
          </span>
        ) : null}
        <span className="lp-init__score" title={t('ui.hud.initiative', { n: e.initiative })}>
          {e.initiative}
        </span>
        {e.ac !== undefined && e.life !== 'dead' ? (
          <span className="lp-init__ac lp-num" title={t('ui.hud.acValue', { n: e.ac })}>
            {e.ac}
          </span>
        ) : null}
      </button>
      {e.hp && e.life !== 'dead' ? (
        <span className="lp-init__hp" style={{ '--init-hp': `${hpPct}%` } as CSSProperties}>
          <span className="lp-init__hpfill" />
        </span>
      ) : null}
      {e.current ? <TurnBadge className="lp-init__turn" title={t('ui.hud.turnOf', { who: name })} /> : null}
      <span className="lp-init__name">{name}</span>
    </li>
  );
}
