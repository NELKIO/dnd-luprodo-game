/**
 * Хотбар (`09_ui_ux.md` §1.2–1.3): вкладки «Все / Общее / Класс / Заклинания / Предметы», номера клавиш 1–0,
 * значки стоимости в углу (● ▲ ◆, круг ячейки), заряды, недоступные — затемнены, причины — в тултипе.
 * Наведение подсвечивает траты в полосе ресурсов; у заклинаний с апкастом — «ящик» кругов. Справа — медальон
 * «Конец хода», слева (bg3) — компактный портрет активного персонажа.
 */
import type { HotbarSlotVM, HotbarTabId, HotbarVM } from '@luprodo/game';
import { memo, useState } from 'react';
import { ArtIcon, PortraitImg } from '../components/Art';
import { HpBar, TurnBadge } from '../components/Bits';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, useSessionValue, useUi } from '../context';
import { roman, useT } from '../i18n/useT';
import { LAYOUTS } from '../layout/layouts';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

const ECONOMY_GLYPH: Partial<Record<HotbarSlotVM['economy'], GlyphName>> = {
  action: 'action',
  bonus: 'bonus',
  reaction: 'reaction',
};

type TabSel = HotbarTabId | 'all';

const SlotButton = memo(function SlotButton(props: { s: HotbarSlotVM; actor: string }) {
  const { session, setPreview } = useUi();
  const t = useT();
  const s = props.s;
  const tip = useTip(s.tooltip);
  const name = t(s.name);
  const cls = [
    'lp-slot',
    `is-${s.economy}`,
    s.enabled ? '' : 'is-disabled',
    s.active ? 'is-active' : '',
    s.spellLevel === 0 ? 'is-cantrip' : '',
    s.spellLevel ? 'is-spell' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const eco = ECONOMY_GLYPH[s.economy];
  const upcast = s.upcast && s.upcast.length > 1 ? s.upcast : null;
  return (
    <div className="lp-slot-wrap" onPointerEnter={() => setPreview(s.costs)} onPointerLeave={() => setPreview(null)}>
      <button
        type="button"
        className={cls}
        aria-label={name}
        aria-disabled={!s.enabled}
        onClick={() => session.input.beginAction(s.choice, props.actor)}
        {...tip}
      >
        <ArtIcon icon={s.icon} kind={s.choice.action} label={name} />
        {s.hotkey ? <kbd className="lp-slot__key">{s.hotkey}</kbd> : null}
        {eco ? (
          <span className={`lp-slot__eco lp-pip--${s.economy}`}>
            <Glyph name={eco} />
          </span>
        ) : null}
        {s.spellLevel ? <span className="lp-slot__level">{roman(s.spellLevel)}</span> : null}
        {s.concentration ? (
          <span className="lp-slot__conc">
            <Glyph name="concentration" />
          </span>
        ) : null}
        {s.uses ? <span className="lp-slot__uses">{t('ui.hud.uses', s.uses)}</span> : null}
      </button>
      {upcast ? (
        <span className="lp-slot__drawer">
          {upcast.map((lv) => (
            <button
              key={lv}
              type="button"
              className="lp-slot__upcast"
              onClick={() => session.input.beginAction({ ...s.choice, slotLevel: lv }, props.actor)}
            >
              {roman(lv)}
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
});

function ActorCard(props: { actor: string; compact: boolean }) {
  const t = useT();
  const p = useSessionValue((vm) => vm.portrait(props.actor));
  const tip = useTip({ kind: 'entity', id: props.actor });
  if (!p) return null;
  const name = t(p.name);
  return (
    <div className={`lp-actorcard ${props.compact ? 'is-compact' : ''} ${p.isTurn ? 'is-turn' : ''}`} {...tip}>
      <div className="lp-actorcard__frame lp-portrait-frame">
        <PortraitImg portrait={p.portrait} name={name} />
        {p.isTurn ? <TurnBadge className="lp-actorcard__turn" title={t('ui.hud.yourTurn')} /> : null}
      </div>
      {!props.compact ? (
        <div className="lp-actorcard__ac" title={t('ui.hud.acValue', { n: p.ac })}>
          <Glyph name="shield" />
          <span>{p.ac}</span>
        </div>
      ) : null}
      <div className="lp-actorcard__name">{name}</div>
      {!props.compact ? (
        <HpBar current={p.hp.current} max={p.hp.max} temp={p.hp.temp} shown={p.hp.shown} bloodied={p.bloodied} />
      ) : null}
    </div>
  );
}

function EndTurn(props: { endTurn: HotbarVM['endTurn'] }) {
  const { session } = useUi();
  const t = useT();
  const turn = useSessionValue((vm) => {
    const init = vm.initiative();
    return init.inCombat ? { cur: init.entries[init.currentIndex]?.name } : null;
  });
  if (!turn) return null;
  const mine = props.endTurn.visible && props.endTurn.enabled;
  return (
    <button
      type="button"
      className={`lp-endturn ${mine ? 'is-ready' : 'is-waiting'}`}
      disabled={!mine}
      onClick={() => session.input.endTurn()}
      title={mine ? t('ui.hud.endTurn') : turn.cur ? t('ui.hud.turnOf', { who: turn.cur }) : undefined}
    >
      <span className="lp-endturn__icon">
        <Glyph name={mine ? 'arrow' : 'hourglass'} />
      </span>
      <span className="lp-endturn__label">{mine ? t('ui.hud.endTurn') : t('ui.hud.enemyTurn')}</span>
      {mine ? <kbd className="lp-kbd">Space</kbd> : null}
    </button>
  );
}

export function Hotbar(props: SlotProps) {
  const t = useT();
  const actor = useActor();
  const [tab, setTab] = useState<TabSel>('all');
  const bar = useSessionValue((vm) => (actor ? vm.hotbar(actor) : null));
  if (!actor || !bar) return null;
  const cfg = LAYOUTS[props.layout];
  const tabs = bar.tabs;
  const current = tab === 'all' ? null : tabs.find((x) => x.id === tab);
  const slots = current ? current.slots : tabs.flatMap((x) => x.slots);
  // Пустые гнёзда дополняют ряд — хотбар не выглядит пустым и не «прыгает» по ширине.
  const empty = Math.max(0, cfg.hotbarCells - slots.length);
  return (
    <div className="lp-hotbar-wrap">
      {cfg.actorCard ? <ActorCard actor={actor} compact={cfg.tacticalOrb} /> : null}
      <div className="lp-hotbar lp-frame">
        <div className="lp-hotbar__tabs" role="tablist">
          {(['all', ...tabs.map((x) => x.id)] as TabSel[]).map((id) => {
            const label = id === 'all' ? t('ui.hud.tab.all') : t(tabs.find((x) => x.id === id)?.label);
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`lp-tab ${tab === id ? 'is-active' : ''}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            );
          })}
        </div>
        <div className="lp-hotbar__grid">
          {slots.map((s) => (
            <SlotButton key={s.id} s={s} actor={actor} />
          ))}
          {Array.from({ length: empty }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: пустые гнёзда без идентичности
            <span key={`e${i}`} className="lp-slot lp-slot--empty" />
          ))}
        </div>
      </div>
      <EndTurn endTurn={bar.endTurn} />
    </div>
  );
}
