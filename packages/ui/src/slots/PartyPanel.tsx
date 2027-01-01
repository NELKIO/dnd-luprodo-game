/**
 * Портреты отряда (`09_ui_ux.md` §1.1): HP с временными хитами и «следом» урона, состояния, ромб концентрации,
 * вдохновение, повышение уровня, состояние жизни и спасброски от смерти, сцепка, знак хода. Клик — выбор
 * (Shift/Ctrl — добавить), на портрет можно бросить предмет — передача.
 */
import type { PartyVM, PortraitVM } from '@luprodo/game';
import { type CSSProperties, memo, useContext, useMemo } from 'react';
import { PortraitImg } from '../components/Art';
import { HpBar, TurnBadge } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { StatusRow } from '../components/Status';
import { useHudValue, useUi } from '../context';
import { type DragItem, useDropTarget } from '../dnd/dnd';
import { useT } from '../i18n/useT';
import { deepEqual } from '../store';
import { TipStoreContext, useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';
import { targetPortrait } from './portraitTarget';

type SharedTurnFields = {
  inTurnGroup?: boolean;
  canSwitchTurn?: boolean;
  turnDone?: boolean;
};

type TurnGroupInput = {
  selectEntity?: (id: string) => void;
};

function formatCr(cr: number): string {
  if (cr === 0.125) return '1/8';
  if (cr === 0.25) return '1/4';
  if (cr === 0.5) return '1/2';
  return String(cr);
}

function linkedToPrev(party: PartyVM, i: number): boolean {
  const m = party.members[i];
  const prev = party.members[i - 1];
  if (!m || !prev || m.group < 0 || m.group !== prev.group) return false;
  return (party.groups[m.group]?.length ?? 0) > 1;
}

export function PartyPanel({ onPick }: SlotProps & { onPick?: () => void }) {
  const t = useT();
  const data = useHudValue((vm, s) => ({
    party: vm.party(),
    targeting: s.input.mode.kind === 'targeting',
  }));
  return (
    <nav className="lp-party" aria-label={t('ui.hud.party')}>
      {data.party.members.map((m, i) => (
        <PartyMember
          key={m.id}
          onPick={onPick}
          m={m}
          linked={linkedToPrev(data.party, i)}
          index={i}
          targeting={data.targeting}
        />
      ))}
    </nav>
  );
}

const PartyMember = memo(
  function PartyMember(props: {
    onPick?: () => void;
    m: PortraitVM;
    linked: boolean;
    index: number;
    targeting: boolean;
  }) {
    const { session, send, setWindows } = useUi();
    const tips = useContext(TipStoreContext);
    const t = useT();
    const m = props.m;
    const tg = m as PortraitVM & SharedTurnFields;
    const inTurnGroup = tg.inTurnGroup === true;
    const canSwitchTurn = tg.canSwitchTurn === true;
    const turnDone = tg.turnDone === true;
    const tip = useTip(props.targeting ? undefined : { kind: 'entity', id: m.id });
    const concTip = useTip(props.targeting ? undefined : m.concentration?.tooltip);
    const name = t(m.name);
    const target = useMemo(
      () => ({
        accept: (item: DragItem) => 'container' in item.from || item.from.owner !== m.id,
        drop: (item: DragItem) => {
          if (!('container' in item.from))
            send({ t: 'transferItem', itemId: item.itemId, from: item.from.owner, to: m.id });
          else if ('prop' in item.from.container)
            send({ t: 'transferItem', itemId: item.itemId, from: { prop: item.from.container.prop }, to: m.id });
        },
      }),
      [m.id, send],
    );
    const drop = useDropTarget(`party:${m.id}`, target);
    const cls = [
      'lp-member',
      m.selected ? 'is-selected' : '',
      m.isTurn ? 'is-turn' : '',
      inTurnGroup ? 'is-turn-group' : '',
      canSwitchTurn ? 'is-turn-switchable' : '',
      turnDone ? 'is-turn-done' : '',
      m.bloodied ? 'is-bloodied' : '',
      m.banished ? 'is-banished' : '',
      props.targeting && !m.banished ? 'is-targetable' : '',
      `is-${m.life}`,
      props.linked ? 'is-linked' : '',
      drop.state !== 'idle' ? `drop-${drop.state}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const selectEntity = (session.input as TurnGroupInput).selectEntity;
    const switchTurn = canSwitchTurn && !m.isTurn && !!selectEntity;
    const profileLabel = t('ui.party.openProfile', { name });
    const actionLabel = switchTurn ? `${name} — ${t('ui.initiative.switchTurn')}` : profileLabel;
    const openProfile = () => {
      tips.closeAll();
      setWindows((w) => ({ ...w, sheet: w.sheet === m.id ? undefined : m.id }));
      session.input.focus?.(m.id);
      if (session.getState().mode !== 'combat') session.input.select([m.id]);
    };
    const pickOf = () => {
      const pos = session.live.get(m.id)?.pos ?? session.getState().entities[m.id]?.pos;
      return { entity: m.id, ...(pos ? { point: pos } : {}) };
    };
    return (
      <div className={cls} {...drop.attrs} style={{ '--i': props.index } as CSSProperties}>
        {props.linked ? (
          <span className="lp-member__chain" title={t('ui.hud.linked')}>
            <Glyph name="chain" />
          </span>
        ) : null}
        <button
          type="button"
          className="lp-member__frame lp-portrait-frame"
          data-lp-portrait-target="1"
          data-party-profile={m.id}
          aria-pressed={m.selected}
          aria-label={props.targeting ? name : actionLabel}
          title={props.targeting ? undefined : actionLabel}
          {...tip}
          onPointerEnter={(e) => {
            tip.onPointerEnter?.(e);
            if (props.targeting && !props.onPick) session.input.pointerMove(pickOf());
          }}
          onPointerLeave={() => {
            tip.onPointerLeave?.();
            if (props.targeting && !props.onPick) session.input.clearHover?.();
          }}
          onClick={(e) => {
            props.onPick?.();
            if (props.targeting) {
              e.currentTarget.blur();
              return targetPortrait(session.input, pickOf(), !!props.onPick);
            }
            const additive = e.shiftKey || e.ctrlKey || e.metaKey;
            if (additive) {
              session.input.select([m.id], { additive: true });
              return;
            }
            if (switchTurn) {
              tips.closeAll();
              return selectEntity(m.id);
            }
            openProfile();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            if (props.targeting) return;
            props.onPick?.();
            openProfile();
          }}
          onDoubleClick={() => {
            if (!props.targeting) session.input.focus?.(m.id);
          }}
        >
          <PortraitImg portrait={m.portrait} name={name} />
          {m.isTurn ? (
            <TurnBadge className="lp-member__turn" title={t('ui.hud.yourTurn')} />
          ) : canSwitchTurn ? (
            <span className="lp-member__turnready" title={t('ui.initiative.switchTurn')} aria-hidden="true" />
          ) : null}
          {m.life !== 'alive' ? (
            <span className="lp-member__life">
              <Glyph name={m.life === 'dead' ? 'skull' : 'downed'} />
              <span>{t(`ui.hud.life.${m.life}`)}</span>
            </span>
          ) : null}
          {m.levelUp ? (
            <span className="lp-member__levelup" title={t('ui.hud.levelUp', { level: m.levelUp.level })}>
              <Glyph name="star" />
            </span>
          ) : null}
          {m.leader ? (
            <span className="lp-member__leader" title={t('ui.hud.leader')}>
              <Glyph name="crown" />
            </span>
          ) : null}
          <span className="lp-member__ac" title={t('ui.hud.acValue', { n: m.ac })}>
            <Glyph name="shield" />
            <span>{m.ac}</span>
          </span>
        </button>
        <div className="lp-member__info">
          <button
            type="button"
            className="lp-member__select"
            data-party-select={m.id}
            aria-pressed={m.selected}
            aria-label={`${name} — ${canSwitchTurn && !m.isTurn ? t('ui.initiative.switchTurn') : t('ui.party.select')}`}
            title={
              props.targeting
                ? undefined
                : canSwitchTurn && !m.isTurn
                  ? t('ui.initiative.switchTurn')
                  : t('ui.party.select')
            }
            onClick={(e) => {
              props.onPick?.();
              if (props.targeting) {
                e.currentTarget.blur();
                return targetPortrait(session.input, pickOf(), !!props.onPick);
              }
              const additive = e.shiftKey || e.ctrlKey || e.metaKey;
              if (!additive && selectEntity) {
                selectEntity(m.id);
              } else {
                session.input.select([m.id], { additive });
              }
              if (!additive && !canSwitchTurn) session.input.focus?.(m.id);
            }}
            onDoubleClick={() => {
              if (!props.targeting) session.input.focus?.(m.id);
            }}
          >
            <span className="lp-member__name">
              <span className="lp-member__nametext" title={props.targeting ? undefined : name}>
                {name}
              </span>
              <span className="lp-member__level">
                {m.level === 0 && m.cr !== undefined
                  ? t('ui.hud.cr', { n: formatCr(m.cr) })
                  : t('ui.hud.level', { n: m.level })}
              </span>
            </span>
            <HpBar current={m.hp.current} max={m.hp.max} temp={m.hp.temp} shown={m.hp.shown} bloodied={m.bloodied} />
          </button>
          <div className="lp-member__marks">
            {switchTurn && !props.targeting && (
              <button
                type="button"
                className="lp-member__profile"
                aria-label={profileLabel}
                title={profileLabel}
                onClick={() => {
                  props.onPick?.();
                  openProfile();
                }}
              >
                <Glyph name="book" />
              </button>
            )}
            {m.concentration ? (
              <span
                className="lp-conc"
                {...concTip}
                title={props.targeting ? undefined : t('ui.hud.concentration', { action: m.concentration.name })}
              >
                <Glyph name="concentration" />
              </span>
            ) : null}
            {m.inspiration ? (
              <span className="lp-inspiration" title={t('ui.hud.inspiration')}>
                <Glyph name="inspiration" />
              </span>
            ) : null}
            {m.life === 'downed' ? (
              <span className="lp-deathsaves" title={t('ui.hud.deathSaves', { s: m.deathSaves.s, f: m.deathSaves.f })}>
                {[0, 1, 2].map((k) => (
                  <i key={`s${k}`} className={k < m.deathSaves.s ? 'is-s' : ''} />
                ))}
                {[0, 1, 2].map((k) => (
                  <i key={`f${k}`} className={k < m.deathSaves.f ? 'is-f' : ''} />
                ))}
              </span>
            ) : null}
            <StatusRow chips={m.statuses} />
          </div>
        </div>
      </div>
    );
  },
  (a, b) =>
    a.onPick === b.onPick &&
    a.linked === b.linked &&
    a.index === b.index &&
    a.targeting === b.targeting &&
    (a.m === b.m || deepEqual(a.m, b.m)),
);
