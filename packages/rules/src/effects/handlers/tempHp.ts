/**
 * `tempHp`: временные хиты не складываются — остаётся большее (`02_combat.md` §7.8).
 * Событие `tempHp` (новое значение) — только если запас вырос.
 */

import { emit } from '../../events/emit';
import { evaluateValue } from '../../math/values';
import { isBanished, isEnclosedSphere } from '../../modifiers/collect';
import { requireCreature } from '../../queries/creature';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf, valueContext } from '../context';

export function tempHpEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'tempHp' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const target = subjectOf(ctx, effect.to, 'target');
  const c = requireCreature(draft, target);
  if (c.life.state === 'dead' || isBanished(draft, c, content)) return;
  const source = ctx.roles.source ?? ctx.roles.caster ?? ctx.roles.self;
  if (source !== undefined && source !== target) {
    const src = draft.entities[source];
    const srcEnclosed = src ? isEnclosedSphere(draft, src, content) : false;
    if (isEnclosedSphere(draft, c, content) !== srcEnclosed) return;
  }
  const amount = Math.max(0, evaluateValue(effect.amount, valueContext(draft, content, ctx), draft.rng));
  if (amount <= c.hp.temp) return;
  c.hp.temp = amount;
  emit(draft, out, { t: 'tempHp', target, amount });
}
