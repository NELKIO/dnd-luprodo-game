/**
 * `heal`: лечение (кости через rng), не выше максимума; поднимает с 0 хитов (`applyHealing`).
 * `upToPercentOfMax` (Preserve Life — 50): не выше `⌊max × p / 100⌋` хитов; если хиты уже не ниже — не лечит.
 */

import { evaluateValue, hasDice } from '../../math/values';
import { fortitudeBonus } from '../../pipeline/apex';
import { featuresOf, requireCreature } from '../../queries/creature';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf, valueContext } from '../context';
import { applyHealing } from '../life';

export function healEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'heal' | 'revive' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const target = subjectOf(ctx, effect.to, 'target');
  const recipient = requireCreature(draft, target);
  if ((recipient.life.state === 'dead') !== (effect.e === 'revive')) return;
  if (effect.e === 'heal' && effect.spendHitDie) {
    const c = requireCreature(draft, target);
    const cl = c.classes.find((cl) => cl.classId === effect.spendHitDie);
    if (!cl || c.hp.current >= c.hp.max || (cl.hitDiceSpent ?? 0) >= cl.level) return;
    cl.hitDiceSpent = (cl.hitDiceSpent ?? 0) + 1;
  }
  const source = ctx.roles.source ?? ctx.roles.caster ?? ctx.roles.self;
  const healer = source && draft.entities[source];
  const action = ctx.event?.action && content.actions[ctx.event.action];
  const maximize =
    healer &&
    featuresOf(healer, content).includes('supremeHealing') &&
    action &&
    (action.spell || action.costs?.some((cost) => cost.res === 'channelDivinity'));
  let amount = evaluateValue(
    effect.amount,
    valueContext(draft, content, ctx),
    maximize ? { ...draft.rng, bias: 'max' } : draft.rng,
  );
  if (hasDice(effect.amount)) amount += fortitudeBonus(draft, recipient, content);
  if (effect.e === 'heal' && effect.upToPercentOfMax !== undefined) {
    const hp = requireCreature(draft, target).hp;
    const cap = Math.floor((hp.max * effect.upToPercentOfMax) / 100);
    amount = Math.min(amount, Math.max(0, cap - hp.current));
  }
  if (amount <= 0) return;
  if (effect.e === 'revive') {
    const old = recipient.life;
    recipient.life = { ...old, state: 'downed' };
    if (!applyHealing(draft, target, amount, content, out, source)) recipient.life = old;
  } else applyHealing(draft, target, amount, content, out, source);
}
