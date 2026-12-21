/**
 * Скорость ходьбы в метрах: база шаблона + `speed.add` → тяжёлый доспех без нужной Силы (−10 фт) →
 * × `speed.multiply`. Любой `speed.set` (Grappled, Paralyzed: 0) побеждает всё остальное (берётся наименьший).
 */

import { activeStatusIds, relationOf } from '../conditions/predicates';
import { toMeters } from '../math/abilities';
import { collectModifiers, levelFactor } from '../modifiers/collect';
import { creatureInArea, resolveArea } from '../pipeline/targets';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameState } from '../types/state';
import { effectiveScore } from './abilities';
import { equippedItem, requireCreature, templateOf } from './creature';

const HEAVY_ARMOR_PENALTY_M = 3;

export function speedOf(state: GameState, who: EntityId, content: ContentBundle): number {
  return walkingSpeed(state, who, content, true);
}

/** Dash даёт запас перемещения, но не увеличивает цену подъёма. undefined — встать нельзя. */
export function standUpCost(state: GameState, who: EntityId, content: ContentBundle): number | undefined {
  const c = state.entities[who];
  if (c?.life.state !== 'alive') return;
  const statuses = activeStatusIds(c, content);
  if (!statuses.has('prone') || statuses.has('incapacitated') || statuses.has('grappled') || statuses.has('restrained'))
    return;
  const speed = walkingSpeed(state, who, content, false);
  if (speed > 0) return state.combat ? speed / 2 : 0;
}

function walkingSpeed(state: GameState, who: EntityId, content: ContentBundle, includeDash: boolean): number {
  const c = requireCreature(state, who);
  const template = templateOf(c, content);
  if (!template) throw new Error(`rules.error.noTemplate: ${c.templateId}`);
  const mods = collectModifiers(state, who, content);

  let set: number | undefined;
  let speed = toMeters(template.speed);
  const aura = content.actions.spiritGuardians?.targeting;
  const slowed =
    aura?.type === 'area' &&
    Object.values(state.entities).some((owner) => {
      if (owner.concentration?.actionId !== 'spiritGuardians' || relationOf(owner, c) !== 'enemy') return false;
      const area = resolveArea(owner, aura, undefined, undefined);
      return !!area && creatureInArea(c, area);
    });
  let factor = slowed ? 0.5 : 1;
  for (const a of mods) {
    const m = a.mod;
    if (m.m !== 'speed') continue;
    if (!includeDash && a.source.kind === 'status' && a.source.id === 'dashing') continue;
    if (m.set !== undefined) {
      const v = m.set === 0 ? 0 : toMeters(m.set);
      set = set === undefined ? v : Math.min(set, v);
    }
    if (m.add) speed += toMeters(m.add) * levelFactor(a);
    if (m.multiply !== undefined) factor *= m.multiply;
  }
  if (set !== undefined) return set;

  const armor = equippedItem(state, c, 'body', content)?.def.armor;
  if (armor?.strReq !== undefined && effectiveScore(c, mods, 'str') < armor.strReq) speed -= HEAVY_ARMOR_PENALTY_M;
  return Math.max(0, speed * factor);
}
