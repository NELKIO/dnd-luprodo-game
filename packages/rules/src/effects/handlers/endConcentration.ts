/**
 * `endConcentration`: конец концентрации (по умолчанию — `self`).
 */
import { endConcentration } from '../../statuses/concentration';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';

export function endConcentrationEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'endConcentration' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  endConcentration(draft, subjectOf(ctx, effect.who, 'self'), content, out, { session: ctx.hooks?.session });
}
