/**
 * Состояние игры (контракты §3) — чистый сериализуемый JSON.
 * Производные значения (КД, бонус атаки, скорость, Сл заклинаний) не хранятся: их считают `queries`.
 */
import type { HouseRules, PipelineWindow, ReactionPolicy } from './content';
import type {
  Ability,
  ActionId,
  DamageType,
  EntityId,
  FeatureId,
  HazardId,
  ItemDefId,
  JsonValue,
  LocKeyOrText,
  PlayerId,
  PropId,
  ReactionId,
  ResourceId,
  Size,
  StatusId,
  Vec3,
} from './core';
import type { FieldState } from './encounterField';
import type { RollBreakdown } from './events';

/** Состояние sfc32: сид и четыре u32. RNG-функции мутируют его — вызывать только на черновике состояния. */
export interface RngState {
  seed: string;
  s: [number, number, number, number];
  /**
   * (A4) Только в пробной копии состояния (полезность реакции): каждая кость выпадает максимумом или минимумом,
   * генератор не трогается. В настоящем состоянии и сохранениях не бывает.
   */
  bias?: 'max' | 'min';
}

export interface GameState {
  version: 1;
  rng: RngState;
  /** Номер последнего события. */
  seq: number;
  mode: 'exploration' | 'combat' | 'dialogue' | 'ended';
  houseRules: HouseRules;
  mapId: string;
  scenarioId?: string;
  /** Последняя траектория исследования до остановки или следующей команды перемещения. */
  paths?: Record<EntityId, Vec3[]>;
  /** Места выпадения предметов (propId → позиция; содержимое в props). */
  pickups?: Record<PropId, Vec3>;
  nextItemId?: number;
  /** Двери, сундуки, бочки. */
  props: Record<PropId, PropState>;
  /** Поверхности и облака. */
  hazards: HazardInstance[];
  entities: Record<EntityId, Creature>;
  /** `groups` — сцепки. */
  party: { members: EntityId[]; leader: EntityId; groups: EntityId[][]; gold?: number };
  combat?: CombatState;
  dialogue?: DialogueState;
  /** Ожидание решения игрока по реакции. */
  pendingReaction?: ReactionPrompt;
  items: Record<string, ItemInstance>;
  flags: Record<string, boolean | number | string>;
  xp: number;
}

export type EquipSlot =
  'head' | 'cloak' | 'body' | 'hands' | 'feet' | 'neck' | 'ring1' | 'ring2' | 'mainHand' | 'offHand' | 'ranged';

export type LifeState = 'alive' | 'downed' | 'stable' | 'dead';

