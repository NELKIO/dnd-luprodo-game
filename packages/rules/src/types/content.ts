/**
 * Схема данных правил (документ 11 §4–§9, нормативно) с правками контрактов §9,
 * плюс записи контента этапа 0 (предметы, шаблоны существ, поверхности, диалоги, сценарий, бандл).
 *
 * Отступления от документа 11 (наши имена и расширения):
 * - у каждой записи есть `source` и `license` (`Provenance`, контракты §9.1); поэтому поле
 *   `FeatureDef.source` из документа 11 переименовано в `origin`;
 * - `Modifier.perLevel` — числовое значение модификатора умножается на уровень статуса-источника (Exhaustion);
 * - добавлены записи, которых нет в документе 11: `SubclassDef`, `ItemDef`, `CreatureTemplate`, `HazardDef`,
 *   `DialogueDef`, `ScenarioDef`, `HouseRuleDef`, `PropDef`, `ContentBundle`;
 * - A6 (контент): `ActionResolution` `abilityCheck` и `save.orAbility`, исходы `once` и `onCheckSuccess|onCheckFail`,
 *   `Effect attack.extraDamage`, `CreatureTemplate.species|background|weaponMasteries`, `ScenarioDef.zoneTriggers`,
 *   `ContentBundle.houseRules|props`, `Effect heal.upToPercentOfMax`, встроенный ресурс хода `'action'`;
 * - A4 (конвейер): `StatusEndsOn.as` (чей бросок атаки снимает статус), `Effect kill`, событие правил
 *   `checkRolled`.
 */
import type {
  Ability,
  ActionId,
  ConditionDefId,
  ConditionName,
  CreatureTemplateId,
  DamageType,
  DcExpr,
  Distance,
  FeatureId,
  FlagId,
  HazardId,
  ItemDefId,
  ListId,
  LocKey,
  PlayerId,
  PropId,
  Provenance,
  ReactionId,
  ResourceId,
  ScaleTableId,
  Size,
  StatusId,
  Subject,
  TagId,
  ValueExpr,
  WeaponFilter,
  WeaponMastery,
  WeaponProperty,
} from './core';
import type { EncounterFieldOptions } from './encounterField';
import type { CoverLevel, MapDef } from './map';
import type { Creature, EquipSlot } from './state';

// ─── §4. Условия: AST с объяснением ──────────────────────────────────────────

export type Condition =
  { all: Condition[] } | { any: Condition[] } | { not: Condition } | { ref: ConditionDefId } | Predicate;

export type Predicate =
  | { p: 'flagEquals'; flag: FlagId; value: boolean | number | string }
  | { p: 'hasStatus'; who: Subject; status: StatusId | { group: string }; from?: Subject }
  | { p: 'hasCondition'; who: Subject; condition: ConditionName }
  | { p: 'hasFeature'; who: Subject; feature: FeatureId }
  | { p: 'hasTag'; who: Subject; tag: TagId }
  | { p: 'relation'; a: Subject; b: Subject; is: 'self' | 'ally' | 'enemy' | 'neutral' }
  | { p: 'creatureType'; who: Subject; in: string[] }
  | { p: 'size'; who: Subject; cmp: '<=' | '>=' | '=='; size: Size; relativeTo?: Subject }
  | { p: 'hp'; who: Subject; cmp: '<' | '<=' | '>'; value: ValueExpr | { percent: number } }
  | { p: 'distance'; a: Subject; b: Subject; cmp: '<=' | '>'; d: Distance }
  | { p: 'wielding'; who: Subject; hand?: 'main' | 'off' | 'any'; weapon?: WeaponFilter; shield?: boolean }
  | { p: 'armor'; who: Subject; is: 'none' | 'light' | 'medium' | 'heavy' | 'notHeavy' }
  | { p: 'attack'; kind?: 'melee' | 'ranged'; via?: 'weapon' | 'spell' | 'unarmed' }
  | { p: 'outcome'; is: 'hit' | 'miss' | 'crit' | 'saveFailed' | 'saveSucceeded' }
  | { p: 'rollHad'; mode: 'advantage' | 'disadvantage' }
  | { p: 'damageType'; in: DamageType[] }
  | {
      p: 'action';
      tag?: string;
      id?: ActionId;
      isSpell?: boolean;
      spentSlot?: boolean;
      spellLevelMin?: number;
      spellSchool?: string;
    }
  | { p: 'resource'; who: Subject; res: ResourceId; atLeast: number; level?: number }
  | { p: 'canReact' | 'canSee' | 'inCombat' | 'isOwnTurn'; who: Subject; target?: Subject }
  | { p: 'isConcentrating'; who: Subject; schools?: string[]; actions?: ActionId[] }
  | { p: 'inHazard'; who: Subject; hazard?: HazardId | { layer: 'ground' | 'cloud' }; sightOnly?: boolean }
  | { p: 'allyAdjacentTo'; who: Subject; within: Distance; excludeIncapacitated: boolean };

/** Причина отказа; `code` → loc-ключ `rules.reason.<code>`. */
export interface Reason {
  code: string;
  who?: Subject;
  params?: Record<string, string | number>;
}

export interface CondResult {
  ok: boolean;
  reasons: Reason[];
}

