/**
 * `attack`: дополнительная атака (Cleave, Nick) — только через конвейер действий (A4, `ctx.hooks.attack`).
 */
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import type { EffectContext } from '../context';

export function attackEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'attack' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const hook = ctx.hooks?.attack;
  if (!hook) throw new Error('rules.error.effectNeedsPipeline: attack');
  hook(draft, effect, ctx, content, out);
}