export interface Creature {
  id: EntityId;
  templateId: string;
  species?: string;
  background?: string;
  weaponMasteries?: string[];
  resilientAbility?: Ability;
  telekineticAbility?: Ability;
  spellbook?: (ActionId | ReactionId)[];
  mysticArcanum?: Partial<Record<6 | 7 | 8 | 9, ActionId>>;
  spellMastery?: Record<1 | 2, ActionId>;
  signatureSpells?: (ActionId | ReactionId)[];
  epicBoonIds?: FeatureId[];
  energyResistances?: DamageType[];
  irresistibleAbility?: 'str' | 'dex';
  wishStress?: { backlash: boolean; strengthDays: number };
  wishLost?: boolean;
  divineInterventionCooldown?: number;
  preparedSpells?: (ActionId | ReactionId)[];
  fled?: boolean;
  name: LocKeyOrText;
  faction: 'party' | 'hostile' | 'neutral';
  controller: PlayerId | 'ai';
  pos: Vec3;
  /** Радианы вокруг Y, 0 = +Z. */
  facing: number;
  size: Size;
  abilities: Record<Ability, number>;
  classes: { classId: string; subclassId?: string; level: number; hitDiceSpent?: number }[];
  hp: { current: number; max: number; temp: number };
  /** Ячейки заклинаний: `byLevel` (индекс 0 — 1-й круг). */
  resources: Record<
    ResourceId,
    { current: number; max: number; byLevel?: number[]; byLevelMax?: number[]; createdSlots?: number[] }
  >;
  statuses: StatusInstance[];
  features: FeatureId[];
  actions: ActionId[];
  reactions: ReactionId[];
  /** `skills`: 1 — владение, 2 — компетентность. `weapons`: 'simple' | 'martial' | вид оружия. `armor`: 'light' | 'medium' | 'heavy' | 'shield'. */
  proficiencies: { saves: Ability[]; skills: Record<string, 1 | 2>; weapons: string[]; armor: string[] };
  /** Слот → id экземпляра предмета (`GameState.items`). */
  equipment: Partial<Record<EquipSlot, string>>;
  inventory: string[];
  life: { state: LifeState; deadRounds?: number; deathSaves: { s: number; f: number } };
  summon?: {
    ownerId: EntityId;
    sourceAction: ActionId;
    concentrationOf?: EntityId;
    expiresAtRound?: number;
    ephemeral?: boolean;
    slotLevel?: number;
    spellMod?: number;
    proficiency?: number;
    /** Remaining total damage pool before auto-despawn (e.g. Guardian of Faith: 60). */
    damagePool?: number;
  };
  concentration?: {
    actionId: ActionId;
    statusIds: string[];
    slotLevel?: number;
    expiresAtRound?: number;
    point?: Vec3;
    variant?: string;
    transmutedType?: DamageType;
    empoweredUsed?: boolean;
    markedId?: EntityId;
  };
  /** Временные действия от эффекта `grantAction` (A2): истекают по `duration` в `tickStatuses`. */
  grantedActions?: GrantedAction[];
  reactionPolicy: Record<ReactionId, ReactionPolicy>;
  /** Remaining foreseen d20 faces, in the order rolled. */
  portentDice?: number[];
  masteryPolicy?: 'auto' | 'skip' | Partial<Record<'cleave' | 'push' | 'topple' | 'graze', 'auto' | 'skip'>>;
  /**
   * (A4) Счётчики ограничений `limit`/`limits` (действия, триггеры, реакции, мастерство «раз в ход»):
   * ключ `<per>|<id>` → сколько раз использовано. Сбрасываются по `per` (`resetUsage`). Нет — ничего не потрачено.
   */
  usage?: Record<string, number>;
  /** Ключи ассетов; скин сам решает, что показать. */
  portrait?: string;
  modelKey: string;
}

/**
 * Длительность экземпляра статуса в рантайме: `DurationSpec`, где субъекты уже разрешены в `EntityId`.
 * `rounds` — сколько раундов осталось.
 */
export type InstanceDuration =
  | { rounds: number }
  | { until: 'startOfTurn' | 'endOfTurn'; whose: EntityId; which: 'current' | 'next' }
  | { minutes: number }
  | { hours: number }
  | 'permanent'
  | 'concentration'
  | { untilRest: 'short' | 'long' };

/** Действие, выданное эффектом `grantAction` на время (вместо «статуса-открывашки»). */
export interface GrantedAction {
  concentrationOf?: EntityId;
  id: string;
  action: ActionId;
  /** Кто выдал (часы длительности `rounds`, как у статусов). */
  sourceId: EntityId;
  duration: InstanceDuration;
  /** Сколько раз ещё можно использовать; нет — без ограничения. */
  uses?: number;
}

export interface StatusInstance {
  /** Id экземпляра (уникален в состоянии). */
  id: string;
  statusId: StatusId;
  /** Кто наложил. */
  sourceId: EntityId;
  appliedSeq: number;
  duration: InstanceDuration;
  /** Уровень (Exhaustion). */
  level?: number;
  /** Чья концентрация держит статус. */
  concentrationOf?: EntityId;
  /** Параметры экземпляра: Сл побега (Grappled), помеченная цель (Vex) и т.п. */
  params?: Record<string, string | number | boolean>;
}

export interface PropState {
  passableWhenOpen?: boolean;
  active?: boolean;
  open?: boolean;
  locked?: boolean;
  destroyed?: boolean;
  lootIds?: string[];
  /** (A4) Оставшиеся хиты разрушаемого объекта (`PropDef.breakable.hp`); нет — целый. */
  hp?: number;
}

export interface HazardInstance {
  /** Next ownerTurnStages index. */
  stage?: number;
  /** Shadow Arts, not ordinary Darkness cast by the same creature. */
  ownerShadowSight?: boolean;
  spellLevel?: number;
  castFrom?: Vec3;
  slotLevel?: number;
  id: string;
  hazard: HazardId;
  concentrationOf?: EntityId;
  center: Vec3;
  /** Метры (для 'line' — длина стены; для 'circle'/'cube'/'ring' — радиус/полуребро). */
  radius: number;
  /** Форма поверхности (по умолчанию 'circle'; 'web' — 'cube'). */
  shape?: 'circle' | 'cube' | 'line' | 'ring';
  /** Конечная точка линии-стены (для `shape === 'line'`). */
  end?: Vec3;
  /** Полуширина/толщина линии или кольца в метрах (по умолчанию 1.5 м). */
  width?: number;
  ownerId?: EntityId;
  expiresAtRound?: number;
}

