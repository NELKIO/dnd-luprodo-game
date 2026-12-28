/**
 * Итоговые значения характеристик с учётом модификаторов `ability` (пояса, перчатки, проклятия).
 */
import { type ActiveModifier, collectModifiers } from '../modifiers/collect';
import type { ContentBundle } from '../types/content';
import type { Ability, EntityId } from '../types/core';
import type { Creature, GameState } from '../types/state';
import { requireCreature } from './creature';

/** score (или `set`), затем + Σ add (прибавка не поднимает выше своего `max`), затем не ниже наибольшего `setMin`. */
export function effectiveScore(c: Creature, mods: readonly ActiveModifier[], ability: Ability): number {
  let score = c.abilities[ability];
  let override: number | undefined;
  let floor = Number.NEGATIVE_INFINITY;
  for (const { mod } of mods) {
    if (mod.m !== 'ability' || mod.ability !== ability) continue;
    if (mod.set !== undefined) override = mod.set;
  }
  if (override !== undefined) score = override;
  for (const { mod } of mods) {
    if (mod.m !== 'ability' || mod.ability !== ability) continue;
    if (mod.add !== undefined) {
      const raised = score + mod.add;
      score = mod.max !== undefined && raised > mod.max ? Math.max(score, mod.max) : raised;
    }
    if (mod.setMin !== undefined) floor = Math.max(floor, mod.setMin);
  }
  if (ability === 'str' && c.wishStress?.strengthDays) return Math.min(3, Math.max(score, floor));
  return Math.max(score, floor);
}

export function abilityScore(state: GameState, who: EntityId, content: ContentBundle, ability: Ability): number {
  return effectiveScore(requireCreature(state, who), collectModifiers(state, who, content), ability);
}
