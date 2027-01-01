/**
 * Ресурсы хода (`09_ui_ux.md` §1.2): действие ●, бонусное ▲, реакция ◆, движение в метрах, ячейки по кругам,
 * классовые ресурсы. В раскладках bg3 и diablo — фирменная тактическая сфера (жидкий HP + внешнее SVG-кольцо
 * движения с превью траты при наведении + интегрированные кристаллы экономии хода) и компактная полоса ячеек
 * и ресурсов прямо над хотбаром.
 */
import type { CostVM, ResourcePoolVM, ResourcesVM } from '@luprodo/game';
import type { CSSProperties } from 'react';
import { ArtIcon } from '../components/Art';
import { Glyph, type GlyphName } from '../components/Glyph';
import { useActor, useHudValue, usePreview, useSessionValue, useUi, useUiState } from '../context';
import { roman, useT } from '../i18n/useT';
import { LAYOUTS } from '../layout/layouts';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

/** Траты, подсвеченные сейчас: кнопка под курсором или действие в режиме таргетинга. */
export function usePlannedCosts(actor: string | undefined): CostVM[] {
  const preview = usePreview();
  const targeting = useHudValue(
    (vm, s) => {
      if (s.input.mode.kind !== 'targeting' || !actor) return NO_COSTS;
      const slot = vm
        .hotbar(actor)
        .tabs.flatMap((tb) => tb.slots)
        .find((x) => x.active);
      return slot?.costs ?? NO_COSTS;
    },
    undefined,
    [actor],
  );
  return preview ?? targeting;
}

const NO_COSTS: CostVM[] = [];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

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

