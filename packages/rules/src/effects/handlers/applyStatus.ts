/**
 * `applyStatus`: наложение статуса на цель; источник — `self`, концентрация — `ctx.concentrationOf`.
 */
import { applyStatus } from '../../statuses/apply';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';

export function applyStatusEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'applyStatus' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const target = subjectOf(ctx, effect.to, 'target');
  if (!draft.entities[target]) return;
  const source = ctx.roles.self ?? ctx.roles.source;
  const sourceId = source && draft.entities[source] ? source : target;
  applyStatus(
    draft,
    target,
    effect.status,
    {
      sourceId,
      ...(effect.params ? { params: { ...effect.params } } : {}),
      ...(effect.status === 'hex'
        ? { params: { ability: draft.entities[sourceId]?.concentration?.variant ?? 'str' } }
        : {}),
      ...(effect.status === 'smiteOpening' ? { params: { crit: ctx.crit === true } } : {}),
      ...(effect.status === 'searing' || effect.status === 'armorOfAgathys'
        ? { params: { slotLevel: ctx.slotLevel ?? 1 } }
        : {}),
      ...(effect.status === 'hidden' ? { params: { stealthRoll: Math.max(10, ctx.checkTotal ?? 10) } } : {}),
      ...(effect.duration !== undefined ? { duration: effect.duration } : {}),
      ...(ctx.concentrationOf !== undefined ? { concentrationOf: ctx.concentrationOf } : {}),
      ...(effect.level !== undefined ? { level: effect.level } : {}),
      roles: { target, ...ctx.roles },
    },
    content,
    out,
  );
}
