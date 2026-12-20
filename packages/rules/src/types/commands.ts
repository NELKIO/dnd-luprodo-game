/**
 * Команды и результат их применения (контракты §4). Ядро чистое: возвращает новое состояние.
 */
import type { HouseRules, ReactionPolicy, Reason } from './content';
import type { ActionId, EntityId, PropId, ReactionId, Vec3 } from './core';
import type { GameEvent } from './events';
import type { EquipSlot, GameState } from './state';

export interface TargetSpec {
  entities?: EntityId[];
  point?: Vec3;
  direction?: Vec3;
  props?: PropId[];
}

export type InteractVerb = 'talk' | 'open' | 'loot' | 'pickLock' | 'climb' | 'use';

export type Command =
  | { t: 'setHouseRules'; houseRules: Partial<HouseRules> }
  | { t: 'rest'; kind: 'short' | 'long' }
  | {
      t: 'levelUp';
      actor: EntityId;
      classId?: string;
      hpMode?: 'fixed' | 'roll';
      choice?: { subclassId?: string; weaponMasteries?: string[] };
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
  | { t: 'reaction'; promptId: string; accept: boolean; option?: string }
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