/** Именованное макро-условие (`{ ref }`), без циклов. */
export interface ConditionDef {
  id: ConditionDefId;
  cond: Condition;
}

// ─── §5. Эффекты (закрытый union) ────────────────────────────────────────────

export type Effect =
  | {
      e: 'damage';
      to?: Subject;
      amount: ValueExpr;
      type: DamageType | 'weapon';
      magical?: boolean;
      crit?: 'double' | 'none';
    }
  | {
      e: 'heal';
      spendHitDie?: string;
      to?: Subject;
      amount: ValueExpr;
      /**
       * A6: лечение не поднимает хиты цели выше этого процента её максимума (Preserve Life — 50);
       * если хиты уже выше — не лечит.
       */
      upToPercentOfMax?: number;
    }
  | { e: 'revive'; amount: ValueExpr; to?: Subject }
  | { e: 'tempHp'; to?: Subject; amount: ValueExpr }
  | {
      e: 'applyStatus';
      to?: Subject;
      status: StatusId;
      duration?: DurationSpec;
      level?: number;
      params?: Record<string, string | number | boolean>;
    }
  | { e: 'removeStatus'; from?: Subject; source?: Subject; status: StatusId | { group: string }; count?: number }
  | { e: 'save'; who: Subject; ability: Ability; dc: DcExpr; onFail: Effect[]; onSuccess?: Effect[] }
  | {
      e: 'modifyWindow';
      op: 'interrupt' | 'halveDamage' | 'reduceDamage' | 'addAC' | 'disadvantage';
      amount?: ValueExpr;
      fromResource?: ResourceId;
    }
  | { e: 'adjustRoll'; add?: ValueExpr; setD20?: number; reroll?: 'one' | 'all'; keep?: 'new' | 'best' }
  | {
      e: 'move';
      who: Subject;
      kind: 'push' | 'pull' | 'teleport' | 'shift' | 'jump';
      d: Distance;
      from?: Subject;
      provokes?: boolean;
      onMove?: Effect[];
    }
  | {
      e: 'attack';
      with: 'main' | 'off' | 'unarmed' | ActionId;
      target: Subject | 'chooseWithin';
      within?: Distance;
      noAbilityModToDamage?: boolean;
      /** Добавка к урону этой атаки при попадании (Riposte: + кость превосходства). */
      extraDamage?: ValueExpr;
    }
  /** `legendaryCost` replaces ordinary costs with a single legendary pool debit. */
  | { e: 'useAction'; action: ActionId; free: boolean; target?: Subject; legendaryCost?: number }
  /** (A4) Смерть цели без урона и спасбросков (Exhaustion 6: `levels.onMax`). */
  | { e: 'kill'; who?: Subject }
  /** Time Stop: consecutive turns for the active caster, default 1d4 + 1. */
  | { e: 'extraTurns'; amount?: ValueExpr }
  | { e: 'powerWordKill' }
  | { e: 'powerWordHeal' }
  /** Shared once per cast across recipients in targeting order. */
  | { e: 'massHeal'; pool?: number }
  | { e: 'partyRestoration' }
  /**
   * Встроенные ресурсы хода (без `ResourceDef`, по `CombatState.turn`): `'reaction'` и `'action'`.
   * A6: `{ res: 'action', delta: 1 }` — ещё одно действие в этом ходу (Action Surge); `'reaction'`: −1 тратит реакцию
   * хода, +1 возвращает (A4, только в бою; у существа нет записи ресурса с таким id).
   */
  | { e: 'resource'; who?: Subject; res: ResourceId; delta: ValueExpr; level?: number | 'belowSlot' }
  | {
      e: 'hazard';
      op: 'create';
      hazard: HazardId;
      at: Subject | 'point';
      radius: Distance;
      duration?: DurationSpec;
      shape?: 'circle' | 'cube' | 'line' | 'ring';
      width?: Distance;
      triggerOnCreate?: boolean;
    }
  | {
      e: 'hazard';
      op: 'move';
      hazard: HazardId;
      maxDistance?: Distance;
      triggerOnEnter?: boolean;
    }
  | {
      e: 'hazard';
      op: 'transform';
      reaction: 'ignite' | 'douse' | 'freeze' | 'melt' | 'electrify' | 'clear';
      radius: Distance;
    }
  | { e: 'summon'; creature: CreatureTemplateId; count?: ValueExpr; duration?: DurationSpec; controlledBy: Subject }
  | { e: 'grantAction'; to?: Subject; action: ActionId; until: DurationSpec; uses?: number }
  | { e: 'endConcentration'; who?: Subject }
  | { e: 'setFlag'; flag: FlagId; value: boolean | number | string }
  | { e: 'if'; cond: Condition; then: Effect[]; else?: Effect[] }
  | { e: 'chance'; percent: number; then: Effect[] };

// ─── §6. Действия ────────────────────────────────────────────────────────────

export type ActionTag = 'attack' | 'weapon' | 'spell' | 'cantrip' | 'item' | 'movement' | 'harmful';

/** Вид атаки действия; он же — спецификация атаки в запросах (`AttackSpec`). */
export type AttackKind = 'meleeWeapon' | 'rangedWeapon' | 'meleeSpell' | 'rangedSpell' | 'unarmed';

