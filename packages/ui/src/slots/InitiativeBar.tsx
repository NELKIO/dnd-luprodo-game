/**
 * Полоса инициативы (`09_ui_ux.md` §1.4): только в бою; портреты в порядке ходов, текущий крупнее и с золотой
 * подсветкой активного хода, мини-полосы HP под портретами, двусторонняя связь с осмотром/фокусом:
 * — клик по врагу на сцене подсвечивает его портрет в полосе;
 * — клик по любому портрету в полосе (союзник ИЛИ враг) фокусирует камеру и подсвечивает существо на карте.
 */
import { type BellVM, hasField20, type InitiativeEntryVM } from '@luprodo/game';
import { type CSSProperties, memo, useContext, useEffect, useRef, useState } from 'react';
import { summonIconFor } from '../art';
import { ArtIcon, PortraitImg } from '../components/Art';
import { TurnBadge } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useHudValue, useUi } from '../context';
import { useT } from '../i18n/useT';
import { deepEqual } from '../store';
import { TipStoreContext, useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';
import { targetPortrait } from './portraitTarget';
import { bondLabel, summonBond } from './summonBond';

type SharedTurnFields = {
  inTurnGroup?: boolean;
  canSwitchTurn?: boolean;
  turnDone?: boolean;
};

type TurnGroupInput = {
  selectEntity?: (id: string) => void;
};

type SummonMeta = {
  bond: ReturnType<typeof summonBond>;
  icon?: string;
  kind?: string;
};

const LEGENDARY_POOLS = ['legendaryResistance', 'legendaryActions'] as const;
type LegendaryPool = {
  id: (typeof LEGENDARY_POOLS)[number];
  name: string;
  current: number;
  max: number;
};

export function BellScore({ bell }: { bell: BellVM }) {
  const t = useT();
  const target = Math.min(9, Math.max(1, bell.target || 3));
  return (
    <div className="lp-bell lp-frame" role="status" title={t('ui.bell.when')}>
      <div>
        <strong className="lp-title">{t('ui.bell.title')}</strong>
        <small>{t(`ui.bell.${bell.controller}`)}</small>
      </div>
      <div>
        {(['alpha', 'beta'] as const).map((side) => (
          <span className="lp-bell__row" key={side}>
            {t(`ui.bell.team.${side}`)}
            <b className="lp-num">
              {bell[side]}/{target}
            </b>
            {Array.from({ length: target }, (_, i) => i + 1).map((n) => (
              <i key={n} aria-hidden="true" className={n <= bell[side] ? 'is-full' : ''} />
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

function initiativeKey(entry: InitiativeEntryVM, index: number) {
  return entry.slotKey ?? `entity:${entry.entityId}:${index}`;
}

export function InitiativeBar(_: SlotProps) {
  const t = useT();
  const data = useHudValue((vm, s) => {
    const init = vm.initiative();
    const st = s.getState();
    const partyMembers = new Set(st.party.members);
    const summons: Record<string, SummonMeta> = {};
    const legendary: Record<string, LegendaryPool[]> = {};
    for (const e of init.entries) {
      const ent = st.entities[e.entityId];
      if (ent && e.life !== 'dead' && !legendary[e.entityId]) {
        for (const id of LEGENDARY_POOLS) {
          const pool = ent.resources[id];
          const def = s.content.resources[id];
          if (!pool || !def || pool.max <= 0) continue;
          const pools = legendary[e.entityId] ?? [];
          legendary[e.entityId] = pools;
          pools.push({
            id,
            name: def.name,
            current: Math.max(0, Math.min(pool.current, pool.max)),
            max: pool.max,
          });
        }
      }
      const explicitSummon = Boolean(
        (e as { isSummon?: boolean }).isSummon ||
          ent?.summon ||
          (ent as { summonedBy?: string } | undefined)?.summonedBy,
      );
      if (explicitSummon || (e.faction === 'party' && ent && !partyMembers.has(e.entityId))) {
        const icon = summonIconFor(
          ent?.templateId,
          ent?.modelKey ?? (e.portrait === 'spiritual-weapon' ? 'spiritual-weapon' : undefined),
        );
        summons[e.entityId] = {
          bond: summonBond(s, e.entityId),
          ...(icon ? { icon } : {}),
          ...(ent?.templateId ? { kind: ent.templateId } : {}),
        };
      }
    }
    return {
      init,
      field20: hasField20(st.combat?.field),
      summons,
      legendary,
      inspected: s.input.snapshot().inspected,
      targeting: s.input.mode.kind === 'targeting',
    };
  });
  const list = useRef<HTMLOListElement>(null);
  const { mobile } = useUi();
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const active = hoverId ?? focusId ?? data.init.entries.find((e) => e.hovered)?.entityId;
  const paired = new Set<string>();
  if (active) {
    for (const [summonId, meta] of Object.entries(data.summons)) {
      const ownerId = meta.bond?.ownerId;
      if (ownerId && (summonId === active || ownerId === active)) {
        paired.add(ownerId);
        paired.add(summonId);
      }
    }
  }
  const [tapped, setTapped] = useState<string | null>(null);
  const tappedEntry = mobile && !data.targeting && data.init.entries.find((e, i) => initiativeKey(e, i) === tapped);
  useEffect(() => {
    if (!tapped) return;
    const timer = setTimeout(() => setTapped(null), 3000);
    return () => clearTimeout(timer);
  }, [tapped]);
  const activeEntry = data.init.entries[data.init.currentIndex];
  const current = activeEntry && initiativeKey(activeEntry, data.init.currentIndex);
  useEffect(() => {
    if (!mobile || !current) return;
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [mobile, current]);
  if (!data.init.inCombat) return null;
  const portraits = data.init.entries.map((e, i) => (
    <InitEntry
      key={initiativeKey(e, i)}
      onTap={setTapped}
      e={e}
      index={i}
      inspected={!!e.inspected || data.inspected === e.entityId}
      targeting={data.targeting}
      summon={data.summons[e.entityId]}
      paired={paired.has(e.entityId)}
      onHover={setHoverId}
      onFocus={setFocusId}
      legendary={data.legendary[e.entityId]}
    />
  ));
  if (data.field20) {
    const low = data.init.entries.findIndex((entry) => entry.initiative < 20);
    const title = t.lang === 'ru' ? 'Ход поля · 20 после ничьих' : 'Field turn · 20 after ties';
    portraits.splice(
      low < 0 ? portraits.length : low,
      0,
      <li key="field20" className="lp-field20" aria-label={title} title={title}>
        20
      </li>,
    );
  }
  return (
    <div className={`lp-initiative-wrap${data.init.bell ? ' lp-bell-stack' : ''}`}>
      {data.init.bell && <BellScore bell={data.init.bell} />}
      {tappedEntry && (
        <div className="lp-init-caption lp-frame" role="status">
          {t(tappedEntry.name)} · {t('ui.hud.initiative', { n: tappedEntry.initiative })}
        </div>
      )}
      <div className="lp-initiative">
        <div className="lp-initiative__round">
          <span className="lp-initiative__roundlabel">{t('ui.hud.round', { n: data.init.round })}</span>
        </div>
        <ol ref={list} className="lp-initiative__list" data-count={portraits.length}>
          {portraits}
        </ol>
      </div>
    </div>
  );
}

const InitEntry = memo(
  function InitEntry(props: {
    e: InitiativeEntryVM;
    index: number;
    inspected: boolean;
    targeting: boolean;
    paired: boolean;
    onTap(key: string): void;
    onHover(id: string | null): void;
    onFocus(id: string | null): void;
    summon?: SummonMeta | undefined;
    legendary?: LegendaryPool[] | undefined;
  }) {
    const { session, setWindows, mobile } = useUi();
    const tips = useContext(TipStoreContext);
    const t = useT();
    const e = props.e;
    const tg = e as InitiativeEntryVM & SharedTurnFields;
    const inTurnGroup = tg.inTurnGroup === true;
    const canSwitchTurn = tg.canSwitchTurn === true;
    const turnDone = tg.turnDone === true;
    const isSummon = Boolean(props.summon);
    const tip = useTip(props.targeting ? undefined : { kind: 'entity', id: e.entityId });
    const marks = useHudValue((vm) => {
      const portrait = vm.portrait(e.entityId);
      return { concentration: portrait?.concentration?.name, statuses: portrait?.statuses.slice(0, 3) };
    });
    const party = e.faction === 'party';
    const cls = [
      'lp-init',
      `is-${e.faction}`,
      isSummon ? 'is-summon' : '',
      props.paired ? 'is-bonded' : '',
      e.current ? 'is-current' : '',
      e.acted ? 'is-acted' : '',
      inTurnGroup ? 'is-turn-group' : '',
      canSwitchTurn ? 'is-turn-switchable' : '',
      turnDone ? 'is-turn-done' : '',
      e.life !== 'alive' ? `is-${e.life}` : '',
      e.banished ? 'is-banished' : '',
      e.linkedWithPrev ? 'is-linked' : '',
      props.inspected ? 'is-inspected' : '',
      props.targeting && e.life !== 'dead' && !e.banished ? 'is-targetable' : '',
      e.hovered ? 'is-hovered' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const name = t(e.name);
    const bond = bondLabel(t, props.summon?.bond);
    const initiative = t('ui.hud.initiative', { n: e.initiative });
    const frameTitle =
      canSwitchTurn && !e.current ? t('ui.initiative.switchTurn') : t('ui.hud.focusTarget', { who: name });
    const hpPct = e.hp && e.hp.max > 0 ? Math.max(0, Math.min(100, (e.hp.shown / e.hp.max) * 100)) : 0;
    const openProfile = () => {
      tips.closeAll();
      session.input.inspect?.(e.entityId);
      setWindows((w) => ({ ...w, sheet: e.entityId }));
    };
    const pickOf = () => {
      const pos = session.live.get(e.entityId)?.pos ?? session.getState().entities[e.entityId]?.pos;
      return { entity: e.entityId, ...(pos ? { point: pos } : {}) };
    };

    return (
      <li
        className={cls}
        style={{ '--i': props.index } as CSSProperties}
        data-init-entity={e.entityId}
        data-init-slot={initiativeKey(e, props.index)}
        data-inspected={props.inspected ? '1' : undefined}
        data-summon={isSummon ? '1' : undefined}
      >
        <button
          type="button"
          className="lp-init__frame lp-portrait-frame"
          data-lp-portrait-target="1"
          aria-label={[name, initiative, bond].filter(Boolean).join(' · ')}
          aria-current={e.current ? 'true' : undefined}
          aria-pressed={props.inspected || undefined}
          title={props.targeting ? undefined : bond || frameTitle}
          {...tip}
          onFocus={(ev) => {
            tip.onFocus?.(ev);
            props.onFocus(e.entityId);
          }}
          onBlur={() => {
            tip.onBlur?.();
            props.onFocus(null);
          }}
          onPointerEnter={(ev) => {
            props.onHover(e.entityId);
            tip.onPointerEnter?.(ev);
            if (props.targeting && !mobile) session.input.pointerMove(pickOf());
          }}
          onPointerLeave={() => {
            props.onHover(null);
            tip.onPointerLeave?.();
            if (props.targeting && !mobile) session.input.clearHover?.();
          }}
          onClick={(ev) => {
            if (props.targeting) {
              ev.currentTarget.blur();
              return targetPortrait(session.input, pickOf(), mobile);
            }
            if (mobile) props.onTap(initiativeKey(e, props.index));
            if (mobile && !party && props.inspected) return setWindows((w) => ({ ...w, sheet: e.entityId }));
            // Switching already emits turnStarted, including restored shared turns.
            if (!party || !canSwitchTurn) session.input.focus?.(e.entityId);
            if (party) {
              const selectEntity = (session.input as TurnGroupInput).selectEntity;
              if (canSwitchTurn && selectEntity) selectEntity(e.entityId);
              else session.input.select([e.entityId]);
            }
          }}
          onDoubleClick={props.targeting ? undefined : openProfile}
          onContextMenu={(ev) => {
            ev.preventDefault();
            openProfile();
          }}
        >
          {isSummon && (props.summon?.icon || !e.portrait || e.portrait === 'spiritual-weapon') ? (
            <ArtIcon
              icon={props.summon?.icon ?? props.summon?.kind}
              kind={props.summon?.kind}
              label={name}
              className="lp-init__summon-art"
            />
          ) : (
            <PortraitImg portrait={e.portrait} name={name} />
          )}
          {isSummon ? (
            <span className="lp-init__summon" title={bond || t('ui.initiative.summon')}>
              <Glyph name="sparkles" />
            </span>
          ) : null}
          {e.life === 'dead' ? (
            <span className="lp-init__dead">
              <Glyph name="skull" />
            </span>
          ) : null}
          {e.life !== 'dead' && (
            <span className="lp-init__marks">
              {marks.concentration && (
                <span title={props.targeting ? undefined : t('ui.hud.concentration', { action: marks.concentration })}>
                  <Glyph name="concentration" />
                </span>
              )}
              {!mobile &&
                marks.statuses?.map((st) => (
                  <ArtIcon key={st.instanceId} icon={st.icon} kind={st.statusId} label={t(st.name)} />
                ))}
            </span>
          )}
          <span className="lp-init__score" title={initiative}>
            {e.initiative}
          </span>
          {e.ac !== undefined && e.life !== 'dead' ? (
            <span className="lp-init__ac lp-num" title={t('ui.hud.acValue', { n: e.ac })}>
              <Glyph name="shield" />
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
        {!party && !props.targeting ? (
          <button
            type="button"
            className="lp-init__examine"
            data-init-examine={e.entityId}
            aria-label={t('ui.sheet.examineTarget', { who: name })}
            title={t('ui.sheet.examineTarget', { who: name })}
            onClick={(ev) => {
              ev.stopPropagation();
              openProfile();
            }}
          >
            <Glyph name="eye" />
          </button>
        ) : null}
        {props.legendary && (
          <span className="lp-init__legendary" data-legendary-pips>
            {props.legendary.map(({ id, name, current, max }) => {
              const label = `${t(name)}: ${t('ui.hud.uses', { current, max })}`;
              return (
                <span
                  key={id}
                  data-legendary-resource={id}
                  role="img"
                  title={props.targeting ? undefined : label}
                  aria-label={label}
                >
                  <Glyph name={id === 'legendaryActions' ? 'sword' : 'shield'} />
                  {current}/{max}
                </span>
              );
            })}
          </span>
        )}
        <span className="lp-init__name" title={name}>
          {name}
        </span>
      </li>
    );
  },
  // Pools and summon metadata change independently of the initiative VM.
  deepEqual,
);
