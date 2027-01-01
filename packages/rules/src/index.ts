/**
 * @luprodo/rules — детерминированное headless-ядро правил D&D 2024.
 * Без DOM, three и React; вся случайность — через `GameState.rng` (sfc32).
 */

export { absentFromMap, inNullField, magicalAction, spellCircle } from './combat/antimagic';
export {
  type ActiveAuraEntry,
  auraMatchesRecipient,
  auraTurn,
  collectActiveAuras,
  pulseAuras,
} from './combat/auras';
export { FIRST_AID_DC, firstAid, rollDeathSave, stabilize } from './combat/death';
export {
  type AdvancePlan,
  type EncounterHandlers,
  hasField20,
  type InitiativeOptions,
  planAdvance,
  registerEncounterHandlers,
  type TurnDraft,
} from './combat/fieldClock';
export * from './combat/fieldQueries';
export {
  BASIC_POLYMORPH_ACTIONS,
  BEAST_FORMS,
  type BeastFormSpec,
  beastFormActions,
  isNaturalAttackAction,
  NATURAL_ATTACK_IDS,
  resolveBeastForm,
} from './combat/forms';
export {
  BREAK_HAZARD_RADIUS,
  damageProp,
  expireHazards,
  hazardEntries,
  hazardTurn,
  igniteAt,
  moveHazard,
  pointToSegmentDist2D,
  touchesHazard,
} from './combat/hazards';
export { startCombat } from './combat/initiative';
export { despawnSummon } from './combat/summons';
export { isTimeStoppedForOther } from './combat/timeStop';
export {
  beginTurn,
  checkCombatEnd,
  endTurn,
  finishField20,
  openRound,
  sharedTurnGroup,
  switchTurnActor,
} from './combat/turns';
export { type EvalContext, type EvalEvent, evaluateCondition } from './conditions/evaluate';
export {
  activeStatusIds,
  hasActiveStatus,
  type Relation,
  relationOf,
  SIZE_ORDER,
  seesOwnShadow,
  withShadowSight,
} from './conditions/predicates';
export { emptyContentBundle } from './contentBundle';
export type { AiReactionDecider, ApplyOptions, Draft } from './context';
export type { EffectContext, EffectHooks, PipelineHandler } from './effects/context';
export { executeEffect, executeEffects } from './effects/execute';
export { rollDamage } from './effects/handlers/damage';
export {
  ALL_EXCEPT_FORCE,
  applyDamage,
  applyHealing,
  type DamageInstance,
  isCharacter,
  isProtectedNeutralNpc,
  killCreature,
  resistanceOf,
  setDeathSaves,
} from './effects/life';
export { applyCommand, createInitialState, type InitialStateParams } from './engine';
export { emit } from './events/emit';
export { isGameState, validEncounterState } from './guards';
export { DEFAULT_HOUSE_RULES } from './houseRules';
export { ABILITIES, abilityMod, proficiencyBonus, SKILL_ABILITY, toMeters } from './math/abilities';
export { DC_TIERS, type DcContext, evaluateDc } from './math/dc';
export { evaluateValue, hasDice, resourceDieEntry, tableEntry, type ValueContext } from './math/values';
export {
  type ActiveModifier,
  type CollectOptions,
  collectModifiers,
  hasDirectTag,
  hasFreedomOfMovement,
  isBanished,
  isEnclosedSphere,
  levelFactor,
  type ModifierSource,
  withModifierCache,
} from './modifiers/collect';
export { type RollInfo, selectorMatches } from './modifiers/select';
export { type AttackRequest, type AttackResult, withoutPositiveMod } from './pipeline/attack';
export {
  actionRange,
  areaPoints,
  effectiveAction,
  isAttackActionPart,
  isCantripAttackAction,
  isLightExtraAttack,
  isMagicMissileAction,
  targetCount,
  usesChosenSlot,
  type ValidateOptions,
  validateAction,
  variantAction,
  type WeaponUse,
  weaponFor,
  wishDuplicateVariant,
} from './pipeline/declare';
export {
  type ActionSource,
  actionSource,
  actionsAllowed,
  attacksPerAction,
  ECONOMY,
  featuresOf,
  newTurnState,
  ownActions,
  reactionsOf,
  resetUsage,
  type UsagePer,
  usageOf,
} from './pipeline/economy';
export { CLEAVE_RADIUS, cleaveTarget, PUSH_DISTANCE } from './pipeline/mastery';
export { leavingReachProvokes, movementCost, validateMove } from './pipeline/reactions';
export {
  type AreaEffects,
  openWindow,
  resolveAction,
  resolveAreaEffects,
  resolveMove,
  resumeAfterReaction,
  roundStartRules,
  runOp,
  turnEndRules,
  turnStartRules,
  validateReactionDecision,
} from './pipeline/resolve';
export {
  CUNNING_STRIKE_COSTS,
  canUseMagicItem,
  maxAttunementSlots,
  sneakAttackDiceCount,
} from './pipeline/rogue14';
export {
  type MoveSpec,
  type PipelineOp,
  PipelinePause,
  parseResume,
  type ReactionDecision,
  type ResumeRecord,
  type Session,
  type WindowContext,
} from './pipeline/session';
export {
  checkStealthPair,
  checkStealthReveal,
  checkStealthRevealByObserver,
  INSTANT_REVEAL_DISTANCE,
  passivePerceptionOf,
  revealBySearch,
  stealthRollOf,
} from './pipeline/stealth';
export { BASE_REACH, coverAgainst, creatureCover, creaturesInArea, reachOf, resolveArea } from './pipeline/targets';
export { type HitChanceOptions, queries } from './queries';
export {
  abilityIncreaseCap,
  availableSpellLevels,
  defaultSpellSlotLevel,
  hasMartialArts,
  hasShillelaghWeapon,
  isMonkWeapon,
  martialArtsDie,
  pactSlotLevel,
  pactSlotSpec,
  shillelaghDie,
  spellcastingAbility,
  spellSlotCost,
} from './queries/creature';
export { standUpCost } from './queries/speed';
export { averageDice, type DiceTerm, diceDistribution, parseDice, rollDice, rollDie } from './rng/dice';
export { createRng, nextU32 } from './rng/sfc32';
export { type AttackSpec, attackInfoOf, type D20TestParams, d20Test, recomputeOutcome } from './rolls/d20';
export { inArea } from './spatial/aoe';
export { CLIMB_COST_FACTOR, compileMap, isDifficultTerrain } from './spatial/compileMap';
export { COVER_HALF_HEIGHT, COVER_HALF_WIDTH, type CoverDegree, coverBetween } from './spatial/cover';
export {
  type Body,
  creatureDistance,
  distanceToPoint,
  FOOTPRINT_RADIUS,
  flatDistance,
  footprintRadius,
} from './spatial/footprint';
export { groundHeightAt, HIGH_GROUND_MIN_DELTA, heightDelta } from './spatial/height';
export { EYE_HEIGHT, hasLineOfSight, type SightOptions, TARGET_CENTER_HEIGHT } from './spatial/los';
export { mapView } from './spatial/mapView';
export {
  canLand,
  type FindPathOptions,
  findPath,
  MAX_STEP_HEIGHT,
  movementBlockers,
  OCCUPANT_RADIUS,
  type PathCostMods,
  type PathResult,
  pathCost,
} from './spatial/nav';
export {
  canSeeThroughHidden,
  computeVisionConePolygon,
  DEFAULT_VISION_RANGE,
  EXTENDED_VISION_RANGE,
  facingBetween,
  isMagicallyUnseenBy,
  isPointInVisionCone,
  observedByEnemies,
  VISION_CONE_ANGLE,
  VISION_CONE_HALF_ANGLE,
  visionRangeOf,
} from './spatial/vision';
export { bladeBarrierCover, globeBlocksSpell, wallBlocks } from './spatial/walls';
export {
  type ApplyStatusOptions,
  applyStatus,
  removeStatuses,
  removeStatusInstance,
  runStatusTriggers,
} from './statuses/apply';
export {
  CONCENTRATION_DC_MAX,
  CONCENTRATION_DC_MIN,
  concentrationCheck,
  concentrationDc,
  endConcentration,
  startConcentration,
} from './statuses/concentration';
export { durationExpires, type ResolvedDuration, resolveDuration } from './statuses/duration';
export { endStatusesOnEvent, isPermanentBanish, type TickAt, tickStatuses } from './statuses/tick';
export { dialogueCommand, dialogueRoller, startDialogue, triggerZone } from './story/dialogue';
export { applyStoryEffects, spawnEntity } from './story/storyEffects';
export type * from './types/commands';
export type * from './types/content';
export type * from './types/core';
export * from './types/encounterField';
export type * from './types/events';
export type * from './types/map';
export type * from './types/state';
export {
  BOON_ABILITY_OPTIONS,
  BOON_ENERGIES,
  checkFeatPrerequisite,
  FEAT_ABILITY_OPTIONS,
  FEAT_PREREQUISITES,
  type FeatPrerequisite,
  featSpellcasting,
  INVOCATION_MIN_LEVEL,
  INVOCATION_PREREQUISITE,
  mysticArcanumOptions,
  savantOptions,
  signatureSpellOptions,
  spellMasteryOptions,
  WIZARD_PREPARED,
} from './world/choices';
export { moveTo, stop } from './world/exploration';
export { interact } from './world/interact';
export { createItem, equip, transferItem } from './world/items';
export { awardXp, levelUp, MAX_CHARACTER_LEVEL, rest, XP_FOR_LEVEL } from './world/progression';