export type ActionResolution =
  | { kind: 'attack'; attack: AttackKind; critMin?: number; critDiceMultiplier?: number }
  /** `orAbility` — цель может спасаться и этой характеристикой (берётся лучшая): Grapple/Shove 2024 — Сил или Лов. */
  | { kind: 'save'; ability: Ability; dc: DcExpr; orAbility?: Ability }
  | { kind: 'check'; vs: { who: Subject; ability: Ability; skill?: string } }
  /** Проверка характеристики действующего против Сл (Hide — Лов (Скрытность) Сл 15): итог → `onCheckSuccess`/`onCheckFail`. */
  | { kind: 'abilityCheck'; ability: Ability; skill?: string; dc: DcExpr }
  | { kind: 'auto' };

/**
 * Исходы действия. Конвейер (документ 11 §8): `once` — один раз на действие до целей (роли `self` = действующий,
 * `ctx.point` — выбранная точка или центр области: поверхность Grease, телепорт Misty Step); остальные — для каждой
 * цели (`always` — независимо от броска; при `targeting: self` единственная цель — сам действующий).
 */
export interface ActionOutcomes {
  once?: Effect[];
  always?: Effect[];
  onHit?: Effect[];
  onCrit?: Effect[];
  onMiss?: Effect[];
  onSaveFail?: Effect[];
  onSaveSuccess?: Effect[] | 'half';
  /** Исход проверки (`resolution.kind: 'check' | 'abilityCheck'`). */
  onCheckSuccess?: Effect[];
  onCheckFail?: Effect[];
}

export interface SpellInfo {
  /** Class IDs whose spell lists include this spell. */
  lists?: string[];
  level: number;
  school: string;
  components: ('V' | 'S' | 'M')[];
  materialCostGp?: number;
  materialConsumed?: boolean;
  ritual?: boolean;
  concentration?: boolean;
  duration: DurationSpec;
  /** `damageDice` — кости основного эффекта заклинания: урон или лечение (Cure Wounds, Healing Word — +2d8 / +2d4). */
  upcast?: { perSlotAbove: Partial<Record<'damageDice' | 'targets' | 'duration' | 'radius', string | number>> };
  cantripScaling?: { at: [5, 11, 17]; damageDice?: string; targets?: number };
}

export type ActionLimit =
  { per: 'turn' | 'round' | 'shortRest' | 'longRest' | 'combat'; count: number } | { recharge: [number, number] };

export interface ActionDef extends Provenance {
  /** Runtime maneuver payment, determined when declaring the action. */
  relentless?: 'hit' | 'use';
  /** Optional Stage 2 activation; ordinary costs, limits, statuses and auras remain declarative. */
  apex?:
    | 'dimensionalTravel'
    | 'speedDisengage'
    | 'nightSpirit'
    | 'recovery'
    | 'natureMagician'
    | 'paladinAvatar'
    | 'greaterDivineIntervention'
    | 'metamagic';
  id: ActionId;
  name: LocKey;
  description: LocKey;
  icon?: string;
  /** Максимум 2 уровня (линтер контента). */
  extends?: ActionId;
  tags: ActionTag[];
  economy: 'action' | 'bonus' | 'reaction' | 'free' | { movement: Distance };
  costs?: { res: ResourceId; amount: number; level?: number | 'chosenSlot' }[];
  /** Доступность (+ объяснение в UI). */
  requires?: Condition;
  targeting: ActionTargeting;
  resolution: ActionResolution;
  outcomes: ActionOutcomes;
  spell?: SpellInfo;
  variants?: { id: string; name: LocKey; patch: Partial<ActionDef> }[];
  limits?: ActionLimit;
  descriptionParams?: Record<string, ValueExpr | DurationSpec | Distance>;
  presentation?: { anim?: string; vfx?: string; sfx?: string };
}

export type AoeShape = 'sphere' | 'cube' | 'cone' | 'line' | 'cylinder' | 'emanation';

export type Targeting =
  | { type: 'self' }
  | {
      type: 'creature';
      targetLife?: 'dead' | 'alive';
      range: Distance | 'touch' | 'reach';
      count?: ValueExpr;
      filter?: Condition;
      distinct?: boolean;
    }
  | { type: 'point'; range: Distance }
  | {
      type: 'area';
      shape: AoeShape;
      size: Distance;
      width?: Distance;
      origin: 'self' | 'point';
      /** One union of up to this many point-centered areas, not separate casts. */
      maxPoints?: number;
      range?: Distance;
      filter?: Condition;
    };

/** Effective actions can require a minimum number of centers in addition to the pack's maximum. */
export type ActionTargeting =
  Exclude<Targeting, { type: 'area' }> | (Extract<Targeting, { type: 'area' }> & { minPoints?: number });

// ─── §7. Статусы и модификаторы ──────────────────────────────────────────────

export type DurationSpec =
  | { rounds: number }
  | { until: 'startOfTurn' | 'endOfTurn'; whose: Subject; which: 'current' | 'next' }
  | { minutes: number }
  | { hours: number }
  | 'instant'
  | 'permanent'
  | 'concentration'
  | { untilRest: 'short' | 'long' };

/**
 * Окончание статуса. `event` — по событию; `as` (A4) — роль носителя в событии: `'actor'` — он действует
 * (Sapped, Hidden: его собственный бросок атаки), `'target'` — действуют на него (Vexed, Guided, Distracted:
 * бросок атаки по нему); нет — любая роль. `saveAt` — спасбросок в начале или конце хода носителя.
 */
