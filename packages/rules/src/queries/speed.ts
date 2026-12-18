/**
 * Скорость ходьбы в метрах: база шаблона + `speed.add` → тяжёлый доспех без нужной Силы (−10 фт) →
 * × `speed.multiply`. Любой `speed.set` (Grappled, Paralyzed: 0) побеждает всё остальное (берётся наименьший).
 */
import { toMeters } from '../math/abilities';
import { collectModifiers, levelFactor } from '../modifiers/collect';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameState } from '../types/state';
import { effectiveScore } from './abilities';
import { equippedItem, requireCreature, templateOf } from './creature';

const HEAVY_ARMOR_PENALTY_M = 3;

export function speedOf(state: GameState, who: EntityId, content: ContentBundle): number {
  const c = requireCreature(state, who);
  const template = templateOf(c, content);
  if (!template) throw new Error(`rules.error.noTemplate: ${c.templateId}`);
  const mods = collectModifiers(state, who, content);

  let set: number | undefined;
  let speed = toMeters(template.speed);
  let factor = 1;
  for (const a of mods) {
    const m = a.mod;
    if (m.m !== 'speed') continue;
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
