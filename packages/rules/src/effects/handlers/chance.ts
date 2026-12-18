/**
 * `chance`: d100 через rng; результат ≤ `percent` — исполняется `then`. Кость бросается всегда (детерминизм лога).
 */
import { rollDie } from '../../rng/dice';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import type { EffectContext } from '../context';
import { executeEffects } from '../execute';

export function chanceEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'chance' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (rollDie(draft.rng, 100) <= effect.percent) executeEffects(draft, effect.then, ctx, content, out);
}