export type StatusEndsOn =
  | { event: EventType; as?: 'actor' | 'target'; if?: Condition }
  | { saveAt: 'endOfTurn' | 'startOfTurn'; ability: Ability; dc: DcExpr; onFail?: Effect[] };

/** First-class Aura / Emanation definition shared by `FeatureDef` and `StatusDef`. */
export interface AuraDef {
  /** Deduplication key for non-stacking auras (defaults to parent feature/status id). */
  id?: string;
  radius: Distance;
  affects: 'allies' | 'enemies' | 'all';
  /** Defaults to `true` for `'allies'` / `'all'`, `false` for `'enemies'`. */
  includeSelf?: boolean;
  /** Defaults to `true`: inactive while source is dead, downed, or incapacitated. */
  requiresConscious?: boolean;
  /** Optional extra recipient filter (`self` = `target` = recipient, `source` = aura bearer). */
  when?: Condition;
  /** Dynamic modifiers projected onto every matching creature inside `radius`. */
  modifiers?: Modifier[];
  /** Effects triggered when a matching creature enters the aura (or the aura moves onto it). */
  onEnter?: Effect[];
  /** Effects triggered when a matching creature starts its turn inside the aura. */
  onTurnStart?: Effect[];
  /** Effects triggered when a matching creature ends its turn inside the aura. */
  onTurnEnd?: Effect[];
  /** When `true`, `onEnter` and `onTurnEnd` trigger at most once per turn per source/victim pair. */
  oncePerTurn?: boolean;
}

export interface StatusDef extends Provenance {
  id: StatusId;
  name: LocKey;
  description: LocKey;
  icon?: string;
  /** 'condition', 'poison', 'charm', 'magical'… */
  groups?: string[];
  /** Paralyzed → ['incapacitated']: модификаторы подразумеваемых состояний тоже действуют. */
  implies?: ConditionName[];
  modifiers?: Modifier[];
  /** onApply / onTurnStart / onTurnEnd / onRemove / onEvent. */
  triggers?: Trigger[];
  endsOn?: StatusEndsOn[];
  stacking?: {
    key?: string;
    policy: 'replace' | 'refresh' | 'ignore' | 'stackDuration' | 'stackInstances';
    priority?: number;
  };
  /** Exhaustion. */
  levels?: { max: number; onMax?: Effect[] };
  /** First-class dynamic auras / emanations projected while this status is active. */
  auras?: AuraDef[];
  /** When `true`, natural expiry permanently banishes extraplanar creatures (`c.fled = true`). */
  permanentBanish?: boolean;
  visibility?: { portrait?: boolean; log?: boolean; overhead?: boolean };
}

export type RollSelector =
  | { roll: 'attack'; side: 'by' | 'against'; attack?: 'melee' | 'ranged' | 'weapon' | 'spell' }
  | { roll: 'save'; ability?: Ability | 'all' }
  | { roll: 'check'; ability?: Ability | 'all'; skill?: string }
  /** Все d20-тесты: атаки, спасброски, проверки (Exhaustion). */
  | { roll: 'd20Test' }
  | { roll: 'initiative' }
  | { roll: 'deathSave' }
  | { roll: 'concentration' };

export type ModifierBody =
  | { m: 'rollMode'; on: RollSelector; mode: 'advantage' | 'disadvantage' }
  | { m: 'rollBonus'; on: RollSelector; value: ValueExpr }
  | { m: 'minRoll'; on: RollSelector; min: number; requiresProficiency?: boolean }
  | { m: 'autoResult'; on: RollSelector; result: 'fail' | 'success' }
  | { m: 'critOnHit'; against: 'self'; within: Distance }
  | { m: 'critRange'; min: number }
  | { m: 'ac'; add?: ValueExpr; formula?: { base: number; abilities: Ability[]; maxDex?: number } }
  | { m: 'resistance'; types: DamageType[] | 'all'; level: 'resist' | 'immune' | 'vulnerable' }
  | { m: 'conditionImmunity'; conditions: (ConditionName | StatusId | { group: string })[] }
  | { m: 'speed'; add?: Distance; multiply?: number; set?: Distance | 0 }
  | { m: 'movementCost'; multiply: number }
  | { m: 'resourceMax'; res: ResourceId; add: ValueExpr; level?: number }
  | { m: 'block'; what: 'actions' | 'reactions' | 'bonusActions' | 'movement' | 'speech' | 'spellcasting' }
  | { m: 'proficiency'; in: string[] }
  | { m: 'expertise'; in: string[] }
  | { m: 'ability'; ability: Ability; add?: number; setMin?: number; max?: number; set?: number }
  | { m: 'hpMax'; add: ValueExpr }
  | {
      m: 'damageBonus';
      on: { attack?: 'melee' | 'ranged' | 'weapon' | 'spell' };
      value: ValueExpr;
      type?: DamageType;
      oncePerCast?: boolean;
    }
  | { m: 'grant'; actions?: ActionId[]; reactions?: ReactionId[]; features?: FeatureId[] }
  | { m: 'sense'; sense: 'darkvision' | 'blindsight' | 'tremorsense' | 'truesight'; range: Distance }
  | { m: 'tag'; tags: TagId[] };