export interface ItemInstance {
  id: string;
  defId: ItemDefId;
  charges?: number;
  identified?: boolean;
}

export interface TurnState {
  deviceUsed?: boolean;
  actorId: EntityId;
  movementLeft: number;
  moved?: boolean;
  /** Last uninterrupted straight segment of voluntary movement. */
  chargeFrom?: Vec3;
  /**
   * Сколько действий потрачено. (A4) Ресурс хода `'action'` (Action Surge) вычитает: может стать отрицательным,
   * если лишнее действие получено до основного. Доступно действий: `actionsAllowed` − `actionUsed`.
   */
  actionUsed: number;
  hasteUsed?: boolean;
  /** Доп. действия от Action Surge (D&D 2024: нельзя тратить на действие Магия / заклинания). */
  surgeActionsLeft?: number;
  /** Confusion (бросок 1–8): запрещены любые действия в этом ходу (включая free / Action Surge / Haste). */
  confusedLocked?: boolean;
  bonusUsed: boolean;
  reactionUsed: Record<EntityId, boolean>;
  /**
   * (A4) Сколько атак осталось в уже начатом действии «Атака» (Extra Attack); 0 — действие «Атака» не начато.
   * В начале хода — 0 (`newTurnState`).
   */
  attacksLeft: number;
  spellSlotSpentThisTurn: boolean;
  /** (A4) Экземпляр лёгкого оружия, которым атаковали в действии «Атака» в этот ход (свойство Light). */
  lightAttackItem?: string;
  /** (A4) Дополнительная атака свойства Light в этот ход уже сделана. */
  lightExtraUsed?: boolean;
  /** В этом ходу использовано «Твёрдое прицеливание» (скорость остаётся 0 до конца хода). */
  steadyAimUsed?: boolean;
  /** В текущем действии «Атака» уже заменена одна атака на заговор (War Magic / Valor Bard Extra Attack). */
  cantripAttackUsed?: boolean;
}

export interface CombatState {
  /** Time Stop: remaining starts, excluding the current turn. Zero means the last extra turn is active. */
  extraTurns?: { actorId: EntityId; remaining: number; origin?: Vec3 };
  field?: FieldState;
  encounterId?: string;
  round: number;
  order: { entityId: EntityId; initiative: number; tiebreak: number; thiefReflexesSlot?: boolean }[];
  /** Чей ход. */
  index: number;
  turn: TurnState;
  /** Сохранённые состояния ходов участников текущего непрерывного блока инициативы (BG3 Shared Initiative Group). */
  groupTurns?: Record<EntityId, TurnState>;
  /** Кто из текущего блока инициативы уже завершил свой ход. */
  groupDone?: EntityId[];
}

export interface DialogueState {
  dialogueId: string;
  nodeId: string;
  /** Персонаж отряда, ведущий разговор (он же бросает проверки). */
  actor: EntityId;
  /** Собеседник-NPC. */
  npc?: EntityId;
  /** Последняя проверка (для `useInspiration` — один переброс). */
  lastCheck?: { nodeId: string; roll: RollBreakdown; rerolled: boolean };
}

export interface ReactionPrompt {
  id: string;
  /** Кто реагирует (решает владелец персонажа). */
  who: EntityId;
  reaction: ReactionId;
  window: PipelineWindow | 'beforeRoll' | 'initiative';
  /** Что вызвало окно: для UI («Shield? Атака 17 против КД 14»). */
  trigger: {
    actor?: EntityId;
    target?: EntityId;
    action?: ActionId;
    slotLevel?: number;
    roll?: RollBreakdown;
    rollKind?: RollBreakdown['kind'];
    remainingDice?: number;
    damage?: number;
  };
  /** Варианты (уровни ячеек, приёмы). */
  options?: string[];
  /** Непрозрачное, но сериализуемое продолжение конвейера (A4). */
  resume?: JsonValue;
}
