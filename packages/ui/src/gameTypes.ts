/**
 * Типы правил, выведенные из контрактов `@luprodo/game`: UI зависит только от `game` и React (контракты §1),
 * поэтому `@luprodo/rules` здесь не импортируется даже ради типов.
 */
import type {
  AbilityRowVM,
  CharacterSheetVM,
  CombatLogLineVM,
  GameSession,
  HotbarSlotVM,
  ItemVM,
  PickResult,
  PortraitVM,
  PresentationProgress,
  SkillRowVM,
} from '@luprodo/game';

export type GameState = ReturnType<GameSession['getState']>;
export type ContentBundle = GameSession['content'];
export type Command = Parameters<GameSession['send']>[0];
export type GameEvent = PresentationProgress['events'][number];
export type EntityId = PortraitVM['id'];
export type Vec3 = NonNullable<PickResult['point']>;
export type HouseRules = GameState['houseRules'];
export type RollBreakdown = NonNullable<CombatLogLineVM['roll']>;
export type DamageType = NonNullable<CombatLogLineVM['damage']>['type'];
export type Rarity = ItemVM['rarity'];
export type EquipSlot = ItemVM['slots'][number];
export type Ability = AbilityRowVM['ability'];
export type Skill = SkillRowVM['skill'];
export type ReactionPolicy = CharacterSheetVM['reactions'][number]['policy'];
export type Reason = HotbarSlotVM['reasons'][number];
export type LifeState = PortraitVM['life'];
export type ReactionPrompt = NonNullable<GameState['pendingReaction']>;

export const DAMAGE_TYPES: readonly DamageType[] = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
];
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'veryRare', 'legendary', 'artifact'];
export const ABILITIES: readonly Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export const HOUSE_RULE_KEYS: readonly (keyof HouseRules)[] = [
  'highGroundAdvantage',
  'bonusActionPotions',
  'shoveAsBonusAction',
  'jumpAsBonusAction',
  'helpRevivesDowned',
  'karmicDice',
  'nat20AutoSuccessChecks',
];
