/**
 * Полоса инициативы (`09_ui_ux.md` §1.4): только в бою; портреты в порядке ходов, текущий крупнее и со знаком
 * «Безмолвного колокола», союзники и враги различаются рамкой, сходившие приглушены, сцепленные ходы отряда
 * объединены.
 */
import type { InitiativeEntryVM } from '@luprodo/game';
import type { CSSProperties } from 'react';
import { PortraitImg } from '../components/Art';
import { Bell } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

export function InitiativeBar(_: SlotProps) {
  const t = useT();
  const init = useSessionValue((vm) => vm.initiative());
  if (!init.inCombat) return null;
  return (
    <div className="lp-initiative">
      <div className="lp-initiative__round">
        <span className="lp-initiative__roundlabel">{t('ui.hud.round', { n: init.round })}</span>
      </div>
      <ol className="lp-initiative__list">
        {init.entries.map((e, i) => (
          <InitEntry key={e.entityId} e={e} index={i} />
        ))}
      </ol>
    </div>
  );
}

function InitEntry(props: { e: InitiativeEntryVM; index: number }) {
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
  ]
    .filter(Boolean)
    .join(' ');
  const name = t(e.name);
  return (
    <li className={cls} style={{ '--i': props.index } as CSSProperties}>
      <button
        type="button"
        className="lp-init__frame lp-portrait-frame"
        aria-label={name}
        aria-current={e.current ? 'true' : undefined}
        onClick={() => party && session.input.select([e.entityId])}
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
      </button>
      {e.current ? (
        <Bell key={`bell-${e.entityId}`} className="lp-init__bell" title={t('ui.hud.turnOf', { who: name })} />
      ) : null}
      <span className="lp-init__name">{name}</span>
    </li>
  );
}
