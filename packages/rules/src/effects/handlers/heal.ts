/**
 * `heal`: лечение (кости через rng), не выше максимума; поднимает с 0 хитов (`applyHealing`).
 */
import { evaluateValue } from '../../math/values';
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
  applyHealing(draft, target, evaluateValue(effect.amount, valueContext(draft, content, ctx), draft.rng), content, out);
}
