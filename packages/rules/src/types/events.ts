/**
 * События (контракты §4) — единственный источник для UI, журнала боя и анимаций. Все события имеют `seq`.
 */

import type { TargetSpec } from './commands';
import type {
  Ability,
  ActionId,
  DamageType,
  EntityId,
  ItemDefId,
  LocKeyOrText,
  PropId,
  ReactionId,
  ResourceId,
  StatusId,
  Vec3,
} from './core';
import type { Warning, WeatherId } from './encounterField';
import type { CombatState, Creature, EquipSlot, HazardInstance, PropState, ReactionPrompt } from './state';

export type RollKind = 'attack' | 'save' | 'check' | 'initiative' | 'deathSave' | 'concentration';
export type RollMode = 'normal' | 'advantage' | 'disadvantage';
export type RollOutcome = 'success' | 'failure' | 'critSuccess' | 'critFailure';

/** Слагаемое броска: «Бонус мастерства +2», «Bless 1d4 = 3». */
export interface RollMod {
  label: LocKeyOrText;
  value: number;
  dice?: string;
}

export interface RollBreakdown {
  id: string;
  kind: RollKind;
  who: EntityId;
  against?: EntityId;
  ability?: Ability;
  skill?: string;
  mode: RollMode;
  /** Все выпавшие d20. */
  d20: number[];
  /** Выбранный d20. */
  kept: number;
  minimumTotal?: number;
  mods: RollMod[];
  total: number;
  target?: { kind: 'AC' | 'DC'; value: number };
  outcome: RollOutcome;
  /**
   * (A4) Нижняя граница критического попадания на момент броска (только атаки; нет — 20) и автоисход
   * (`autoResult`). Нужны, чтобы пересчитать исход после правок окна `afterRoll` (`recomputeOutcome`).
   */
  critMin?: number;
  auto?: 'fail' | 'success';
}

export type DamagePart = { dice: string; rolls: number[]; bonus: number; type: DamageType; label?: LocKeyOrText };

export type GameEventBody =
  | { t: 'fieldStarted'; weather: WeatherId; owner?: EntityId }
  | { t: 'fieldWarning'; warning: Warning }
  | { t: 'fieldResolved'; id: string; kind: Warning['kind']; action: ActionId; at: Vec3 }
  | { t: 'fieldCancelled'; id: string; reason: string }
  | { t: 'castCommitted'; actor: EntityId; action: ActionId; declaredSeq: number; level: number }
  | { t: 'spawned'; who: EntityId }
  | { t: 'despawned'; who: EntityId }
  | { t: 'rested'; kind: 'short' | 'long' }
  | { t: 'levelUp'; who: EntityId; level: number; hp: number }
  | {
      t: 'moved';
      actor: EntityId;
      path: Vec3[];
      kind: 'walk' | 'dash' | 'jump' | 'climb' | 'forced' | 'teleport';
      cost: number;
    }
  | { t: 'combatStarted'; order: CombatState['order']; surprise?: EntityId[] }
  | { t: 'combatEnded'; result: 'victory' | 'defeat' | 'fled' }
  | { t: 'roundStarted'; round: number }
  | { t: 'turnStarted'; actor: EntityId }
  | { t: 'turnEnded'; actor: EntityId }
  | {
      t: 'actionDeclared';
      actor: EntityId;
      action: ActionId;
      targets: TargetSpec;
      slotLevel?: number;
      variant?: string;
    }
  | { t: 'roll'; roll: RollBreakdown }
  | {
      t: 'damage';
      target: EntityId;
      source?: EntityId;
      amount: number;
      type: DamageType;
      crit: boolean;
      parts: DamagePart[];
      resisted?: 'resist' | 'immune' | 'vulnerable';
      /** Actual HP loss after temporary HP absorption. */
      hpLost?: number;
    }
  | { t: 'healed'; target: EntityId; amount: number; source?: EntityId }
  | { t: 'tempHp'; target: EntityId; amount: number }
  | { t: 'statusApplied'; target: EntityId; statusId: StatusId; instanceId: string }
  | { t: 'statusRemoved'; target: EntityId; statusId: StatusId; instanceId: string; reason?: string }
  | { t: 'legendaryAction'; who: EntityId; actionId: ActionId; cost: number }
  | { t: 'resource'; who: EntityId; res: ResourceId; delta: number; level?: number }
  | { t: 'hazard'; op: 'created' | 'changed' | 'removed'; hazard: HazardInstance }
  | { t: 'prop'; prop: PropId; change: Partial<PropState>; fx?: 'explode' | 'open' | 'unlock' | 'break' }
  | {
      t: 'life';
      who: EntityId;
      state: Creature['life']['state'];
      finisher?: { source: EntityId; damageSeq: number; owner: boolean };
    }
  /** Счётчики спасбросков от смерти изменились (урон на 0 хитов, бросок, сброс при лечении) — новые значения. */
  | { t: 'deathSaves'; who: EntityId; s: number; f: number }
  /** Эффект `grantAction` выдал действие на время (`Creature.grantedActions`). */
  | { t: 'actionGranted'; who: EntityId; action: ActionId; grantId: string }
  /** Выданное действие истекло или снято. */
  | { t: 'actionRevoked'; who: EntityId; action: ActionId; grantId: string }
  | { t: 'concentration'; who: EntityId; op: 'start' | 'end'; actionId: ActionId }
  | { t: 'reactionPrompt'; prompt: ReactionPrompt }
  | { t: 'reactionUsed'; who: EntityId; reaction: ReactionId; target?: EntityId }
  | {
      t: 'dialogue';
      op: 'start' | 'line' | 'choices' | 'checkResult' | 'end';
      dialogueId: string;
      nodeId: string;
      payload?: unknown;
    }
  | {
      t: 'item';
      op: 'equipped' | 'unequipped' | 'transferred' | 'gained' | 'consumed' | 'dropped';
      prop?: PropId;
      who: EntityId;
      itemId: string;
      /** Stable content id retained after the item instance is consumed. */
      defId?: ItemDefId;
      slot?: EquipSlot;
    }
  | { t: 'flag'; key: string; value: boolean | number | string }
  | { t: 'xp'; amount: number; total: number }
  | { t: 'levelUpAvailable'; who: EntityId; level: number }
  | { t: 'sceneEnded'; outcome: string };

export type GameEvent = { seq: number } & GameEventBody;