/**
 * Модификатор — декларативен и действует, пока жив источник (статус, фича, надетый предмет).
 * `when` — условие применимости. `perLevel` (наше расширение) — числовое значение
 * (`rollBonus.value`, `speed.add`, `ac.add`, `damageBonus.value`, `hpMax.add`) умножается на уровень статуса.
 */
export type Modifier = { when?: Condition; perLevel?: boolean } & ModifierBody;

/** Вид модификатора (`'rollMode' | 'rollBonus' | …`). */
export type ModifierKind = ModifierBody['m'];

// ─── §8. Фичи, триггеры, реакции ────────────────────────────────────────────

export type EventType =
  | 'turnStart'
  | 'turnEnd'
  | 'roundStart'
  | 'combatStart'
  | 'combatEnd'
  | 'restShort'
  | 'restLong'
  | 'actionDeclared'
  | 'actionResolved'
  | 'attackRolled'
  | 'attackHit'
  | 'attackMissed'
  | 'saveRolled'
  /** (A4) Брошена проверка характеристики (`as: 'actor'` — бросающий): Help `assisted` кончается на ней. */
  | 'checkRolled'
  | 'damageDealt'
  | 'damageTaken'
  | 'healed'
  | 'statusApplied'
  | 'statusRemoved'
  | 'moved'
  | 'leftReach'
  | 'enteredReach'
  | 'enteredHazard'
  | 'reducedToZero'
  | 'died';

export interface TriggerLimit {
  per: 'attack' | 'turn' | 'round' | 'shortRest' | 'longRest' | 'combat';
  count: number;
}

export interface Trigger {
  on: EventType;
  /** Роль владельца в событии (вместо OnDamage/OnDamaged). */
  as?: 'actor' | 'target' | 'observer';
  if?: Condition;
  do: Effect[];
  limit?: TriggerLimit;
  cost?: { res: ResourceId; amount: number }[];
}

export type FeatureOrigin = 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'item' | 'status' | 'monster';

export interface FeatureDef extends Provenance {
  id: FeatureId;
  name: LocKey;
  description: LocKey;
  /** В документе 11 — `source`; переименовано, т.к. `source` занят происхождением записи (контракты §9.1). */
  origin: FeatureOrigin;
  category?: 'origin' | 'general' | 'fightingStyle' | 'epicBoon';
  minLevel?: number;
  abilityOptions?: Ability[];
  modifiers?: Modifier[];
  triggers?: Trigger[];
  /** First-class dynamic aura projected by this feature (e.g. Paladin Aura of Protection). */
  aura?: AuraDef;
  /** Multiple dynamic auras projected by this feature. */
  auras?: AuraDef[];
  grants?: { actions?: ActionId[]; reactions?: ReactionId[]; resources?: { res: ResourceId; max: ValueExpr }[] };
  /** Great Weapon Master: модификаторы с `when: {toggle}`. */
  toggle?: { defaultOn: boolean; group?: string };
  hidden?: boolean;
}

export type PipelineWindow =
  | 'turnStart'
  | 'beforeAction'
  | 'beforeAttack'
  | 'afterRoll'
  | 'onHit'
  | 'beforeDamage'
  | 'afterDamage'
  | 'leftReach'
  | 'enteredReach'
  | 'reducedToZero';

export type ReactionPolicy = 'ask' | 'auto' | 'off';

export interface ReactionDef extends Provenance {
  minSlotLevel?: number;
  id: ReactionId;
  name: LocKey;
  description?: LocKey;
  icon?: string;
  window: PipelineWindow;
  scope: 'self' | { observerWithin: Distance; canSee?: boolean };
  if: Condition;
  /** 'reaction' — просто ресурс. */
  cost: { res: ResourceId; amount: number; level?: number | 'chosenSlot' }[];
  /** Значение по умолчанию; игрок переопределяет на персонажа (`Creature.reactionPolicy`). */
  prompt: ReactionPolicy;
  /** Не спрашивать, если реакция ничего не меняет. */
  usefulness?: 'changesOutcome' | 'always';
  do: Effect[];
  limit?: TriggerLimit;
}

// ─── §9. Ресурсы и прогрессия ────────────────────────────────────────────────

export type RechargeSpec =
  'turn' | 'shortRest' | 'longRest' | 'never' | { dawn: true } | { roll: string; on: number[] };

export interface ResourceDef extends Provenance {
  id: ResourceId;
  name: LocKey;
  description?: LocKey;
  /** Из класса или уровня; может быть 0. */
  max: ValueExpr;
  recharge: RechargeSpec;
  shortRestRestore?: number;
  /** Ячейки 1–9. */
  levels?: number;
  /** d6 → d8 → d10 → d12 (Bardic Inspiration, кости превосходства). */
  die?: string | { table: ScaleTableId };
  scope?: 'character' | 'party';
  ui?: { panel: boolean; hidden?: boolean };
}

export type Grant =
  { feature: FeatureId } | { resource: ResourceId; max: ValueExpr } | { action: ActionId } | { modifier: Modifier };

