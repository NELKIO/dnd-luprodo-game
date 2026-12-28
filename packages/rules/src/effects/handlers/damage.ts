/**
 * `damage`: бросок урона (крит — кости дважды, модификаторы один раз) → `applyDamage`.
 *
 * Разбор на части (`DamagePart`): `{dice}`, `{weaponDamage}`, `{resourceDie}`, `{table}` с костями и слагаемые `{sum}`
 * дают кости с бросками; числа и прочие выражения складываются в `bonus` первой части. Кости внутри
 * `{mul|half|max|min}` бросаются, но на крите не удваиваются. Бонусы урона атакующего (`damageBonus`) добавляет
 * конвейер атаки (A4). В конвейере брошенный урон применяет `ctx.hooks.damage` (окна урона), иначе — `applyDamage`.
 */
import { evaluateValue, resourceDieEntry, tableEntry, type ValueContext } from '../../math/values';
import { parseDice, rollDie } from '../../rng/dice';
import type { ContentBundle, Effect } from '../../types/content';
import type { DamageType, ValueExpr } from '../../types/core';
import type { DamagePart, GameEvent } from '../../types/events';
import type { GameState, RngState } from '../../types/state';
import { type EffectContext, subjectOf, valueContext } from '../context';
import { applyDamage, hasElementalAdept } from '../life';

interface Rolled {
  dice: { dice: string; rolls: number[]; total: number }[];
  bonus: number;
  critDiceMultiplier?: number;
  savage?: boolean;
  rerollOnes?: boolean;
}

/** Бросает кости выражения (на крите — каждую группу дважды); константы — в `bonus`, без удвоения. */
function rollDiceExpr(expr: string, rng: RngState, crit: boolean, acc: Rolled, minDie = 1): void {
  const rolls: number[] = [];
  const shown: string[] = [];
  let total = 0;
  for (const t of parseDice(expr)) {
    acc.bonus += t.bonus;
    if (t.count === 0) continue;
    const count = Math.abs(t.count) * (crit ? (acc.critDiceMultiplier ?? 2) : 1);
    const sign = t.count < 0 ? -1 : 1;
    shown.push(`${sign < 0 ? '-' : shown.length > 0 ? '+' : ''}${count}d${t.sides}`);
    const floor = t.sides >= minDie ? minDie : 1;
    for (let i = 0; i < count; i++) {
      let face = rollDie(rng, t.sides);
      if (acc.rerollOnes && face === 1) face = rollDie(rng, t.sides);
      const r = Math.max(floor, face);
      rolls.push(r);
      total += sign * r;
    }
  }
  if (rolls.length > 0) acc.dice.push({ dice: shown.join(''), rolls, total });
}

function collect(expr: ValueExpr, vctx: ValueContext, rng: RngState, crit: boolean, acc: Rolled, minDie = 1): void {
  if (typeof expr === 'number') {
    acc.bonus += expr;
    return;
  }
  /** Значение таблицы или кости ресурса: число — в бонус, строка — кости. */
  const entry = (v: number | string) => {
    if (typeof v === 'number') acc.bonus += v;
    else rollDiceExpr(v, rng, crit, acc, minDie);
  };
  if ('dice' in expr) rollDiceExpr(expr.dice, rng, crit, acc, minDie);
  else if ('weaponDamage' in expr) {
    const d = vctx.weaponDice?.[expr.weaponDamage];
    if (d === undefined) throw new Error(`rules.value.noWeapon: ${expr.weaponDamage}`);
    if (acc.savage) {
      acc.savage = false;
      const first: Rolled = { dice: [], bonus: 0, critDiceMultiplier: acc.critDiceMultiplier },
        second: Rolled = { dice: [], bonus: 0, critDiceMultiplier: acc.critDiceMultiplier };
      rollDiceExpr(d, rng, crit, first, minDie);
      rollDiceExpr(d, rng, crit, second, minDie);
      const best = (second.dice[0]?.total ?? 0) > (first.dice[0]?.total ?? 0) ? second : first;
      acc.bonus += best.bonus;
      acc.dice.push(...best.dice);
    } else rollDiceExpr(d, rng, crit, acc, minDie);
  } else if ('resourceDie' in expr) entry(resourceDieEntry(expr.resourceDie, vctx));
  else if ('table' in expr) entry(tableEntry(expr, vctx));
  else if ('sum' in expr) for (const e of expr.sum) collect(e, vctx, rng, crit, acc, minDie);
  else acc.bonus += evaluateValue(expr, vctx, rng);
}

