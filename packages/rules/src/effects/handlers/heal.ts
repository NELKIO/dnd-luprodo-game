/**
 * `heal`: лечение (кости через rng), не выше максимума; поднимает с 0 хитов (`applyHealing`).
 * `upToPercentOfMax` (Preserve Life — 50): не выше `⌊max × p / 100⌋` хитов; если хиты уже не ниже — не лечит.
 */
import { evaluateValue } from '../../math/values';
import { requireCreature } from '../../queries/creature';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf, valueContext } from '../context';
import { applyHealing } from '../life';

export function healEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'heal' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const target = subjectOf(ctx, effect.to, 'target');
  if (draft.entities[target]?.life.state === 'dead') return;
  if (effect.spendHitDie) {
    const c = requireCreature(draft, target);
    const cl = c.classes.find((cl) => cl.classId === effect.spendHitDie);
    if (!cl || c.hp.current >= c.hp.max || (cl.hitDiceSpent ?? 0) >= cl.level) return;
    cl.hitDiceSpent = (cl.hitDiceSpent ?? 0) + 1;
  }
  let amount = evaluateValue(effect.amount, valueContext(draft, content, ctx), draft.rng);
  if (effect.upToPercentOfMax !== undefined) {
    const hp = requireCreature(draft, target).hp;
    const cap = Math.floor((hp.max * effect.upToPercentOfMax) / 100);
    amount = Math.min(amount, Math.max(0, cap - hp.current));
  }
  if (amount <= 0) return;
  const source = ctx.roles.source ?? ctx.roles.caster ?? ctx.roles.self;
  applyHealing(draft, target, amount, content, out, source);
}