export type Choice =
  | { c: 'mysticArcanum'; circle: 6 | 7 | 8 | 9; from: 'warlockSpells' }
  | { c: 'spellMastery' | 'signatureSpells'; from?: 'wizardSpells' }
  | { c: 'feature'; from: ListId; count: number; id: string; replaceOn?: 'levelUp' | 'longRest' }
  | { c: 'spells'; from: ListId; count: number; maxLevel?: number; prepared?: boolean }
  | { c: 'skills' | 'expertise'; from: ListId; count: number }
  | { c: 'abilityScoreImprovement' }
  | { c: 'subclass' }
  | { c: 'weaponMastery'; count: ValueExpr; kinds: WeaponFilter; swapOn: 'longRest' };

export interface ClassLevel {
  level: number;
  grants?: Grant[];
  choices?: Choice[];
}

export interface ClassProficiencies {
  armor: string[];
  weapons: string[];
  tools?: string[];
  skills: { choose: number; from: ListId };
}

export interface ClassDef extends Provenance {
  id: string;
  name: LocKey;
  description: LocKey;
  hitDie: 6 | 8 | 10 | 12;
  primary: Ability[];
  saves: [Ability, Ability];
  proficiencies: ClassProficiencies;
  spellcasting?: {
    ability: Ability;
    progression: 'full' | 'half' | 'third' | 'pact';
    prepared: 'list' | 'book' | 'known';
  };
  /** 2024: у всех классов. */
  subclassLevel: 3;
  /** 1..20 */
  levels: ClassLevel[];
  multiclass?: { requires: Condition; proficiencies: Partial<ClassProficiencies> };
}

/** Подкласс (в документе 11 не расписан): прогрессия поверх класса `classId`. */
export interface SubclassDef extends Provenance {
  id: string;
  classId: string;
  name: LocKey;
  description: LocKey;
  spellcasting?: ClassDef['spellcasting'];
  levels: ClassLevel[];
}

export interface BackgroundDef extends Provenance {
  id: string;
  name: LocKey;
  abilities: [Ability, Ability, Ability];
  originFeat: FeatureId;
  skills: [string, string];
  tool: string;
  equipment: { packages: ListId[]; orGold: number };
}

export interface SpeciesDef extends Provenance {
  id: string;
  name: LocKey;
  size: Size[];
  speed: Distance;
  traits: FeatureId[];
  lineage?: { from: ListId };
}

/** Таблица по уровням 1–20 (аналог LevelMapValues): ступени `at` → `value`. */
export interface ScaleTable {
  id: ScaleTableId;
  points: { at: number; value: number | string }[];
}

export interface ListDef {
  id: ListId;
  items: string[];
}

// ─── Предметы ────────────────────────────────────────────────────────────────

export type ItemKind =
  'weapon' | 'armor' | 'shield' | 'gear' | 'tool' | 'consumable' | 'ammo' | 'focus' | 'key' | 'treasure' | 'wondrous';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'veryRare' | 'legendary' | 'artifact';

export interface WeaponInfo {
  /** Вид оружия ('longsword') — для владения и выбора мастерства. */
  kind: string;
  category: 'simple' | 'martial';
  range: 'melee' | 'ranged';
  /** Кость урона: '1d8'. */
  damage: string;
  damageType: DamageType;
  properties: WeaponProperty[];
  /** Урон двумя руками (Versatile). */
  versatile?: string;
  /** Дальнобойное и метательное: нормальная и максимальная дистанция. */
  rangeNormal?: Distance;
  rangeLong?: Distance;
  ammo?: 'arrow' | 'bolt' | 'bullet' | 'needle';
  mastery: WeaponMastery;
}

export interface ArmorInfo {
  category: 'light' | 'medium' | 'heavy';
  /** Базовый КД доспеха. */
  base: number;
  /** Предел бонуса Ловкости; по умолчанию: лёгкий — нет предела, средний — 2, тяжёлый — 0. */
  maxDex?: number;
  /** Требование Силы; ниже — скорость −10 фт. */
  strReq?: number;
  stealthDisadvantage?: boolean;
}

export interface ItemDef extends Provenance {
  id: ItemDefId;
  name: LocKey;
  description: LocKey;
  icon?: string;
  kind: ItemKind;
  /** Слоты, в которые предмет можно надеть. Нет — не надевается. */
  slots?: EquipSlot[];
  rarity?: Rarity;
  weightLb?: number;
  costCp?: number;
  /** Денежная добыча, зачисляемая в общую казну при получении. */
  currencyCp?: number;
  weapon?: WeaponInfo;
  armor?: ArmorInfo;
  /** Щит: прибавка к КД. */
  shield?: { bonus: number };
  /** Действуют, пока предмет надет. */
  modifiers?: Modifier[];
  /** Использование (зелье, свиток): основное действие, дополнительные действия (бросок зелья) и расход предмета. */
  use?: { action: ActionId; altActions?: ActionId[]; consume?: boolean };
  charges?: { max: number; recharge?: RechargeSpec };
  /** Ключ: какие объекты открывает без проверки. */
  key?: { props: PropId[] };
  attunement?: boolean;
}

// ─── Шаблоны существ ─────────────────────────────────────────────────────────