/** Бросок суммы урона. МУТИРУЕТ `rng`. Итог не меньше 0. */
export function rollDamage(
  expr: ValueExpr,
  vctx: ValueContext,
  rng: RngState,
  crit: boolean,
  type: DamageType,
  actionId?: string,
  weaponRules?: Pick<Rolled, 'savage' | 'rerollOnes' | 'critDiceMultiplier'>,
): { total: number; parts: DamagePart[] } {
  // Save-for-half effects keep the actual dice for the combat log, like halve() in the save pipeline.
  if (typeof expr === 'object' && 'half' in expr) {
    const full = rollDamage(expr.half, vctx, rng, false, type, actionId);
    return { ...full, total: Math.floor(full.total / 2) };
  }
  const dealer = vctx.roles.caster ?? vctx.roles.source ?? vctx.roles.self;
  const minDie = hasElementalAdept(vctx.state, dealer, type, vctx.content, actionId) ? 2 : 1;
  const acc: Rolled = { dice: [], bonus: 0, ...weaponRules };
  const maximized =
    dealer &&
    actionId &&
    vctx.state.entities[dealer]?.statuses.some((s) => s.statusId === 'overchannel' && s.params?.cast === actionId);
  collect(expr, vctx, maximized ? { ...rng, bias: 'max' } : rng, crit, acc, minDie);
  const parts: DamagePart[] = acc.dice.map((d, i) => ({
    dice: d.dice,
    rolls: d.rolls,
    bonus: i === 0 ? acc.bonus : 0,
    type,
  }));
  if (parts.length === 0) parts.push({ dice: '', rolls: [], bonus: acc.bonus, type });
  const total = acc.dice.reduce((s, d) => s + d.total, acc.bonus);
  return { total: Math.max(0, total), parts };
}

export function damageEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'damage' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const target = subjectOf(ctx, effect.to, 'target');
  if (!draft.entities[target] || draft.entities[target]?.life.state === 'dead') return;
  let type: DamageType;
  if (effect.type === 'weapon') {
    if (!ctx.weaponDamageType) throw new Error('rules.error.noWeaponDamageType');
    type = ctx.weaponDamageType;
  } else type = effect.type;
  const crit = ctx.crit === true && effect.crit !== 'none';
  const source = ctx.dealer ?? ctx.roles.source ?? ctx.roles.self;
  const packet = ctx.hooks?.session?.packet;
  const cs = packet?.cunningStrike;
  const isSneak =
    packet &&
    packet.target === target &&
    typeof effect.amount === 'object' &&
    'table' in effect.amount &&
    effect.amount.table === 'sneakAttackDice' &&
    source === ctx.hooks?.session?.packet?.source;
  if (isSneak && cs) {
    cs.consumed = true;
    if (cs.remainingDice <= 0) return;
  }
  if (isSneak) packet.sneakAttack = true;
  const amount = isSneak && cs ? { dice: `${cs.remainingDice}d6` } : effect.amount;
  const rolled = rollDamage(amount, valueContext(draft, content, ctx), draft.rng, crit, type, ctx.event?.action);
  const hook = ctx.hooks?.damage;
  if (hook) {
    hook(
      draft,
      { target, type, amount: rolled.total, crit, parts: rolled.parts, ...(source !== undefined ? { source } : {}) },
      ctx,
      content,
      out,
    );
    return;
  }
  applyDamage(
    draft,
    target,
    { amount: rolled.total, type, crit, parts: rolled.parts, ...(source !== undefined ? { source } : {}) },
    content,
    out,
    ctx.event,
    ctx.hooks,
  );
}
