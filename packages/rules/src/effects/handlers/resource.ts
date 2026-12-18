/**
 * `resource`: изменение ресурса (по умолчанию у `self`) в пределах 0..max; `level` — ячейка этого круга
 * (`byLevel[level − 1]` и общий `current` меняются вместе). Нет ресурса — ничего. Событие — с фактическим `delta`.
 */

import { emit } from '../../events/emit';
import { evaluateValue } from '../../math/values';
import { requireCreature } from '../../queries/creature';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf, valueContext } from '../context';

export function resourceEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'resource' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const who = subjectOf(ctx, effect.who, 'self');
  const r = requireCreature(draft, who).resources[effect.res];
  if (!r) return;
  const want = evaluateValue(effect.delta, valueContext(draft, content, ctx), draft.rng);
  let delta = Math.min(r.max - r.current, Math.max(-r.current, want));
  const i = effect.level !== undefined ? effect.level - 1 : -1;
  if (i >= 0) {
    const slots = r.byLevel ?? [];
    while (slots.length <= i) slots.push(0);
    delta = Math.max(-(slots[i] ?? 0), delta);
    slots[i] = (slots[i] ?? 0) + delta;
    r.byLevel = slots;
  }
  if (delta === 0) return;
  r.current += delta;
  emit(draft, out, {
    t: 'resource',
    who,
    res: effect.res,
    delta,
    ...(effect.level !== undefined ? { level: effect.level } : {}),
  });
}