export interface CreatureTemplate extends Provenance {
  id: CreatureTemplateId;
  name: LocKey;
  description?: LocKey;
  kind: 'character' | 'monster' | 'npc';
  size: Size;
  /** 'humanoid', 'undead', 'beast'… */
  creatureType: string;
  abilities: Record<Ability, number>;
  /** Базовая скорость ходьбы. */
  speed: Distance;
  classes?: Creature['classes'];
  /** Вид (`SpeciesDef.id`) и предыстория (`BackgroundDef.id`) персонажа — для листа персонажа и повышения уровня. */
  species?: string;
  background?: string;
  /** Выбор `weaponMastery`: виды оружия (`WeaponInfo.kind`), мастерство которых доступно существу. */
  weaponMasteries?: string[];
  /** Показатель опасности монстра (1/8 = 0.125); задаёт бонус мастерства существ без классов. */
  cr?: number;
  xp?: number;
  /**
   * КД из стат-блока (естественная броня монстра). База КД, если на существе нет доспеха в слоте `body`;
   * щит и прибавки `ac.add` идут сверху, поэтому значение — без надетого щита. `note` — «(кожаный доспех)».
   */
  ac?: { value: number; note?: LocKey };
  /** Максимум хитов; `dice` — формула из стат-блока (для отображения). */
  hp: { max: number; dice?: string };
  immunities?: DamageType[];
  conditionImmunities?: StatusId[];
  proficiencies: Creature['proficiencies'];
  /** Resilient save already materialized in proficiencies.saves (otherwise the feature defaults to CON). */
  resilientAbility?: Ability;
  telekineticAbility?: Ability;
  spellbook?: (ActionId | ReactionId)[];
  mysticArcanum?: Partial<Record<6 | 7 | 8 | 9, ActionId>>;
  spellMastery?: Record<1 | 2, ActionId>;
  signatureSpells?: (ActionId | ReactionId)[];
  epicBoonIds?: FeatureId[];
  energyResistances?: DamageType[];
  irresistibleAbility?: 'str' | 'dex';
  preparedSpells?: (ActionId | ReactionId)[];
  features?: FeatureId[];
  actions?: ActionId[];
  reactions?: ReactionId[];
  resources?: Creature['resources'];
  equipment?: Partial<Record<EquipSlot, ItemDefId>>;
  inventory?: ItemDefId[];
  /** Заклинательство монстра без класса. */
  spellcasting?: { ability: Ability };
  senses?: { sense: 'darkvision' | 'blindsight' | 'tremorsense' | 'truesight'; range: Distance }[];
  /** Spellcasting summon scaling (D&D 2024 Summon Aberration/Construct/Elemental/Fey/Undead/Beast). */
  summonScaling?: {
    baseSlotLevel: number;
    hpPerSlotAbove?: number;
    acPerSlotAbove?: number;
    multiattackHalfSlotLevel?: boolean;
  };
  tags?: TagId[];
  modelKey: string;
  portrait?: string;
}

// ─── Поверхности и облака ────────────────────────────────────────────────────

export type HazardReaction = 'ignite' | 'douse' | 'freeze' | 'melt' | 'electrify' | 'clear';

export interface HazardDef extends Provenance {
  blocksSight?: boolean;
  blocksMovement?: boolean;
  blocksProjectiles?: boolean;
  /** Magical darkness (can be dispelled by Daylight / Radiance of the Dawn and pierced by Devil's Sight). */
  magicalDarkness?: boolean;
  /** When `true`, onEnter/onTurnStart/onTurnEnd fire at most once per turn per creature. */
  oncePerTurn?: boolean;
  id: HazardId;
  name: LocKey;
  description: LocKey;
  layer: 'ground' | 'cloud';
  difficultTerrain?: boolean;
  onEnter?: Effect[];
  onTurnStart?: Effect[];
  onTurnEnd?: Effect[];
  /** Storm of Vengeance: one stage per subsequent caster turn, applied to all creatures still inside. */
  ownerTurnStages?: Effect[][];
  /** Действуют на существ внутри. */
  modifiers?: Modifier[];
  /** Во что превращается при реакции (`null` — исчезает). */
  transforms?: Partial<Record<HazardReaction, HazardId | null>>;
  duration?: DurationSpec;
}

// ─── Объекты карты ───────────────────────────────────────────────────────────

/**
 * Вид объекта карты (`MapProp.kind`): имя и описание для тултипов, потолок укрытия (заменит таблицу A3
 * `PROP_COVER`), проходимость открытого, разрушение. LocKey — `content.<pack>.prop.<kind>.name|desc`.
 */
export interface PropDef extends Provenance {
  /** Совпадает с `MapProp.kind`. */
  id: string;
  name: LocKey;
  description: LocKey;
  /** Потолок укрытия объекта с `blocks`; нет — `full` (решает геометрия). */
  cover?: CoverLevel;
  /** Открытый (`state.open`) объект не мешает ходьбе и обзору (ворота, двери). */
  passableWhenOpen?: boolean;
  /**
   * Разрушаемый объект: КД и хиты; `breakOn` — что разрушает сразу (урон огнём, урон не меньше N);
   * `burst` — действие, которое разыгрывается в точке объекта при разрушении (без действующего существа);
   * поверхность после разрушения — `MapProp.hazardOnBreak`.
   */
  breakable?: {
    ac: number;
    hp: number;
    breakOn?: { damageTypes?: DamageType[]; minDamage?: number };
    burst?: ActionId;
  };
}

