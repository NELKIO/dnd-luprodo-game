/**
 * Ресурсы хода (`09_ui_ux.md` §1.2): действие ●, бонусное ▲, реакция ◆, движение — полоса в метрах, ячейки по
 * кругам, классовые ресурсы. Потраченное перечёркнуто, планируемая трата (наведение на кнопку хотбара, путь)
 * заштрихована — UX-2 «чек до оплаты». В раскладке diablo — сферы хитов и ресурса по краям панели.
 */
import type { CostVM, ResourcePoolVM, ResourcesVM } from '@luprodo/game';
import type { CSSProperties } from 'react';
import { ArtIcon } from '../components/Art';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, usePreview, useSessionValue } from '../context';
import { roman, useT } from '../i18n/useT';
import { LAYOUTS } from '../layout/layouts';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

/** Траты, подсвеченные сейчас: кнопка под курсором или действие в режиме таргетинга. */
export function usePlannedCosts(actor: string | undefined): CostVM[] {
  const preview = usePreview();
  const targeting = useSessionValue((vm, s) => {
    if (s.input.mode.kind !== 'targeting' || !actor) return NO_COSTS;
    const slot = vm
      .hotbar(actor)
      .tabs.flatMap((tb) => tb.slots)
      .find((x) => x.active);
    return slot?.costs ?? NO_COSTS;
  });
  return preview ?? targeting;
}

const NO_COSTS: CostVM[] = [];

const planned = (costs: CostVM[], kind: CostVM['kind'], pred?: (c: CostVM) => boolean) =>
  costs.filter((c) => c.kind === kind && (!pred || pred(c))).reduce((n, c) => n + c.amount, 0);

function Pips(props: { total: number; left: number; plan: number; glyph: GlyphName; cls: string }) {
  const out = [];
  const keep = Math.max(0, props.left - props.plan);
  for (let k = 0; k < props.total; k++) {
    const st = k < keep ? 'is-full' : k < props.left ? 'is-planned' : 'is-spent';
    out.push(
      <span key={k} className={`lp-pip ${props.cls} ${st}`}>
        <Glyph name={props.glyph} />
      </span>,
    );
  }
  return <>{out}</>;
}

function Economy(props: { r: ResourcesVM; costs: CostVM[] }) {
  const t = useT();
  const { r, costs } = props;
  const tipA = useTip({ kind: 'rule', id: 'action' });
  const tipB = useTip({ kind: 'rule', id: 'bonusAction' });
  const tipR = useTip({ kind: 'rule', id: 'reaction' });
  const tipM = useTip({ kind: 'rule', id: 'movement' });
  const pathCost = useSessionValue((vm) => vm.hoverInfo()?.path?.cost ?? 0);
  const planMove = Math.min(r.movement.left, pathCost);
  const keep = Math.max(0, r.movement.left - planMove);
  const pct = (v: number) => `${r.movement.max > 0 ? (v / r.movement.max) * 100 : 0}%`;
  return (
    <div className="lp-economy">
      <span className="lp-economy__group lp-economy__group--action" {...tipA}>
        <Pips
          total={r.action.total}
          left={r.action.left}
          plan={planned(costs, 'action')}
          glyph="action"
          cls="lp-pip--action"
        />
      </span>
      <span className="lp-economy__group lp-economy__group--bonus" {...tipB}>
        <Pips
          total={r.bonus.total}
          left={r.bonus.left}
          plan={planned(costs, 'bonus')}
          glyph="bonus"
          cls="lp-pip--bonus"
        />
      </span>
      <span
        className="lp-move"
        {...tipM}
        style={{ '--move-keep': pct(keep), '--move-plan': pct(r.movement.left) } as CSSProperties}
      >
        <span className="lp-move__track">
          <span className="lp-move__plan" />
          <span className="lp-move__fill" />
        </span>
        <span className="lp-move__label">
          {t('ui.hud.movementLeft', { left: planMove > 0 ? keep : r.movement.left, max: r.movement.max })}
        </span>
      </span>
      <span className="lp-economy__group lp-economy__group--reaction" {...tipR}>
        <Pips
          total={r.reaction.total}
          left={r.reaction.left}
          plan={planned(costs, 'reaction')}
          glyph="reaction"
          cls="lp-pip--reaction"
        />
      </span>
      {r.attacks && r.attacks.max > 1 ? (
        <span className="lp-economy__attacks">{t('ui.hud.attacks', { left: r.attacks.left, max: r.attacks.max })}</span>
      ) : null}
    </div>
  );
}

