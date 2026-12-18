/**
 * `setFlag`: мост в сюжетный слой — флаг состояния и событие `flag`.
 */
import { emit } from '../../events/emit';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import type { EffectContext } from '../context';

export function setFlagEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'setFlag' }>,
  _ctx: EffectContext,
  _content: ContentBundle,
  out: GameEvent[],
): void {
  draft.flags[effect.flag] = effect.value;
  emit(draft, out, { t: 'flag', key: effect.flag, value: effect.value });
}