// ─── Диалоги и сюжет (контракты §9.3) ───────────────────────────────────────

export type StoryEffect =
  | { e: 'setFlag'; flag: FlagId; value: boolean | number | string }
  | { e: 'giveItem'; item: ItemDefId; to?: 'actor' | 'leader'; count?: number }
  | { e: 'startCombat'; encounter: string; ambush?: boolean }
  | { e: 'removeEntity'; entity: string }
  | { e: 'spawn'; entity: string }
  | { e: 'despawn'; entity: string }
  | { e: 'heal'; amount: number; to?: 'actor' | 'leader' }
  | { e: 'applyStatus'; status: StatusId; duration?: DurationSpec; to?: 'actor' | 'leader' }
  | { e: 'xp'; amount: number }
  | { e: 'endScene'; outcome: string };

export interface DialogueOption {
  id: string;
  text: LocKey;
  next: string;
  /** Показывать вариант, только если условие истинно. */
  if?: Condition;
}

/** Узел диалога. `speaker` — spawnId говорящего NPC или 'narrator'. */
export type DialogueNode =
  | { kind: 'line'; speaker: string; text: LocKey; next: string }
  | { kind: 'choice'; speaker?: string; text?: LocKey; options: DialogueOption[] }
  | {
      kind: 'check';
      ability: Ability;
      skill?: string;
      dc: DcExpr;
      /** Кто бросает: участник разговора (по умолчанию) или лидер отряда. */
      who?: 'actor' | 'leader' | 'bestParty';
      onSuccess: string;
      onFail: string;
    }
  | { kind: 'effect'; effects: StoryEffect[]; next: string }
  | { kind: 'end'; effects?: StoryEffect[] };

export interface DialogueDef extends Provenance {
  id: string;
  /** При разговоре выбирается первый диалог, для которого у отряда есть нужный предмет. */
  requiresPartyItem?: ItemDefId;
  start: string;
  /** Узлы по id. */
  nodes: Record<string, DialogueNode>;
}

// ─── Сценарий, домашние правила, бандл ──────────────────────────────────────

/** Домашние правила (спецификация §5). Значения по умолчанию — `DEFAULT_HOUSE_RULES`. */
export interface HouseRules {
  highGroundAdvantage: boolean;
  bonusActionPotions: boolean;
  shoveAsBonusAction: boolean;
  jumpAsBonusAction: boolean;
  helpRevivesDowned: boolean;
  karmicDice: boolean;
  nat20AutoSuccessChecks: boolean;
}

/**
 * Описание домашнего правила (пак `homerules-bg3style`): имя и описание для меню настроек, значение в кампании
 * по умолчанию и подмены действий — при включённом флаге действие `with` заменяет `replace` у всех существ.
 */
export interface HouseRuleDef extends Provenance {
  id: keyof HouseRules;
  name: LocKey;
  description: LocKey;
  default: boolean;
  swaps?: { replace: ActionId; with: ActionId }[];
}

export interface ScenarioDef {
  id: string;
  mapId: string;
  party: { templateId: string; spawnId: string; controller: PlayerId | 'ai' }[];
  npcs: { templateId: string; spawnId: string; faction: 'party' | 'hostile' | 'neutral' }[];
  encounters: Record<
    string,
    {
      spawnIds: string[];
      ambushSpawnIds?: string[];
      field?: EncounterFieldOptions;
      afterVictory?: { dialogue: string; camp?: string };
    }
  >;
  dialogues: string[];
  startDialogue?: string;
  /** Зоны-триггеры карты (`MapZone kind: 'trigger'`): вход персонажа отряда запускает диалог (один раз при `once`). */
  zoneTriggers?: { zone: string; dialogue: string; once?: boolean; effects?: StoryEffect[] }[];
  houseRules?: Partial<HouseRules>;
}

/** Скомпилированный контент: записи по id. Собирает `@luprodo/content` (`loadBundle`). */
export interface ContentBundle {
  actions: Record<string, ActionDef>;
  statuses: Record<string, StatusDef>;
  features: Record<string, FeatureDef>;
  reactions: Record<string, ReactionDef>;
  resources: Record<string, ResourceDef>;
  classes: Record<string, ClassDef>;
  subclasses: Record<string, SubclassDef>;
  backgrounds: Record<string, BackgroundDef>;
  species: Record<string, SpeciesDef>;
  items: Record<string, ItemDef>;
  /** Шаблоны существ (отряд, NPC, монстры). */
  creatures: Record<string, CreatureTemplate>;
  hazards: Record<string, HazardDef>;
  scaleTables: Record<string, ScaleTable>;
  lists: Record<string, ListDef>;
  conditionDefs: Record<string, ConditionDef>;
  dialogues: Record<string, DialogueDef>;
  maps: Record<string, MapDef>;
  scenarios: Record<string, ScenarioDef>;
  /** Домашние правила по флагу (`loadBundle` заполняет всегда; в рукописных фикстурах может отсутствовать). */
  houseRules?: Record<string, HouseRuleDef>;
  /** Виды объектов карты по `MapProp.kind` (`loadBundle` заполняет всегда). */
  props?: Record<string, PropDef>;
  loc: { ru: Record<string, string>; en: Record<string, string> };
}
