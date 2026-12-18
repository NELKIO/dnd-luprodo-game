/**
 * @luprodo/rules — детерминированное headless-ядро правил D&D 2024.
 * Без DOM, three и React; вся случайность — через `GameState.rng` (sfc32).
 */

export { type EvalContext, type EvalEvent, evaluateCondition } from './conditions/evaluate';
export { emptyContentBundle } from './contentBundle';
export { isGameState } from './guards';
export { DEFAULT_HOUSE_RULES } from './houseRules';
export { ABILITIES, abilityMod, proficiencyBonus, SKILL_ABILITY, toMeters } from './math/abilities';
export { evaluateValue, hasDice, type ValueContext } from './math/values';
export {
  type ActiveModifier,
  type CollectOptions,
  collectModifiers,
  levelFactor,
  type ModifierSource,
} from './modifiers/collect';
export { type RollInfo, selectorMatches } from './modifiers/select';
export { type HitChanceOptions, queries } from './queries';
export { averageDice, type DiceTerm, diceDistribution, parseDice, rollDice, rollDie } from './rng/dice';
export { createRng, nextU32 } from './rng/sfc32';
export { type AttackSpec, type D20TestParams, d20Test } from './rolls/d20';
export { inArea } from './spatial/aoe';
export { CLIMB_COST_FACTOR, compileMap, isDifficultTerrain } from './spatial/compileMap';
export { COVER_HALF_HEIGHT, COVER_HALF_WIDTH, type CoverDegree, coverBetween } from './spatial/cover';
export { groundHeightAt, HIGH_GROUND_MIN_DELTA, heightDelta } from './spatial/height';
export { EYE_HEIGHT, hasLineOfSight, type SightOptions, TARGET_CENTER_HEIGHT } from './spatial/los';
export {
  type FindPathOptions,
  findPath,
  MAX_STEP_HEIGHT,
  OCCUPANT_RADIUS,
  type PathCostMods,
  type PathResult,
  pathCost,
} from './spatial/nav';
export type * from './types/commands';
export type * from './types/content';
export type * from './types/core';
export type * from './types/events';
export type * from './types/map';
export type * from './types/state';