function SpellSlots(props: { r: ResourcesVM; costs: CostVM[] }) {
  const tip = useTip({ kind: 'rule', id: 'spellSlot' });
  if (props.r.spellSlots.length === 0) return null;
  return (
    <div className="lp-slots" {...tip}>
      {props.r.spellSlots.map((s) => (
        <span key={s.level} className="lp-slots__level">
          <span className="lp-slots__roman">{roman(s.level)}</span>
          <Pips
            total={s.max}
            left={s.current}
            plan={planned(props.costs, 'spellSlot', (c) => c.level === s.level)}
            glyph="reaction"
            cls="lp-pip--slot"
          />
        </span>
      ))}
    </div>
  );
}

function Pool(props: { p: ResourcePoolVM; costs: CostVM[] }) {
  const t = useT();
  const p = props.p;
  const tip = useTip(p.tooltip);
  const plan = planned(props.costs, 'resource', (c) => c.resource === p.id);
  return (
    <span className="lp-pool" {...tip}>
      <ArtIcon icon={p.icon ?? p.id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} label={t(p.name)} />
      {p.die ? <span className="lp-pool__die">{p.die}</span> : null}
      {p.max <= 6 ? (
        <span className="lp-pool__pips">
          <Pips total={p.max} left={p.current} plan={plan} glyph="action" cls="lp-pip--pool" />
        </span>
      ) : (
        <span className="lp-pool__count">{t('ui.hud.uses', { current: p.current, max: p.max })}</span>
      )}
    </span>
  );
}

function Orbs(props: { actor: string }) {
  const t = useT();
  const p = useSessionValue((vm) => vm.portrait(props.actor));
  const r = useSessionValue((vm) => vm.resources(props.actor));
  if (!p) return null;
  const slotsCur = r.spellSlots.reduce((n, s) => n + s.current, 0);
  const slotsMax = r.spellSlots.reduce((n, s) => n + s.max, 0);
  const pool = r.pools[0];
  const right =
    slotsMax > 0
      ? { label: t('ui.hud.orb.slots'), cur: slotsCur, max: slotsMax, kind: 'mana' }
      : pool
        ? { label: t(pool.name), cur: pool.current, max: pool.max, kind: 'stamina' }
        : { label: t('ui.hud.orb.movement'), cur: r.movement.left, max: r.movement.max, kind: 'stamina' };
  const fill = (c: number, m: number) => `${m > 0 ? Math.max(0, Math.min(1, c / m)) * 100 : 0}%`;
  return (
    <>
      <div className="lp-orb lp-orb--hp" style={{ '--orb-fill': fill(p.hp.shown, p.hp.max) } as CSSProperties}>
        <span className="lp-orb__liquid" />
        <span className="lp-orb__glass" />
        <span className="lp-orb__value">
          {p.hp.shown}
          <small>/{p.hp.max}</small>
        </span>
        <span className="lp-orb__label">{t('ui.hud.orb.hp')}</span>
      </div>
      <div
        className={`lp-orb lp-orb--res is-${right.kind}`}
        style={{ '--orb-fill': fill(right.cur, right.max) } as CSSProperties}
      >
        <span className="lp-orb__liquid" />
        <span className="lp-orb__glass" />
        <span className="lp-orb__value">
          {t.num(right.cur)}
          <small>/{t.num(right.max)}</small>
        </span>
        <span className="lp-orb__label">{right.label}</span>
      </div>
    </>
  );
}

export function ResourceBar(props: SlotProps) {
  const actor = useActor();
  const costs = usePlannedCosts(actor);
  const r = useSessionValue((vm) => (actor ? vm.resources(actor) : null));
  if (!actor || !r) return null;
  return (
    <div className={`lp-resources ${r.inCombat ? 'is-combat' : 'is-idle'} ${r.isTurn ? 'is-turn' : ''}`}>
      {LAYOUTS[props.layout].orbs ? <Orbs actor={actor} /> : null}
      <Economy r={r} costs={costs} />
      <SpellSlots r={r} costs={costs} />
      {r.pools.length > 0 ? (
        <div className="lp-pools">
          {r.pools.map((p) => (
            <Pool key={p.id} p={p} costs={costs} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
