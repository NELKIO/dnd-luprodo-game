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
  removeStatuses(draft, subjectOf(ctx, effect.from, 'target'), effect.status, content, out, effect.count);
}
