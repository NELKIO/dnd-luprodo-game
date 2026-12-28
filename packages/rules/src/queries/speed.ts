/**
 * Скорость ходьбы в метрах: база шаблона + `speed.add` → тяжёлый доспех без нужной Силы (−10 фт) →
 * × `speed.multiply`. Любой `speed.set` (Grappled, Paralyzed: 0) побеждает всё остальное (берётся наименьший).
 */

import { absentFromMap, inNullField, suppressed } from '../combat/antimagic';
import { resolveBeastForm } from '../combat/forms';
import { activeStatusIds, relationOf } from '../conditions/predicates';
import { toMeters } from '../math/abilities';
import { collectModifiers, hasFreedomOfMovement, isEnclosedSphere, levelFactor } from '../modifiers/collect';
import { creatureInArea, resolveArea } from '../pipeline/targets';
import { globeBlocksSpell } from '../spatial/walls';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameState } from '../types/state';
import { effectiveScore } from './abilities';
import { equippedItem, hasMartialArts, requireCreature, templateOf } from './creature';

const HEAVY_ARMOR_PENALTY_M = 3;
const HARD_IMMOBILIZE_STATUSES = new Set(['unconscious', 'petrified', 'grappled', 'steadyAim', 'lethargic']);
const NON_MAGICAL_SLOW_STATUSES = new Set([...HARD_IMMOBILIZE_STATUSES, 'exhaustion']);

import { isTimeStoppedForOther } from '../combat/timeStop';
export function speedOf(state: GameState, who: EntityId, content: ContentBundle): number {
  return walkingSpeed(state, who, content, true, false);
}

export function halfSpeed(state: GameState, who: EntityId, content: ContentBundle): number {
  return walkingSpeed(state, who, content, false, false) / 2;
}

/** Walking speed ignoring `grappled`/`restrained` immobilization (used by Freedom of Movement's `freeEscape`). */
export function speedWithoutGrapple(state: GameState, who: EntityId, content: ContentBundle): number {
  return walkingSpeed(state, who, content, true, true);
}

/** Dash даёт запас перемещения, но не увеличивает цену подъёма. undefined — встать нельзя. */
export function standUpCost(state: GameState, who: EntityId, content: ContentBundle): number | undefined {
  const c = state.entities[who];
  if (c?.life.state !== 'alive') return;
  const statuses = activeStatusIds(c, content, state);
  if (!statuses.has('prone') || statuses.has('incapacitated') || statuses.has('grappled') || statuses.has('restrained'))
    return;
  const speed = walkingSpeed(state, who, content, false, false);
  if (speed > 0) return state.combat ? speed / 2 : 0;
}

function walkingSpeed(
  state: GameState,
  who: EntityId,
  content: ContentBundle,
  includeDash: boolean,
  ignoreGrapple: boolean,
): number {
  const c = requireCreature(state, who);
  const template = templateOf(c, content);
  if (!template) throw new Error(`rules.error.noTemplate: ${c.templateId}`);
  const mods = collectModifiers(state, who, content);
  const freeMove = hasFreedomOfMovement(state, c, content);
  const enclosed = isEnclosedSphere(state, c, content);

  const polyInst = c.statuses.find((s) => s.statusId === 'polymorph' && !suppressed(state, c, s, content));
  const wsInst = c.statuses.find((s) => s.statusId === 'wildShape');
  const baseSpeed = polyInst
    ? toMeters({ ft: resolveBeastForm(polyInst.params).speedFt })
    : wsInst
      ? toMeters({
          ft: resolveBeastForm({
            ...wsInst.params,
            form: typeof wsInst.params?.form === 'string' ? wsInst.params.form : 'wolf',
          }).speedFt,
        })
      : toMeters(template.speed);

  let set: number | undefined;
  let speed = c.statuses.some((s) => s.statusId === 'draconicWings')
    ? toMeters({ ft: 60 })
    : c.statuses.some((s) => s.statusId === 'fleshFlight')
      ? toMeters({ ft: 40 })
      : baseSpeed;
  const aura = content.actions.spiritGuardians?.targeting;
  const slowed =
    !freeMove &&
    !enclosed &&
    aura?.type === 'area' &&
    Object.values(state.entities).some((owner) => {
      if (
        isTimeStoppedForOther(state, owner.id) ||
        owner.concentration?.actionId !== 'spiritGuardians' ||
        relationOf(owner, c) !== 'enemy'
      )
        return false;
      if (
        absentFromMap(state, owner) ||
        inNullField(state, owner.pos, owner.size) ||
        inNullField(state, c.pos, c.size) ||
        globeBlocksSpell(state, owner.pos, c.pos, 3) ||
        isEnclosedSphere(state, owner, content)
      )
        return false;
      const area = resolveArea(owner, aura, undefined, undefined);
      return !!area && creatureInArea(c, area);
    });
  // Older packs split the one class bonus across four grants. Use the table once, before Dash.
  const monk = c.classes.find((cl) => cl.classId === 'monk')?.level ?? 0;
  if (!polyInst && monk >= 2 && hasMartialArts(state, c, content)) {
    const feet = content.scaleTables.unarmoredMovement?.points.findLast((p) => p.at <= monk)?.value;
    speed += toMeters({ ft: typeof feet === 'number' ? feet : 10 + 5 * Math.floor((monk - 2) / 4) });
  }
  let factor = slowed ? 0.5 : 1;
  let sphereHalved = false;
  for (const a of mods) {
    const m = a.mod;
    if (m.m !== 'speed') continue;
    if (!includeDash && a.source.kind === 'status' && a.source.id === 'dashing') continue;
    if (ignoreGrapple && a.source.kind === 'status' && (a.source.id === 'grappled' || a.source.id === 'restrained'))
      continue;
    const isStatusSlow = a.source.kind === 'status' && !NON_MAGICAL_SLOW_STATUSES.has(a.source.id);
    if (m.set !== undefined) {
      const v = m.set === 0 ? 0 : toMeters(m.set);
      if (freeMove && isStatusSlow && v < baseSpeed) continue;
      set = set === undefined ? v : Math.min(set, v);
    }
    if (
      m.add &&
      !(
        monk >= 2 &&
        ((a.source.kind === 'class' && a.source.id === 'monk') ||
          (a.source.kind === 'feature' &&
            ['unarmoredMovement', 'heightenedFocus', 'disciplinedSurvivor'].includes(a.source.id)))
      )
    ) {
      const delta = toMeters(m.add) * levelFactor(a);
      if (freeMove && isStatusSlow && delta < 0) continue;
      speed += delta;
    }
    if (m.multiply !== undefined) {
      if (freeMove && isStatusSlow && m.multiply < 1) continue;
      if (enclosed && a.source.kind === 'status' && a.source.id === 'resilientSphere' && m.multiply < 1) {
        sphereHalved = true;
      }
      factor *= m.multiply;
    }
  }
  if (enclosed && !sphereHalved) factor *= 0.5;
  if (set !== undefined) return set;

  const armor = polyInst || wsInst ? undefined : equippedItem(state, c, 'body', content)?.def.armor;
  if (armor?.strReq !== undefined && effectiveScore(c, mods, 'str') < armor.strReq) speed -= HEAVY_ARMOR_PENALTY_M;
  return Math.max(0, speed * factor);
}
