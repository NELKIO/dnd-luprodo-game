/**
 * `applyStatus`: наложение статуса на цель; источник — `self`, концентрация — `ctx.concentrationOf`.
 */
import { toMeters } from '../../math/abilities';
import { reachOf } from '../../pipeline/targets';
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
  const srcEntity = draft.entities[sourceId];
  const actDef = ctx.event?.action ? content.actions[ctx.event.action] : undefined;
  let grappleReach: number | undefined;
  if (effect.status === 'grappled' && typeof effect.params?.reach !== 'number') {
    if (actDef?.targeting.type === 'creature') {
      const r = actDef.targeting.range;
      if (typeof r === 'object') grappleReach = toMeters(r);
      else if (r === 'reach' && srcEntity) grappleReach = reachOf(draft, srcEntity, content);
    } else if (srcEntity) {
      grappleReach = reachOf(draft, srcEntity, content);
    }
  }
  const slotLevel =
    ctx.slotLevel ??
    (effect.status === 'searing' || effect.status === 'armorOfAgathys' ? 1 : undefined) ??
    actDef?.spell?.level;
  const spellLevel = actDef?.spell?.level ?? (actDef?.tags.includes('spell') ? slotLevel : undefined);
  const status = content.statuses[effect.status];
  const repeatsSave =
    status?.endsOn?.some((end) => 'saveAt' in end) || status?.triggers?.some((t) => t.do.some((e) => e.e === 'save'));
  const instantaneous =
    actDef?.spell?.duration === 'instant' || effect.status === 'prone' || effect.status === 'pillarPinned';
  const mergedParams = {
    ...(instantaneous ? { instantaneous: true } : {}),
    ...(effect.status === 'polymorph' && ctx.event?.action === 'truePolymorph' ? { truePolymorph: true } : {}),
    ...(effect.params ? { ...effect.params } : {}),
    ...(effect.status === 'superiorHuntersDefense' && ctx.event?.damageTypes?.[0]
      ? { type: ctx.event.damageTypes[0] }
      : {}),
    ...(ctx.event?.action && repeatsSave ? { saveAction: ctx.event.action } : {}),
    ...(effect.status === 'hex' ? { ability: draft.entities[sourceId]?.concentration?.variant ?? 'str' } : {}),
    ...(effect.status === 'smiteOpening' || effect.status === 'eldritchSmiteOpening'
      ? { crit: ctx.crit === true }
      : {}),
    ...(slotLevel !== undefined && typeof effect.params?.slotLevel !== 'number' ? { slotLevel } : {}),
    ...(!instantaneous && spellLevel !== undefined && typeof effect.params?.spellLevel !== 'number'
      ? { spellLevel }
      : {}),
    ...(grappleReach !== undefined ? { reach: grappleReach } : {}),
    ...(effect.status === 'hidden' ? { stealthRoll: Math.max(10, ctx.checkTotal ?? 10) } : {}),
  };
  applyStatus(
    draft,
    target,
    effect.status,
    {
      sourceId,
      hooks: ctx.hooks,
      ...(Object.keys(mergedParams).length > 0 ? { params: mergedParams } : {}),
      ...(effect.duration !== undefined ? { duration: effect.duration } : {}),
      ...(!instantaneous && ctx.concentrationOf !== undefined ? { concentrationOf: ctx.concentrationOf } : {}),
      ...(effect.level !== undefined ? { level: effect.level } : {}),
      roles: { target, ...ctx.roles },
    },
    content,
    out,
  );
}
