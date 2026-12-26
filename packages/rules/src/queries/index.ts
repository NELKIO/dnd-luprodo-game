/**
 * Производные значения (контракты §3: не хранятся в состоянии). Все запросы чистые и не трогают RNG.
 * Порядок аргументов: `(state, who, content, …уточнения)`.
 */
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { GameState } from '../types/state';
import { abilityScore } from './abilities';
import { acOf } from './ac';
import { attackBonus, attackOdds, hitChance, saveFailureChance } from './attack';
import { creaturePb, requireCreature } from './creature';
import { checkBonus, protectedAllyCount, saveBonus, spellSaveDc } from './save';
import { speedOf } from './speed';

export type { HitChanceOptions } from './attack';

export const queries = {
  /** Класс доспеха без укрытия. */
  ac: acOf,
  /** Итоговое значение характеристики (с модификаторами `ability`). */
  abilityScore,
  attackBonus,
  saveBonus,
  checkBonus,
  spellSaveDc,
  /** Скорость ходьбы, м. */
  speed: speedOf,
  /** Шанс попадания 0..1. */
  hitChance,
  attackOdds,
  saveFailureChance,
  protectedAllyCount,
  /** Бонус мастерства (по уровню персонажа или CR). */
  pb: (state: GameState, who: EntityId, content: ContentBundle): number =>
    creaturePb(requireCreature(state, who), content),
};