/** Классическая горизонтальная полоса экономии (webtoon, pixel, tabletop). */
function Economy(props: { r: ResourcesVM; costs: CostVM[] }) {
  const t = useT();
  const { r, costs } = props;
  const tipA = useTip({ kind: 'rule', id: 'action' });
  const tipB = useTip({ kind: 'rule', id: 'bonusAction' });
  const tipR = useTip({ kind: 'rule', id: 'reaction' });
  const tipM = useTip({ kind: 'rule', id: 'movement' });
  const hoverSuppressed = useUiState((s) => !!s.hoverSuppressed);
  const rawPathCost = useSessionValue((vm) => vm.hoverInfo()?.path?.cost ?? 0);
  const pathCost = r.inCombat && !hoverSuppressed ? rawPathCost : 0;
  const planMove = Math.min(r.movement.left, pathCost);
  const keep = Math.max(0, r.movement.left - planMove);
  const pct = (v: number) => `${r.movement.max > 0 ? clamp01(v / r.movement.max) * 100 : 0}%`;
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
        className={`lp-move ${r.inCombat ? '' : 'is-explore'}`}
        {...tipM}
        title={r.inCombat ? undefined : t('ui.hud.outOfCombat')}
        style={
          (r.inCombat
            ? { '--move-keep': pct(keep), '--move-plan': pct(r.movement.left) }
            : { '--move-keep': '100%', '--move-plan': '100%' }) as CSSProperties
        }
      >
        <span className="lp-move__track">
          <span className="lp-move__plan" />
          <span className="lp-move__fill" />
        </span>
        <span className="lp-move__label">
          {r.inCombat
            ? t('ui.hud.movementLeft', { left: planMove > 0 ? keep : r.movement.left, max: r.movement.max })
            : '∞'}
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

const ORB_RING_R = 52;
const ORB_RING_C = 2 * Math.PI * ORB_RING_R;

/** Доли SVG-кольца движения сферы (`[0, 1]`, сумма ≤ 1 даже при Рывке `left > max`). Числовая подпись показывает истинное `left`. */
export function computeOrbRing(left: number, max: number, pathCost: number) {
  const safeLeft = Number.isFinite(left) ? Math.max(0, left) : 0;
  const safeMax = Number.isFinite(max) ? Math.max(0, max) : 0;
  const safePath = Number.isFinite(pathCost) ? Math.max(0, pathCost) : 0;
  const planMove = Math.min(safeLeft, safePath);
  const keepMove = Math.max(0, safeLeft - planMove);
  const ringMax = Math.max(safeMax, safeLeft);
  const keepFrac = safeMax > 0 && ringMax > 0 ? clamp01(keepMove / ringMax) : 0;
  const planFrac = safeMax > 0 && ringMax > 0 ? clamp01(planMove / ringMax) : 0;
  return { planMove, keepMove, keepFrac, planFrac };
}

// Only these two leaves subscribe to hover. One SVG variable drives both
// arcs; the HP portrait, tips and action crystals never reconcile on a sweep.
function useMovementPreview(r: ResourcesVM) {
  const suppressed = useUiState((s) => !!s.hoverSuppressed);
  const { left, max } = r.movement;
  const cost = useSessionValue(
    (vm) => (r.inCombat && !suppressed ? Math.min(left, vm.hoverInfo()?.path?.cost ?? 0) : 0),
    undefined,
    [r.inCombat, suppressed, left],
  );
  return computeOrbRing(left, max, cost);
}
function MovementRing({ r }: { r: ResourcesVM }) {
  const { keepFrac } = useMovementPreview(r);
  const total = computeOrbRing(r.movement.left, r.movement.max, 0).keepFrac;
  const style = {
    '--orb-keep': `${keepFrac * ORB_RING_C}px`,
    '--orb-total': `${total * ORB_RING_C}px`,
  } as CSSProperties;
  return (
    <svg className="lp-tactical-orb__ring" viewBox="0 0 118 118" aria-hidden style={style}>
      {r.inCombat ? (
        <>
          <circle className="lp-tactical-orb__track" cx="59" cy="59" r={ORB_RING_R} />
          <circle
            className="lp-tactical-orb__move"
            cx="59"
            cy="59"
            r={ORB_RING_R}
            strokeDasharray={`var(--orb-keep) ${ORB_RING_C}`}
          />
          <circle
            className="lp-tactical-orb__plan"
            cx="59"
            cy="59"
            r={ORB_RING_R}
            strokeDasharray={`calc(var(--orb-total) - var(--orb-keep)) ${ORB_RING_C}`}
            strokeDashoffset="calc(-1 * var(--orb-keep))"
          />
        </>
      ) : (
        <circle className="lp-tactical-orb__ring-idle" cx="59" cy="59" r={ORB_RING_R} />
      )}
    </svg>
  );
}
function MovementPill({ r }: { r: ResourcesVM }) {
  const t = useT();
  const tip = useTip({ kind: 'rule', id: 'movement' });
  const { planMove, keepMove } = useMovementPreview(r);
  if (!r.inCombat)
    return (
      <div
        className="lp-tactical-orb__movepill is-explore"
        data-move-pill="explore"
        title={t('ui.hud.outOfCombat')}
        {...tip}
      >
        ∞
      </div>
    );
  return (
    <div className={`lp-tactical-orb__movepill lp-num ${planMove > 0 ? 'is-planning' : ''}`} data-move-pill {...tip}>
      {planMove > 0
        ? t('ui.hud.movePlan', { from: r.movement.left, to: keepMove })
        : t('ui.common.meters', { m: r.movement.left })}
    </div>
  );
}

/**
 * Фирменная тактическая сфера: внутренняя рубиновая сфера HP + щит КД на ободке + внешнее SVG-кольцо
 * оставшегося движения (с живым превью планируемого пути) + кристаллы экономии хода рядом.
 */
export function TacticalOrb(props: { actor: string; r: ResourcesVM; costs: CostVM[] }) {
  const t = useT();
  const { actor, r, costs } = props;
  const p = useHudValue((vm) => vm.portrait(actor), undefined, [actor]);
  const tipEntity = useTip({ kind: 'entity', id: actor });
  const tipA = useTip({ kind: 'rule', id: 'action' });
  const tipB = useTip({ kind: 'rule', id: 'bonusAction' });
  const tipR = useTip({ kind: 'rule', id: 'reaction' });
  if (!p) return null;

  const hpPct = `${p.hp.max > 0 ? clamp01(p.hp.shown / p.hp.max) * 100 : 0}%`;
  const tempPct = `${p.hp.max > 0 && p.hp.temp > 0 ? clamp01(p.hp.temp / p.hp.max) * 100 : 0}%`;

  const actPlan = planned(costs, 'action');
  const bonPlan = planned(costs, 'bonus');
  const reaPlan = planned(costs, 'reaction');

  const crystalState = (left: number, plan: number) => (left <= 0 ? 'is-spent' : plan > 0 ? 'is-planned' : 'is-full');

  return (
    <div className="lp-tactical-cluster" data-tactical-orb>
      <div className="lp-tactical-orb">
        <div
          className={`lp-tactical-orb__body ${p.bloodied ? 'is-bloodied' : ''} ${p.hp.temp > 0 ? 'has-temp' : ''}`}
          style={{ '--orb-fill': hpPct, '--orb-temp': tempPct } as CSSProperties}
          {...tipEntity}
        >
          <MovementRing r={r} />
          <div className="lp-tactical-orb__sphere">
            <span className="lp-tactical-orb__liquid" />
            {p.hp.temp > 0 ? <span className="lp-tactical-orb__temp" /> : null}
            <span className="lp-tactical-orb__glass" />
            <span className="lp-tactical-orb__bezel" aria-hidden />
            <span className="lp-tactical-orb__hp lp-num">
              <span className="lp-tactical-orb__hpcur">{p.hp.shown}</span>
              <small className="lp-tactical-orb__hpmax">/{p.hp.max}</small>
            </span>
            {p.hp.temp > 0 ? <span className="lp-tactical-orb__temptag lp-num">+{p.hp.temp}</span> : null}
          </div>
          <span className="lp-tactical-orb__ac" title={t('ui.hud.acValue', { n: p.ac })}>
            <Glyph name="shield" />
            <span className="lp-num">{p.ac}</span>
          </span>
        </div>
        <MovementPill r={r} />
      </div>

      <div className="lp-eco-crystals">
        <span className={`lp-crystal lp-crystal--action ${crystalState(r.action.left, actPlan)}`} {...tipA}>
          <Pips total={r.action.total} left={r.action.left} plan={actPlan} glyph="action" cls="lp-pip--action" />
        </span>
        <span className={`lp-crystal lp-crystal--bonus ${crystalState(r.bonus.left, bonPlan)}`} {...tipB}>
          <Pips total={r.bonus.total} left={r.bonus.left} plan={bonPlan} glyph="bonus" cls="lp-pip--bonus" />
        </span>
        <span className={`lp-crystal lp-crystal--reaction ${crystalState(r.reaction.left, reaPlan)}`} {...tipR}>
          <Pips
            total={r.reaction.total}
            left={r.reaction.left}
            plan={reaPlan}
            glyph="reaction"
            cls="lp-pip--reaction"
          />
        </span>
        {r.attacks && r.attacks.max > 1 ? (
          <span className="lp-crystal lp-crystal--attacks lp-num" title={t('ui.hud.attacks', r.attacks)}>
            <Glyph name="sword" />
            <span>
              {r.attacks.left}/{r.attacks.max}
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Правая сфера маны/ресурса для раскладки diablo. */
function RightOrb(props: { r: ResourcesVM }) {
  const t = useT();
  const { r } = props;
  const slotsCur = r.spellSlots.reduce((n, s) => n + s.current, 0);
  const slotsMax = r.spellSlots.reduce((n, s) => n + s.max, 0);
  const pool = r.pools[0];
  const right =
    slotsMax > 0
      ? { label: t('ui.hud.orb.slots'), cur: slotsCur, max: slotsMax, kind: 'mana' }
      : pool
        ? { label: t(pool.name), cur: pool.current, max: pool.max, kind: 'stamina' }
        : { label: t('ui.hud.orb.movement'), cur: r.movement.left, max: r.movement.max, kind: 'stamina' };
  const fill = `${right.max > 0 ? clamp01(right.cur / right.max) * 100 : 0}%`;
  return (
    <div className={`lp-orb lp-orb--res is-${right.kind}`} style={{ '--orb-fill': fill } as CSSProperties}>
      <span className="lp-orb__liquid" />
      <span className="lp-orb__glass" />
      <span className="lp-orb__value">
        {t.num(right.cur)}
        <small>/{t.num(right.max)}</small>
      </span>
      <span className="lp-orb__label">{right.label}</span>
    </div>
  );
}

function SpellSlots(props: { r: ResourcesVM; costs: CostVM[] }) {
  const t = useT();
  const tip = useTip({ kind: 'rule', id: 'spellSlot' });
  const visible = props.r.spellSlots.filter((s) => s.max > 0);
  if (visible.length === 0) return null;
  return (
    <div className="lp-slots" {...tip}>
      <small>{t('ui.hud.slotLabel')}</small>
      {visible.map((s) => (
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
  const arcanum = p.id.startsWith('mysticArcanum');
  const signature = p.id.startsWith('signature:');
  const shortKey = `ui.pool.${p.id}`;
  const abbrev = t.has(shortKey) ? t(shortKey) : undefined;
  const label =
    arcanum || signature
      ? t(signature ? 'ui.hud.signatureUses' : 'ui.hud.arcanumUses', { name: p.name, current: p.current, max: p.max })
      : `${t(p.name)} · ${p.current}/${p.max}`;
  return (
    <span
      className="lp-pool"
      role="img"
      data-resource={p.id}
      data-empty={p.current === 0 || undefined}
      aria-label={label}
      title={label}
      {...tip}
    >
      <ArtIcon icon={p.icon ?? p.id} kind={p.id} label={t(p.name)} />
      {p.die ? <span className="lp-pool__die">{p.die}</span> : null}
      {arcanum ? (
        <b>{roman(Number(p.id.match(/\d+$/)?.[0] ?? 0))}</b>
      ) : (
        <span className="lp-pool__label">
          {signature && '✦ '}
          {abbrev ? (
            <>
              <span className="lp-pool__full">{t(p.name)}</span>
              <span className="lp-pool__short">{abbrev}</span>
            </>
          ) : (
            t(p.name)
          )}
        </span>
      )}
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

function MobileHealth({ actor }: { actor: string }) {
  const { session } = useUi();
  const t = useT();
  const p = useHudValue((vm) => vm.portrait(actor), undefined, [actor]);
  if (!p) return null;
  return (
    <button
      type="button"
      className="lp-hand-health"
      aria-label={t('ui.hud.focusTarget', { who: p.name })}
      onClick={() => session.input.focus?.(actor)}
    >
      <Glyph name="heart" />
      {p.hp.shown}/{p.hp.max}
      {p.hp.temp > 0 && <small>+{p.hp.temp}</small>}
    </button>
  );
}

export function ResourceBar(props: SlotProps) {
  const { mobile } = useUi();
  const actor = useActor();
  const costs = usePlannedCosts(actor);
  const r = useHudValue(
    (vm, s) => {
      if (!actor) return null;
      const resources = vm.resources(actor);
      const hero = s.getState().entities[actor];
      if (!hero?.signatureSpells?.length) return resources;
      // Signature casts use per-spell short-rest usage, not the shared circle III pool.
      const signatures = hero.signatureSpells.flatMap((id): ResourcePoolVM[] => {
        const action = s.content.actions[id];
        const reaction = s.content.reactions[id];
        const spell = action ?? reaction;
        const tooltip = action
          ? ({ kind: 'action', id: action.id, actor } as const)
          : reaction && ({ kind: 'reaction', id: reaction.id, actor } as const);
        if (!spell || !tooltip || resources.pools.some((p) => p.id === `signature:${id}`)) return [];
        return [
          {
            id: `signature:${id}`,
            name: { key: spell.name },
            icon: spell.icon ?? id,
            max: 1,
            current: hero.usage?.[`shortRest|signature:${id}`] ? 0 : 1,
            tooltip,
          },
        ];
      });
      return { ...resources, pools: [...resources.pools, ...signatures] };
    },
    undefined,
    [actor],
  );
  if (!actor || !r) return null;
  const cfg = LAYOUTS[props.layout];
  const hasStrip = r.spellSlots.some((s) => s.max > 0) || r.pools.length > 0;
  if (cfg.tacticalOrb && !mobile) {
    return (
      <div
        className={`lp-resources lp-resources--dock ${r.inCombat ? 'is-combat' : 'is-idle'} ${r.isTurn ? 'is-turn' : ''}`}
      >
        <TacticalOrb actor={actor} r={r} costs={costs} />
        {hasStrip ? (
          <div className="lp-resource-strip">
            <SpellSlots r={r} costs={costs} />
            {r.pools.length > 0 ? (
              <div className="lp-pools">
                {r.pools.map((p) => (
                  <Pool key={p.id} p={p} costs={costs} />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {cfg.orbs ? <RightOrb r={r} /> : null}
      </div>
    );
  }
  return (
    <div className={`lp-resources ${r.inCombat ? 'is-combat' : 'is-idle'} ${r.isTurn ? 'is-turn' : ''}`}>
      {mobile && <MobileHealth actor={actor} />}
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
