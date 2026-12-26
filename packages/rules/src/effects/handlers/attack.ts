/**
 * `attack`: дополнительная атака (Cleave, Nick) — только через конвейер действий (A4, `ctx.hooks.attack`).
 */
import { withFlurryAttack } from '../../pipeline/paths11';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';

export function attackEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'attack' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (effect.with === 'rangedSudden') return;
  const hook = ctx.hooks?.attack;
  if (!hook) throw new Error('rules.error.effectNeedsPipeline: attack');
  if (ctx.event?.action === 'flurryOfBlows' && effect.with === 'unarmed') {
    withFlurryAttack(draft, subjectOf(ctx, undefined, 'self'), () => hook(draft, effect, ctx, content, out));
    return;
  }
  hook(draft, effect, ctx, content, out);
}
