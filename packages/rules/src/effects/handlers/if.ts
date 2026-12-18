/**
 * `if`: ветвление по условию (режим `fast`, роли и событие из контекста).
 */
import { evaluateCondition } from '../../conditions/evaluate';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import type { EffectContext } from '../context';
import { executeEffects } from '../execute';

export function ifEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'if' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const pass = evaluateCondition(
    effect.cond,
    { state: draft, content, roles: ctx.roles, ...(ctx.event ? { event: ctx.event } : {}) },
    'fast',
  ).ok;
  executeEffects(draft, pass ? effect.then : (effect.else ?? []), ctx, content, out);
}
