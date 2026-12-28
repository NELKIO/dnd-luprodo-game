/**
 * Команды и результат их применения (контракты §4). Ядро чистое: возвращает новое состояние.
 */
import type { HouseRules, ReactionPolicy, Reason } from './content';
import type { Ability, ActionId, DamageType, EntityId, PropId, ReactionId, Vec3 } from './core';
import type { GameEvent } from './events';
import type { EquipSlot, GameState } from './state';

export interface TargetSpec {
  entities?: EntityId[];
  /** Optional Mass Heal split. Omitted recipients get zero; omit the map for selection-order healing. */
  healing?: Record<EntityId, number>;
  point?: Vec3;
  points?: Vec3[];
  /** Optional direction/destination for an immediate Cunning Strike withdrawal. */
  withdrawTo?: Vec3;
  direction?: Vec3;
  props?: PropId[];
}

export type InteractVerb = 'talk' | 'open' | 'loot' | 'pickLock' | 'climb' | 'use';

/** Picks for the new level only. Omitted choices use deterministic defaults for legacy commands. */
export interface LevelUpChoice {
  subclassId?: string;
  weaponMasteries?: string[];
  featId?: string;
  asiBonuses?: Partial<Record<Ability, number>>;
  featAbility?: Ability;
  skills?: string[];
  expertiseSkills?: string[];
  fightingStyleId?: string;
  secondFightingStyleId?: string;
  blessedStrikesId?: string;
  elementalFuryId?: string;
  elementalAffinityId?: string;
  invocationIds?: string[];
  mysticArcanum?: Partial<Record<6 | 7 | 8 | 9, ActionId>>;
  spellMastery?: Record<1 | 2, ActionId>;
  replaceMysticArcanum?: { circle: 6 | 7 | 8 | 9; spell: ActionId };
  signatureSpells?: (ActionId | ReactionId)[];
  energyResistances?: DamageType[];
  boonExpertise?: string;
  maneuverIds?: string[];
  metamagicIds?: string[];
  cantrips?: string[];
  spells?: string[];
  magicalDiscoveriesSpells?: string[];
  savantSpells?: string[];
}

export type Command =
  | { t: 'setHouseRules'; houseRules: Partial<HouseRules> }
  | {
      t: 'rest';
      kind: 'short' | 'long';
      campId?: string;
      replaceEnergyResistances?: { actor: EntityId; types: DamageType[] };
      replaceSpellMastery?: { actor: EntityId; circle: 1 | 2; spell: ActionId };
    }
  | { t: 'continueEncounter'; actor: EntityId; encounter: string; skipCamp?: boolean }
  | {
      t: 'levelUp';
      actor: EntityId;
      classId?: string;
      hpMode?: 'fixed' | 'roll';
      choice?: LevelUpChoice;
    }
  /** `group`: ведомые идут строем. */
  | { t: 'moveTo'; actor: EntityId; dest: Vec3; group?: boolean }
  /** Прерывание real-time-движения (§5.3). */
  | { t: 'stop'; actor: EntityId; at: Vec3 }
  | {
      t: 'useAction';
      actor: EntityId;
      action: ActionId;
      targets: TargetSpec;
      variant?: string;
      slotLevel?: number;
      itemId?: string;
    }
  | { t: 'endTurn'; actor: EntityId }
  | { t: 'switchTurnActor'; actor: EntityId }
  | { t: 'reaction'; promptId: string; accept: boolean; option?: string; nextPolicy?: ReactionPolicy }
  | { t: 'interact'; actor: EntityId; target: { prop: PropId } | { entity: EntityId }; verb: InteractVerb }
  | { t: 'dialogueChoose'; optionId: string }
  | { t: 'dialogueContinue' }
  | { t: 'useInspiration' }
  | { t: 'equip'; actor: EntityId; itemId: string; slot: EquipSlot }
  | { t: 'unequip'; actor: EntityId; slot: EquipSlot }
  | { t: 'transferItem'; itemId: string; from: EntityId | { prop: PropId }; to: EntityId }
  | { t: 'setGroups'; groups: EntityId[][] }
  | { t: 'setLeader'; actor: EntityId }
  | { t: 'triggerZone'; zoneId: string; actor: EntityId }
  | { t: 'setReactionPolicy'; actor: EntityId; reaction: ReactionId; policy: ReactionPolicy };

export type CommandResult = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; reasons: Reason[] };
