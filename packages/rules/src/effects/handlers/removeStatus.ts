/**
 * `removeStatus`: снятие экземпляров статуса или группы (`count` — сколько, по умолчанию все).
 */
import { removeStatuses } from '../../statuses/apply';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';

export function removeStatusEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'removeStatus' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const owner = subjectOf(ctx, effect.from, 'target');
  const source = effect.source ? subjectOf(ctx, effect.source, 'self') : undefined;
  removeStatuses(draft, owner, effect.status, content, out, effect.count, source);
}
