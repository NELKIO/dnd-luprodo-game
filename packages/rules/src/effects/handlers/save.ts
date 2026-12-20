/**
 * `save`: вложенный спасбросок (Topple): событие `roll`, затем `onFail` / `onSuccess`.
 * В ветках `ctx.event.outcome` = `'saveFailed' | 'saveSucceeded'`.
 */
import { emit } from '../../events/emit';
import { evaluateDc } from '../../math/dc';
import { d20Test } from '../../rolls/d20';
import { endStatusesOnEvent } from '../../statuses/tick';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';
import { executeEffects } from '../execute';

export function saveEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'save' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const who = subjectOf(ctx, effect.who, 'target');
  const dc = evaluateDc(effect.dc, {
    state: draft,
    content,
    roles: ctx.roles,
    ...(ctx.attackAbility ? { attackAbility: ctx.attackAbility } : {}),
  });
  const roll = d20Test(
    draft,
    { kind: 'save', who, ability: effect.ability, target: { kind: 'DC', value: dc } },
    content,
  );
  emit(draft, out, { t: 'roll', roll });
  endStatusesOnEvent(
    draft,
    who,
    'saveRolled',
    { as: 'actor', ...(ctx.event ? { event: ctx.event } : {}) },
    content,
    out,
  );
  const success = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  const next: EffectContext = { ...ctx, event: { ...ctx.event, outcome: success ? 'saveSucceeded' : 'saveFailed' } };
  executeEffects(draft, success ? (effect.onSuccess ?? []) : effect.onFail, next, content, out);
}
