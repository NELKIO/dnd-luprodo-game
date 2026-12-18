/**
 * `grantAction`: действие на время (вместо «статуса-открывашки»): `Creature.grantedActions`, по умолчанию — `self`.
 * Длительность тикает вместе со статусами (`tickStatuses`); `uses` расходует конвейер действий (A4).
 * `'instant'` ничего не выдаёт.
 */
import { requireCreature } from '../../queries/creature';
import { resolveDuration } from '../../statuses/duration';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';

export function grantActionEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'grantAction' }>,
  ctx: EffectContext,
  _content: ContentBundle,
  _out: GameEvent[],
): void {
  const to = subjectOf(ctx, effect.to, 'self');
  const c = requireCreature(draft, to);
  const sourceId = ctx.roles.self ?? to;
  const duration = resolveDuration(effect.until, { self: sourceId, source: sourceId, target: to, ...ctx.roles }, draft);
  if (duration === 'instant') return;
  const list = c.grantedActions ?? [];
  list.push({
    id: `ga${draft.seq}.${list.length}`,
    action: effect.action,
    sourceId,
    duration,
    ...(effect.uses !== undefined ? { uses: effect.uses } : {}),
  });
  c.grantedActions = list;
}
