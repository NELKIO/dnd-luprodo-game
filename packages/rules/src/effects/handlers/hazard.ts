/**
 * `hazard`: поверхности и облака.
 * - `create` — в точке `ctx.point` (`at: 'point'`) или под субъектом; владелец — `self`; длительность в раундах
 *   (минуты × 10) в бою даёт `expiresAtRound`. Истечение и урон поверхностей — конвейер/бой (A4).
 * - `transform` — реакция (`ignite`, `douse`…) по кругу с центром в `ctx.point` (иначе цель, иначе `self`):
 *   каждая задетая поверхность превращается по `HazardDef.transforms` (`null` — исчезает, нет записи — не меняется).
 * События `hazard` несут копию экземпляра.
 */
import { touchesHazard, webCubeOverlap } from '../../combat/hazards';
import { emit } from '../../events/emit';
import { toMeters } from '../../math/abilities';
import { requireCreature } from '../../queries/creature';
import { flatDistance } from '../../spatial/footprint';
import { endConcentration } from '../../statuses/concentration';
import { resolveDuration } from '../../statuses/duration';
import type { ContentBundle, Effect } from '../../types/content';
import type { Vec3 } from '../../types/core';
import type { GameEvent } from '../../types/events';
import type { GameState, HazardInstance } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';
import { damageEffect } from './damage';

const EPS = 1e-6;

function snapshot(h: HazardInstance): HazardInstance {
  return { ...h, center: { ...h.center } };
}

export function hazardEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'hazard' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const radius = toMeters(effect.radius);
  if (effect.op === 'create') {
    let center: Vec3;
    if (effect.at === 'point') {
      if (!ctx.point) throw new Error('rules.error.hazardNoPoint');
      center = { ...ctx.point };
    } else center = { ...requireCreature(draft, subjectOf(ctx, effect.at, 'self')).pos };
    let expiresAtRound: number | undefined;
    if (effect.duration !== undefined && draft.combat) {
      const d = resolveDuration(effect.duration, ctx.roles, draft);
      if (typeof d === 'object' && 'rounds' in d) expiresAtRound = draft.combat.round + d.rounds;
    }
    const h: HazardInstance = {
      id: `hz${draft.seq + 1}`,
      hazard: effect.hazard,
      ...(ctx.slotLevel !== undefined ? { slotLevel: ctx.slotLevel } : {}),
      ...(ctx.concentrationOf ? { concentrationOf: ctx.concentrationOf } : {}),
      center,
      radius,
      ...(ctx.roles.self !== undefined ? { ownerId: ctx.roles.self } : {}),
      ...(expiresAtRound !== undefined ? { expiresAtRound } : {}),
    };
    draft.hazards.push(h);
    emit(draft, out, { t: 'hazard', op: 'created', hazard: snapshot(h) });
    return;
  }

  const anchor = ctx.roles.target ?? ctx.roles.self;
  const center = ctx.point ?? (anchor !== undefined ? requireCreature(draft, anchor).pos : undefined);
  if (!center) throw new Error('rules.error.hazardNoPoint');
  for (const h of [...draft.hazards]) {
    const overlaps =
      h.hazard === 'web'
        ? webCubeOverlap(h, center, radius)
        : flatDistance(h.center, center) <= radius + h.radius + EPS;
    if (!draft.hazards.includes(h) || !overlaps) continue;
    const next = content.hazards[h.hazard]?.transforms?.[effect.reaction];
    if (next === undefined) continue;
    if (h.hazard === 'web' && effect.reaction === 'ignite') {
      // Detach before applying fire: nested damage hooks can themselves ignite surfaces.
      draft.hazards.splice(draft.hazards.indexOf(h), 1);
      for (const c of Object.values(draft.entities)) {
        if (!draft.entities[c.id] || !touchesHazard(c, c.pos, h, content)) continue;
        damageEffect(
          draft,
          { e: 'damage', type: 'fire', amount: { dice: '2d4' } },
          { ...ctx, roles: { self: h.ownerId, target: c.id } },
          content,
          out,
        );
      }
      if (h.concentrationOf) endConcentration(draft, h.concentrationOf, content, out);
      emit(draft, out, { t: 'hazard', op: 'removed', hazard: snapshot(h) });
      continue;
    }
    if (h.concentrationOf) {
      const holder = h.concentrationOf;
      delete h.concentrationOf;
      endConcentration(draft, holder, content, out);
    }
    if (next === null) {
      draft.hazards.splice(draft.hazards.indexOf(h), 1);
      emit(draft, out, { t: 'hazard', op: 'removed', hazard: snapshot(h) });
    } else {
      h.hazard = next;
      emit(draft, out, { t: 'hazard', op: 'changed', hazard: snapshot(h) });
    }
  }
}
