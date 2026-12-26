/**
 * Бонусы спасбросков и проверок, Сл заклинаний. Без бросков: RNG не трогается.
 */
import { abilityMod } from '../math/abilities';
import { collectModifiers } from '../modifiers/collect';
import { flatTotal, prepareD20 } from '../rolls/d20';
import type { ContentBundle } from '../types/content';
import type { Ability, EntityId } from '../types/core';
import type { GameState } from '../types/state';
import { abilityScore } from './abilities';
import { creaturePb, requireCreature, spellcastingAbility } from './creature';

/** Мод характеристики + БМ (при владении) + числовые `rollBonus` на спасброски. */
export function saveBonus(state: GameState, who: EntityId, content: ContentBundle, ability: Ability): number {
  return flatTotal(state, prepareD20(state, { kind: 'save', who, ability }, content), content);
}

/** Мод характеристики + БМ×(0|1|2) по навыку + числовые `rollBonus` на проверки. */
export function checkBonus(
  state: GameState,
  who: EntityId,
  content: ContentBundle,
  ability: Ability,
  skill?: string,
): number {
  const p = { kind: 'check' as const, who, ability, ...(skill !== undefined ? { skill } : {}) };
  return flatTotal(state, prepareD20(state, p, content), content);
}

/** Сл спасброска от заклинаний: 8 + мод заклинательной характеристики + БМ (+1 при Innate Sorcery). Не заклинатель — `undefined`. */
export function spellSaveDc(
  state: GameState,
  who: EntityId,
  content: ContentBundle,
  classId?: string,
): number | undefined {
  const c = requireCreature(state, who);
  if (c.summon?.spellMod !== undefined) {
    return 8 + c.summon.spellMod + creaturePb(c, content);
  }
  const ability = spellcastingAbility(c, content, classId);
  if (!ability) return undefined;
  const innateBonus = collectModifiers(state, who, content).some(
    (a) => a.mod.m === 'tag' && a.mod.tags.includes('innateSorcery'),
  )
    ? 1
    : 0;
  return 8 + abilityMod(abilityScore(state, who, content, ability)) + creaturePb(c, content) + innateBonus;
}
