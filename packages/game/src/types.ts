/**
 * Клиентская игра (`@luprodo/game`, контракты §5, §10): сессия, транспорт, ViewModels, ввод, живые позиции,
 * очередь подачи, отладка. Типы создаёт B0 (MockSession), реализует A7 (`createSession`) — форму не менять без решения
 * главного агента.
 *
 * Тексты: ни одной пользовательской строки — только `UiText` (ключ локализации + параметры). Числа в параметрах —
 * «сырые» (метры, хиты, доли), их форматирует UI по локали (ru: «4,5 м»).
 */
import type {
  Ability,
  ActionId,
  ActionTag,
  AoeShape,
  Command,
  CommandResult,
  CompiledMap,
  ContentBundle,
  CoverLevel,
  Creature,
  DamagePart,
  DamageType,
  EntityId,
  EquipSlot,
  FeatureId,
  GameEvent,
  GameState,
  ItemDefId,
  ItemKind,
  LifeState,
  PlayerId,
  PropId,
  Rarity,
  ReactionId,
  ReactionPolicy,
  Reason,
  RechargeSpec,
  ResourceId,
  RollBreakdown,
  RollKind,
  RollMode,
  RollOutcome,
  Skill,
  StatusId,
  Targeting,
  Vec3,
  WeaponMastery,
} from '@luprodo/rules';

// ─── Контрольные точки (контракты §10) ───────────────────────────────────────

/** Контрольные точки среза в порядке сюжета. Фикстура `exploration.json` — это точка `start`. */
export const CHECKPOINT_IDS = ['start', 'dialogue', 'roll', 'combat', 'aoe', 'inventory', 'end'] as const;
export type CheckpointId = (typeof CHECKPOINT_IDS)[number];

// ─── Текст ───────────────────────────────────────────────────────────────────

/** Параметр текста: число (UI форматирует по локали), строка или вложенный текст (переводится первым). */
export type UiParam = string | number | UiText;

/**
 * Текст для UI. `{ key }` — ключ `ui.* | rules.* | content.<pack>.<kind>.<id>.name|desc | story.*`;
 * `{ text }` — готовая строка из рантайма (имя, введённое игроком). Строки с `rich: true` содержат разметку
 * ключевых слов `[[kind:id]]` / `[[kind:id|подпись]]` — UI разбирает её `parseRichText` в узлы тултипа.
 */
export type UiText = { key: string; params?: Record<string, UiParam>; rich?: boolean } | { text: string };

// ─── Подача событий (контракты §5.4) ─────────────────────────────────────────

/** Приёмник событий для анимации. `Renderer` из render-core расширяет этот интерфейс (решение: без цикла game ↔ render-core). */
export interface PresentationSink {
  sync?(state: GameState): void;
  /** Starts individual combat moves via notifyImpact, rather than all at packet start. */
  readonly stagesMovement?: boolean;
  /** Проиграть пакет событий; Promise — «анимация закончена». */
  present(events: GameEvent[]): Promise<void>;
}

/** Прогресс очереди подачи. `presentedSeq` — последний показанный `seq` (числа урона и полосы HP показываются по нему). */
export interface PresentationProgress {
  impactOrigin?: 'contact' | 'drain' | 'skip' | 'timeout' | 'headless';
  quick?: boolean;
  generation?: number;
  phase: 'start' | 'impact' | 'done' | 'timeout' | 'skipped';
  events: GameEvent[];
  presentedSeq: number;
}

/**
 * Очередь подачи. Сессия ставит в очередь события каждой команды одним пакетом; пакеты проигрываются по одному
 * через подключённый `PresentationSink`. Таймаут пакета — `timeoutPerEventMs × число событий`. Без приёмника
 * события считаются показанными сразу. Ход ИИ и следующий шаг сценария ждут `idle()`.
 */
export interface PresentationQueue {
  readonly fastForwarding?: boolean;
  fastForwardToDecision?(): void;
  /** Подключить приёмник (рендер скина); `null` — отключить (смена стиля): очередь сбрасывается как показанная. */
  attach(sink: PresentationSink | null): void;
  /** Поставить пакет в очередь (сессия делает это сама после `send` и удалённых событий). */
  enqueue(events: GameEvent[]): void;
  /**
   * Сообщить подписчикам (FloatingText, боевые SFX), что подмножество событий достигло момента контакта/удара.
   * Каждое событие доставляется не более раза; неуведомлённые события автоматически досылаются при завершении пакета.
   */
  notifyImpact(events: GameEvent[]): void;
  /** Последний показанный `seq` (или пропущенный по таймауту). */
  readonly presentedSeq: number;
  /** События, ещё не показанные (в порядке `seq`, включая проигрываемый пакет). */
  queued(): readonly GameEvent[];
  isIdle(): boolean;
  /** Разрешается, когда очередь пуста. */
  idle(): Promise<void>;
  /** Пропустить все анимации: очередь считается показанной. */
  flush(): void;
  subscribe(fn: (p: PresentationProgress) => void): () => void;
  /** Таймаут на одно событие, мс (контракты: 4000). */
  readonly timeoutPerEventMs: number;
}

// ─── Транспорт и сессия (контракты §5) ───────────────────────────────────────

export interface Transport {
  readonly playerId?: string;
  submit(cmd: Command): CommandResult;
  /** A snapshot replaces history on reconnect; ordinary batches append to it. */
  onRemoteEvents?(fn: (ev: GameEvent[], state: GameState, reset?: boolean) => void): () => void;
  dispose?(): void;
}

export interface AiHaltedVM {
  actorId: EntityId;
  reason: string;
}

export interface TurnLineSummary {
  hpLost: number;
  partyHp: number;
  slotsSpent: number[];
  concentration: 'kept' | 'lost' | 'started' | 'none';
  position?: Vec3;
  heroPath: Vec3[];
  outcome: 'nextRound' | 'victory' | 'defeat' | 'fled' | 'draw';
}

export interface TurnForkControl {
  readonly available: boolean;
  readonly comparison?: { before: TurnLineSummary; after: TurnLineSummary };
  readonly ghostVisible?: boolean;
  toggleGhost(): void;
  branch(): GameSession | undefined;
  dismiss(): void;
}

export interface GameSession {
  readonly turnFork?: TurnForkControl;
  readonly aiHalted?: AiHaltedVM;
  retryAiStep?(): void;
  getState(): Readonly<GameState>;
  subscribe(fn: (s: GameState) => void): () => void;
  onEvents(fn: (ev: GameEvent[]) => void): () => void;
  /** Через `Transport` (этап 0: LocalTransport). При `ok` состояние уже обновлено, события — в очереди подачи. */
  send(cmd: Command): CommandResult;
  content: ContentBundle;
  map: CompiledMap;
  vm: ViewModels;
  input: InputController;
  presentation: PresentationQueue;
  live: LivePositions;
  debug: DebugApi;
  /** Остановить асинхронный драйвер ИИ и сбросить незавершённую подачу (live-сессия). */
  dispose?(): void;
  /** Включить или приостановить асинхронный драйвер ИИ (например, до готовности рендера). */
  setAutoAi?(enabled: boolean): void;
}

// ─── Живые позиции (контракты §5.3) ──────────────────────────────────────────

export type MoveKind = Extract<GameEvent, { t: 'moved' }>['kind'];

/** Множитель скорости боя для обеих сторон. */
export type NpcSpeedMultiplier = 1 | 1.5 | 2;

/** Поза существа «сейчас»: на пути — интерполяция, иначе `state.entities[id].pos`. */
export interface LivePose {
  pos: Vec3;
  facing: number;
  moving: boolean;
  kind?: MoveKind;
  /** Доля пройденного пути 0..1 (неподвижное — 1). */
  progress: number;
}

/**
 * Интерполяция `moved` по пути со скоростью `speed` (ходьба 4,5 м/с; `teleport` — мгновенно), в любом режиме.
 * Время — мс по часам сессии. `get`/`all` чистые; `tick` — побочные эффекты: завершение движения, `onArrive`,
 * проверка зон-триггеров по живым позициям отряда (→ команда `triggerZone`). Вызывает владелец кадрового цикла
 * (рендер) раз в кадр; тесты — вручную.
 */
export interface LivePositions {
  readonly speed: number;
  /** Текущий множитель скорости боя (`1 | 1.5 | 2`). */
  readonly npcSpeed: NpcSpeedMultiplier;
  /** Оставшееся время активного трека в мс с учётом текущего темпа. */
  remainingMs?(id: EntityId): number;
  /** Изменить множитель скорости боя на лету без рывков. */
  setNpcSpeed(mult: NpcSpeedMultiplier): void;
  get(id: EntityId, now?: number): LivePose | undefined;
  all(now?: number): Record<EntityId, LivePose>;
  isMoving(id?: EntityId): boolean;
  /** Разрешается, когда существо дошло (сразу, если стоит). */
  arrival(id: EntityId): Promise<void>;
  tick(now?: number): void;
  onArrive(fn: (id: EntityId) => void): () => void;
}

// ─── Ввод (контракты §5.2) ───────────────────────────────────────────────────

/** Результат `renderer.pick(x, y)`. */
export interface PickResult {
  point?: Vec3;
  entity?: EntityId;
  prop?: PropId;
}

export type PointerButton = 'left' | 'right' | 'middle';

export interface KeyMods {
  shift?: boolean;
  ctrl?: boolean;
  alt?: boolean;
  meta?: boolean;
}

/** Что выбрано на хотбаре: действие, вариант, круг ячейки, предмет (зелье, свиток). */
export interface ActionChoice {
  action: ActionId;
  variant?: string;
  slotLevel?: number;
  itemId?: string;
}

export interface HealingPlanVM {
  pool: number;
  remaining: number;
  allocation: Record<EntityId, number>;
  automatic: boolean;
  targets: { id: EntityId; missing: number }[];
}

export type InputModeKind = 'select' | 'move' | 'targeting' | 'dialogue';

export type InputMode =
  | { kind: 'select' }
  /** Явный режим движения: путь и кольцо дальности показываются постоянно. */
  | { kind: 'move'; actor: EntityId }
  /**
   * Выбор цели. `picked` — уже выбранные цели многоцелевых действий (снаряды Magic Missile, лучи Scorching Ray;
   * одна цель может повторяться), `needed` — сколько всего.
   */
  | {
      kind: 'targeting';
      actor: EntityId;
      choice: ActionChoice;
      targeting: Targeting['type'];
      picked: EntityId[];
      /** Multi-center spells wait for confirmation even at the last point. */
      points?: Vec3[];
      minPoints?: number;
      healing?: Record<EntityId, number>;
      castFrom?: Vec3;
      needed: number;
      /** Early confirmation directs unused projectiles at the last pick. */
      fillLast?: boolean;
    }
  | { kind: 'dialogue' };

export type CursorKind =
  'default' | 'move' | 'attack' | 'cast' | 'talk' | 'open' | 'loot' | 'pickLock' | 'climb' | 'use' | 'invalid' | 'busy';

export type AoeOverlay = {
  /** Height of the target slice above terrain; the spell's actual origin stays unchanged. */
  sampleHeight?: number;
  points?: Vec3[];
  shape: AoeShape;
  origin: Vec3;
  dir?: Vec3;
  size: number;
  width?: number;
  valid: boolean;
  affected: EntityId[];
};

/** Ephemeral geometry only: never a command, entity reference, or part of a save. */
export interface ChalkOverlayMark {
  kind: 'go' | 'push' | 'danger' | 'ack';
  from?: Vec3;
  to: Vec3;
  initial?: string;
  draft?: boolean;
}

/** Оверлей для рендера (контракты §5.2) — строго по контракту. */
export interface OverlayState {
  forkGhostPath?: Vec3[];
  bellZone?: { center: Vec3; radius: number; controller: BellVM['controller'] };
  chalkMarks?: readonly ChalkOverlayMark[];
  shotAnglePaths?: { id: 'A' | 'B'; path: Vec3[]; threats: number }[];
  selection: EntityId[];
  hovered?: { entity?: EntityId; prop?: PropId };
  /** `reachableUpTo` — индекс точки, до которой хватает движения; `total` — длина пути, м; `warnOA` — где спровоцирует атаку. */
  path?: { points: Vec3[]; reachableUpTo: number; total: number; warnOA: Vec3[] };
  aoe?: AoeOverlay;
  /** All impact previews including the tentative cursor position. */
  aoes?: AoeOverlay[];
  rangeRings: { center: Vec3; radius: number; kind: 'move' | 'action' }[];
  highlights: {
    entity?: EntityId;
    prop?: PropId;
    kind: 'ally' | 'enemy' | 'neutral' | 'interactable' | 'target' | 'invalid';
  }[];
  markers: { at: Vec3; kind: 'moveDest' | 'invalid' | 'jumpArc' }[];
  /** Конусы обзора врагов (при удержании Shift, статусе `hidden` или прицеливании `hide`/`cunningHide`). */
  visionCones?: { entityId: EntityId; points: Vec3[]; alert?: boolean }[];
}

export interface InputSnapshot {
  mode: InputMode;
  healing?: HealingPlanVM;
  slotOptions?: { level: number; cost: number }[];
  /** Активная ячейка и все доступные круги во время прицеливания заклинанием. */
  slotLevel?: number;
  upcast?: number[];
  upcastHints?: Record<number, UiText>;
  /** Активный вариант действия и все доступные варианты во время прицеливания. */
  variant?: string;
  variants?: HotbarVariantVM[];
  /** Можно ли сейчас подтвердить активное действие (self/эманация или ≥1 выбранной цели). */
  canConfirm?: boolean;
  continuation?: { action: UiText; target?: UiText; reason?: Reason };
  overlay: OverlayState;
  cursor: CursorKind;
  selection: EntityId[];
  /** Кем управляет игрок сейчас: в бою — чей ход (если свой), иначе первый выбранный. */
  actor?: EntityId;
  hover?: PickResult;
  /** Выбранное/осматриваемое существо (включая врага — для подсветки в верхней полосе и карточки цели). */
  inspected?: EntityId;
  /** Tab: подсветка интерактива включена. */
  showInteractables: boolean;
  visionOverlay?: boolean;
  /** Held world/portrait preview. Never inferred from a mouse hover. */
  touchPreview?: boolean;
}

/** Намерения для UI и хаба (окна, камера, тосты), которые контроллер не исполняет сам. */
export type UiIntent =
  | { t: 'toggleCharacterSheet'; actor: EntityId; open?: boolean }
  /** `container` — открыть вместе с контейнером для лута (клик по открытому сундуку). */
  | { t: 'toggleInventory'; actor: EntityId; container?: ContainerRef }
  | { t: 'nextSkin' }
  /** Esc без активного режима: закрыть верхнее окно или открыть паузу. */
  | { t: 'closeTop' }
  | { t: 'focus'; entity?: EntityId; point?: Vec3 }
  /** Команда отклонена ядром — показать причину. */
  | { t: 'rejected'; cmd: Command['t']; reasons: Reason[] };

/**
 * Общий для всех скинов контроллер. Скин передаёт сырые события (`pick = renderer.pick(x, y)`), UI — клики по
 * хотбару и портретам. Горячие клавиши (`KeyboardEvent.code`): `Digit1`…`Digit0` — хотбар (`HotbarVM.quick`),
 * `Space` — конец хода, `Escape` — отмена (или `closeTop`), `Tab` — подсветка интерактива, `KeyC` — лист персонажа,
 * `KeyI` — инвентарь, `KeyV` — осмотреть профиль, `KeyG` — сцепка/расцепка, `F9` — смена стиля.
 */
export interface InputController {
  setChalkMarks?(marks: readonly ChalkOverlayMark[]): void;
  continueStrike?(): void;
  toggleShotAngles?(): void;
  selectShotAngle?(id: 'A' | 'B'): void;
  pointerMove(pick: PickResult): void;
  /** Synchronously re-evaluate a commit pick without using the hover cache. */
  previewExact?(pick: PickResult): void;
  tap?(pick: PickResult): void;
  confirmTap?(): void;
  /** Сбросить текущее наведение по миру (уход с холста, клик по портрету, зум/вращение камеры). */
  clearHover?(): void;
  pointerDown(pick: PickResult, button: PointerButton, mods?: KeyMods): void;
  key(code: string, mods?: KeyMods): void;
  /** Выбор по портрету (`additive` — Shift/Ctrl-клик). В бою переключает активного бойца в общем блоке инициативы. */
  select(ids: EntityId[], opts?: { additive?: boolean }): void;
  /** Удобный выбор одного существа (портрет в PartyPanel/InitiativeBar): переключает ход в общем блоке инициативы. */
  selectEntity?(id: EntityId): void;
  /** Выделить/осмотреть любое существо (в том числе врага) без атаки. */
  inspect?(id: EntityId | null): void;
  /** Сфокусировать камеру и подсветить существо на карте (клик по портрету в верхней полосе). */
  focus?(id: EntityId): void;
  /** Клик по кнопке хотбара: мгновенное восстановление (`standUp`) исполняется сразу, остальные — режим `targeting` с подтверждением. */
  beginAction(choice: ActionChoice, actor?: EntityId): void;
  /** Подтвердить активное действие (self/эманация или частично набранные цели). */
  confirmTargeting?(): boolean;
  /** Replace the split for the current selection; omit to restore automatic allocation. */
  setHealingAllocation?(allocation?: Record<EntityId, number>): boolean;
  /** Убрать выбранную цель (по индексу или последнюю) во время многоцелевого таргетинга. */
  removeTarget?(index?: number): void;
  beginMove(actor?: EntityId): void;
  cancel(): void;
  endTurn(): void;
  /** G: отцепить персонажа от группы или прицепить к группе лидера. */
  toggleGroup(actor?: EntityId): void;
  /** Включить/выключить оверлей конусов обзора врагов (удержание клавиши Shift). */
  setVisionOverlay?(visible: boolean): void;
  readonly mode: InputMode;
  readonly overlay: OverlayState;
  readonly cursor: CursorKind;
  readonly selection: readonly EntityId[];
  readonly actor: EntityId | undefined;
  readonly hover: PickResult | undefined;
  readonly inspected?: EntityId;
  snapshot(): InputSnapshot;
  subscribe(fn: (s: InputSnapshot) => void): () => void;
  onIntent(fn: (i: UiIntent) => void): () => void;
}

// ─── ViewModels (контракты §5.1) ─────────────────────────────────────────────

export type CostKind = 'action' | 'bonus' | 'reaction' | 'movement' | 'spellSlot' | 'resource' | 'item';

/** Стоимость действия; при наведении на кнопку UI подсвечивает эти ресурсы. */
export interface CostVM {
  kind: CostKind;
  amount: number;
  resource?: ResourceId;
  /** Круг ячейки. */
  level?: number;
  label: UiText;
  available: boolean;
}

export interface StatusChipVM {
  instanceId: string;
  statusId: StatusId;
  name: UiText;
  icon?: string;
  polarity: 'buff' | 'debuff' | 'neutral';
  /** Осталось раундов (если счётная длительность). */
  rounds?: number;
  duration?: UiText;
  sourceId: EntityId;
  level?: number;
  /** Держится концентрацией этого существа. */
  concentrationOf?: EntityId;
  tooltip: TooltipRef;
}

export interface ClassLineVM {
  classId: string;
  subclassId?: string;
  level: number;
  name: UiText;
  subclassName?: UiText;
}

export interface PortraitVM {
  id: EntityId;
  name: UiText;
  /** Ключ ассета портрета; скин решает, что показать. */
  portrait?: string;
  modelKey: string;
  faction: Creature['faction'];
  controller: PlayerId | 'ai';
  level: number;
  /** Показатель опасности (для существ без уровней класса). */
  cr?: number;
  classes: ClassLineVM[];
  /** `shown` — хиты с учётом только показанных событий (синхронно с анимацией, по `seq`). */
  hp: { current: number; max: number; temp: number; shown: number };
  /** Хиты ≤ половины максимума (2024: Bloodied). */
  bloodied: boolean;
  ac: number;
  life: LifeState;
  deathSaves: { s: number; f: number };
  statuses: StatusChipVM[];
  concentration?: { actionId: ActionId; name: UiText; tooltip: TooltipRef };
  /** Героическое вдохновение (2024). */
  inspiration: boolean;
  selected: boolean;
  leader: boolean;
  /** Индекс сцепки в `party.groups` (−1 — не в отряде). */
  group: number;
  isTurn: boolean;
  /** Входит в текущий активный блок совместного хода (≥ 2 союзников подряд в инициативе). */
  inTurnGroup?: boolean;
  /** Можно прямо сейчас переключиться на этого бойца (в активном блоке, не текущий и ещё не завершил ход). */
  canSwitchTurn?: boolean;
  /** Уже завершил свой ход в текущем блоке инициативы. */
  turnDone?: boolean;
  /** Призванное существо/токен (например, Духовное оружие). */
  isSummon?: boolean;
  /** Существо изгнано заклинанием Изгнание (временно вне плана боя). */
  banished?: boolean;
  levelUp?: { level: number };
}

/** Алиас для участника отряда в панели портретов. */
export type PartyMemberVM = PortraitVM;

export interface PartyVM {
  members: PortraitVM[];
  leader: EntityId;
  groups: EntityId[][];
  selection: EntityId[];
  /** Кто сейчас ходит под локальным управлением (включая соперника в hotseat). */
  active?: EntityId;
}

export type HotbarTabId = 'common' | 'class' | 'spells' | 'items';

export interface HotbarVariantVM {
  id: string;
  name: UiText;
  choice: ActionChoice;
  enabled: boolean;
  reasons: Reason[];
}

export interface HotbarSlotVM {
  core?: boolean;
  maxPoints?: number;
  minPoints?: number;
  recharge?: RechargeSpec;
  healingPool?: number;
  slotOptions?: { level: number; cost: number }[];
  tier?: 'urgent' | 'primary' | 'utility';
  /** Подсветка срочного/открывшегося действия (встать, вырваться, сработавший Smite). */
  urgentGlow?: boolean;
  /** Уникален в пределах хотбара (действие + вариант + предмет). */
  id: string;
  choice: ActionChoice;
  name: UiText;
  /** Имя экипированного оружия для оружейных атак. */
  weaponName?: UiText;
  icon?: string;
  economy: 'action' | 'bonus' | 'reaction' | 'free' | 'movement';
  costs: CostVM[];
  enabled: boolean;
  /** Почему недоступно (`rules.reason.<code>`). */
  reasons: Reason[];
  /** '1'…'9', '0' — если слот в `HotbarVM.quick`. */
  hotkey?: string;
  /** 0 — заговор; нет — не заклинание. */
  spellLevel?: number;
  /** Доступные круги ячеек для апкаста. */
  upcast?: number[];
  /** Краткие подсказки усиления для кругов апкаста (`+1d6`, `+1 цель`). */
  upcastHints?: Record<number, UiText>;
  /** Варианты действия (`Толчок`, `Помощь`, `Божественная искра`, `Наложение рук` и др.). */
  variants?: HotbarVariantVM[];
  concentration: boolean;
  /** Если применение прервёт текущую концентрацию — название прерываемого заклинания. */
  breaksConcentration?: UiText;
  /** Заряды/использования (Second Wind 2/2, зелья ×2). */
  uses?: { current: number; max: number };
  /** Формат показа счётчика: `count` (`×2`) для расходников, `ratio` (`2/2`) для пулов. */
  usesDisplay?: 'count' | 'ratio';
  targeting: Targeting['type'];
  /** Дальность, м (касание/досягаемость — 1,5). */
  range?: number;
  aoe?: { shape: AoeShape; size: number };
  tags: ActionTag[];
  /** Сейчас в режиме таргетинга этим действием. */
  active: boolean;
  tooltip: TooltipRef;
}

export interface HotbarTabVM {
  id: HotbarTabId;
  label: UiText;
  slots: HotbarSlotVM[];
}

export interface HotbarVM {
  actorId: EntityId;
  tabs: HotbarTabVM[];
  /** Id слотов под клавишами 1–0 (по порядку). */
  quick: string[];
  endTurn: {
    visible: boolean;
    enabled: boolean;
    reasons: Reason[];
    waitingReaction?: boolean;
    allSpent?: boolean;
    unused?: { action: boolean; bonus: boolean; attacks: number; movement: number };
  };
}

export interface ResourcePoolVM {
  id: ResourceId;
  name: UiText;
  icon?: string;
  current: number;
  max: number;
  /** Кость ресурса (кости превосходства — d8). */
  die?: string;
  recharge?: RechargeSpec;
  tooltip: TooltipRef;
}

export interface ResourcesVM {
  actorId: EntityId;
  inCombat: boolean;
  isTurn: boolean;
  /** Экономия хода (вне боя — всё доступно). */
  action: { left: number; total: number };
  bonus: { left: number; total: number };
  reaction: { left: number; total: number };
  /** Движение, м. */
  movement: { left: number; max: number };
  /** Атаки действия Attack (Extra Attack). */
  attacks?: { left: number; max: number };
  spellSlots: { level: number; current: number; max: number }[];
  pools: ResourcePoolVM[];
}

export interface InitiativeEntryVM {
  slotKey: string;
  entityId: EntityId;
  name: UiText;
  portrait?: string;
  faction: Creature['faction'];
  initiative: number;
  current: boolean;
  /** Уже ходил в этом раунде. */
  acted: boolean;
  life: LifeState;
  /** Подряд идущие ходы отряда (сцепленные портреты). */
  linkedWithPrev: boolean;
  /** Текущие и отображаемые хиты (синхронизированы с очередью подачи). */
  hp?: { current: number; max: number; temp: number; shown: number };
  /** Актуальный КД по правилам. */
  ac?: number;
  /** Существо сейчас выбрано для осмотра (`input.inspected`). */
  inspected?: boolean;
  /** Курсор наведён на существо на сцене. */
  hovered?: boolean;
  /** Входит в текущий активный блок совместного хода (≥ 2 союзников подряд в инициативе). */
  inTurnGroup?: boolean;
  /** Можно прямо сейчас переключиться на этого бойца (в активном блоке, не текущий и ещё не завершил ход). */
  canSwitchTurn?: boolean;
  /** Уже завершил свой ход в текущем блоке инициативы. */
  turnDone?: boolean;
  /** Призванное существо/токен (например, Духовное оружие). */
  isSummon?: boolean;
  /** Существо изгнано заклинанием Изгнание (временно вне плана боя). */
  banished?: boolean;
}

export interface BellVM {
  alpha: number;
  beta: number;
  target: number;
  controller: 'alpha' | 'beta' | 'contested' | 'empty' | 'unknown';
}

export interface InitiativeVM {
  bell?: BellVM;
  aiHalted?: AiHaltedVM;
  inCombat: boolean;
  round: number;
  currentIndex: number;
  entries: InitiativeEntryVM[];
}

export type CombatLogKind =
  | 'roll'
  | 'damage'
  | 'heal'
  | 'status'
  | 'turn'
  | 'round'
  | 'combat'
  | 'life'
  | 'reaction'
  | 'hazard'
  | 'prop'
  | 'item'
  | 'dialogue'
  | 'xp'
  | 'info';

export interface DecisiveBonusVM {
  /** Итог без всех решающих слагаемых. */
  withoutTotal: number;
  withTotal: number;
  target: number;
  /** Удаление любого из этих слагаемых по отдельности меняло исход. */
  mods: { label: UiText; value: number; dice?: string }[];
  allNeeded?: boolean;
}

export interface RollDetailVM extends RollBreakdown {
  decisiveBonus?: DecisiveBonusVM;
}

/** Строка журнала боя; `roll` раскрывается в полный разбор броска. */
export interface CombatLogLineVM {
  decisiveBonus?: DecisiveBonusVM;
  id: string;
  seq: number;
  round?: number;
  kind: CombatLogKind;
  text: UiText;
  actor?: EntityId;
  target?: EntityId;
  roll?: RollDetailVM;
  damage?: {
    amount: number;
    type: DamageType;
    crit: boolean;
    parts: DamagePart[];
    resisted?: 'resist' | 'immune' | 'vulnerable';
  };
  outcome?: RollOutcome;
  /** Событие уже показано (seq ≤ `presentation.presentedSeq`). */
  presented: boolean;
}

/** Ключевые слова глоссария: `rules.glossary.<id>.name|desc`. */
export type RuleKeyword =
  | 'advantage'
  | 'disadvantage'
  | 'concentration'
  | 'opportunityAttack'
  | 'highGround'
  | 'difficultTerrain'
  | 'critical'
  | 'proficiency'
  | 'heroicInspiration'
  | 'bloodied'
  | 'action'
  | 'bonusAction'
  | 'reaction'
  | 'movement'
  | 'spellSlot'
  | 'cantrip'
  | 'savingThrow'
  | 'attackRoll'
  | 'spellSaveDc'
  | 'reach'
  | `damage.${DamageType}`
  | `ability.${Ability}`
  | `skill.${Skill}`
  | `mastery.${WeaponMastery}`
  | `cover.${CoverLevel}`;

/** Ссылка на объект тултипа; узлы `link` ведут на вложенные тултипы. */
export type TooltipRef =
  | { kind: 'action'; id: ActionId; actor?: EntityId; variant?: string; slotLevel?: number; itemId?: string }
  | { kind: 'status'; id: StatusId; instanceId?: string; on?: EntityId }
  | { kind: 'feature'; id: FeatureId; actor?: EntityId }
  /** Экземпляр предмета (`GameState.items`). */
  | { kind: 'item'; id: string }
  | { kind: 'itemDef'; id: ItemDefId }
  | { kind: 'resource'; id: ResourceId; actor?: EntityId }
  | { kind: 'reaction'; id: ReactionId; actor?: EntityId }
  | { kind: 'entity'; id: EntityId }
  | { kind: 'prop'; id: PropId }
  | { kind: 'rule'; id: RuleKeyword };

/** Дерево тултипа: текст, ключевые слова-ссылки (вложенные тултипы), кости, значения. */
export type TooltipNode =
  | { t: 'text'; text: UiText }
  | { t: 'link'; ref: TooltipRef; text: UiText }
  | { t: 'dice'; dice: string; avg: number; type?: DamageType }
  | { t: 'value'; value: number; unit?: 'm' | 'hp' | 'percent' | 'rounds'; signed?: boolean }
  | { t: 'para'; children: TooltipNode[] }
  | { t: 'list'; items: TooltipNode[][] };

export interface TooltipFactVM {
  label: UiText;
  value: TooltipNode[];
}

export interface TooltipVM {
  ref: TooltipRef;
  title: UiText;
  /** «Заговор воплощения», «Бонусное действие», «Необычный щит». */
  subtitle?: UiText;
  icon?: string;
  rarity?: Rarity;
  /** Дальность, урон, спасбросок и Сл, длительность, концентрация. */
  facts: TooltipFactVM[];
  body: TooltipNode[];
  costs: CostVM[];
  reasons: Reason[];
  /** Все ссылки из `facts` и `body` без повторов (предзагрузка, глоссарий внизу). */
  keywords: TooltipRef[];
  source?: { source: string; license: string };
}

export type HoverWarningKind =
  | 'opportunityAttack'
  | 'friendlyFire'
  | 'outOfRange'
  | 'longRange'
  | 'noLineOfSight'
  | 'notEnoughMovement'
  | 'hazard'
  | 'visionRisk'
  | 'fallDamage'
  | 'breaksConcentration';

export interface HoverWarningVM {
  kind: HoverWarningKind;
  text: UiText;
  entities?: EntityId[];
  at?: Vec3[];
}

/** Слагаемое превью: «Высота: преимущество», «Укрытие ½: +2 к КД», «Благословение 1d4». */
export interface HoverModifierVM {
  label: UiText;
  ref?: TooltipRef;
  value?: number;
  dice?: string;
  mode?: 'advantage' | 'disadvantage';
}

export interface ShotAngleOptionVM {
  id: 'A' | 'B';
  end: Vec3;
  path: Vec3[];
  cost: number;
  chance: number;
  currentChance: number;
  cover: 'none' | 'half' | 'threeQuarters';
  knownThreats: number;
  highGround?: boolean;
}

export interface ShotAnglesVM {
  targetId: EntityId;
  currentChance: number;
  options: ShotAngleOptionVM[];
}

/**
 * Превью при наведении (по состоянию контроллера ввода). `preview` — строка из частей, UI соединяет их стрелкой:
 * «Пройти 4,5 м → выстрелить → останется 1,5 м».
 */
export interface HoverInfoVM {
  healing?: HealingPlanVM;
  forecast?: {
    kind: 'area' | 'volley';
    rows: { id: string; name: UiText; count: number; chance: number; expected?: number }[];
    total?: number;
  };
  shotAngles?: ShotAnglesVM;
  canCompareShots?: boolean;
  pathLength?: number;
  movementAfter?: number;
  oaCount?: number;
  oaThreatNames?: UiText[];
  actor?: EntityId;
  mode: InputModeKind;
  target: PickResult;
  title?: UiText;
  targetHp?: { current: number; max: number };
  targetAc?: number;
  action?: { choice: ActionChoice; name: UiText };
  /** Конкретное оружие/режим, которым будет выполнен удар или выстрел. */
  weapon?: { name: UiText; itemId?: string; thrown?: boolean; kind?: 'melee' | 'ranged' | 'spell' };
  /** Враг вплотную при дальнобойной атаке (помеха). */
  pinned?: boolean;
  /** Тяжёлое оружие при недостаточной характеристике (помеха). */
  heavyDisadvantage?: boolean;
  /** Краткое тактическое описание для self-действий и эманаций при подтверждении. */
  selfSummary?: UiText;
  /** Число целей/снарядов для многоцелевых заклинаний (Magic Missile, Scorching Ray, Bless). */
  targetCount?: number;
  /** Шанс попадания 0..1 (атаки). */
  hitChance?: number;
  /** Спасбросок цели: шанс провала 0..1. */
  save?: { ability: Ability; dc: number; failChance: number };
  /** Урон при попадании (`min…max`, `avg`) и ожидаемый с учётом шанса (`expected`). */
  expectedDamage?: { dice: string; type: DamageType; min: number; max: number; avg: number; expected: number };
  heal?: { dice: string; min: number; max: number; avg: number };
  /** Путь: длина и стоимость, м; `remaining` — движение после него. */
  path?: { length: number; cost: number; remaining: number; reachable: boolean };
  cover: 'none' | CoverLevel;
  highGround: boolean;
  modifiers: HoverModifierVM[];
  warnings: HoverWarningVM[];
  reasons: Reason[];
  valid: boolean;
  preview: UiText[];
  cursor: CursorKind;
}

export interface AbilityRowVM {
  ability: Ability;
  score: number;
  mod: number;
  save: number;
  saveProficient: boolean;
}

export interface SkillRowVM {
  skill: Skill;
  ability: Ability;
  bonus: number;
  /** 0 — нет, 1 — владение, 2 — компетентность. */
  rank: 0 | 1 | 2;
}

export interface CharacterSheetVM {
  id: EntityId;
  name: UiText;
  portrait?: string;
  faction?: Creature['faction'];
  isPartyMember?: boolean;
  level: number;
  /** Показатель опасности (для существ без уровней класса). */
  cr?: number;
  creatureType?: string;
  description?: UiText;
  classes: ClassLineVM[];
  xp: { current: number; nextLevelAt: number };
  abilities: AbilityRowVM[];
  skills: SkillRowVM[];
  ac: number;
  hp: { current: number; max: number; temp: number };
  /** м */
  speed: number;
  initiative: number;
  proficiencyBonus: number;
  passivePerception: number;
  spellcasting?: { ability: Ability; saveDc: number; attackBonus: number };
  features: { id: FeatureId; name: UiText; tooltip: TooltipRef }[];
  actions?: { id: ActionId; name: UiText; tooltip: TooltipRef; isSpell?: boolean; spellLevel?: number }[];
  equipment?: { slot: EquipSlot; name: UiText; tooltip?: TooltipRef }[];
  proficiencies: { armor: UiText[]; weapons: UiText[]; saves: Ability[] };
  /** Маcтерство оружия, доступное персонажу. */
  masteries: { weapon: UiText; mastery: WeaponMastery; tooltip: TooltipRef }[];
  conditionImmunities?: StatusId[];
  defenses: { type: DamageType; level: 'resist' | 'immune' | 'vulnerable' }[];
  statuses: StatusChipVM[];
  reactions: { id: ReactionId; name: UiText; policy: ReactionPolicy; tooltip: TooltipRef }[];
}

export interface ItemVM {
  /** Id экземпляра (`GameState.items`). */
  id: string;
  defId: ItemDefId;
  name: UiText;
  icon?: string;
  kind: ItemKind;
  rarity: Rarity;
  /** Слоты, куда можно надеть. */
  slots: EquipSlot[];
  equippedIn?: EquipSlot;
  charges?: number;
  identified: boolean;
  /** Фунты. */
  weight: number;
  /** Медные монеты. */
  value: number;
  /** Можно надеть этому персонажу сейчас (иначе `reasons`). */
  canEquip: boolean;
  reasons: Reason[];
  /** Разница с надетым в том же слоте (КД). */
  compare?: { slot: EquipSlot; ac?: number };
  tooltip: TooltipRef;
}

export type ContainerRef = { prop: PropId } | { entity: EntityId };

export interface InventoryVM {
  ownerId: EntityId;
  name: UiText;
  equipment: { slot: EquipSlot; item?: ItemVM }[];
  bag: ItemVM[];
  /** Золото отряда, зм. */
  gold: number;
  weight: { carried: number; capacity: number };
  ac: number;
  /** Открытый контейнер (сундук, тело) для лута. */
  container?: { ref: ContainerRef; name: UiText; items: ItemVM[]; locked: boolean };
  /** Кому можно передать предметы. */
  party: { id: EntityId; name: UiText; portrait?: string }[];
}

export interface DialogueOptionVM {
  id: string;
  text: UiText;
  /** Проверка за вариантом: метка «[Убеждение, Сл 15]», бонус и шанс. */
  check?: { who?: EntityId; ability: Ability; skill?: Skill; dc: number; bonus: number; chance: number };
  enabled: boolean;
  reasons: Reason[];
}

export interface DialogueVM {
  dialogueId: string;
  nodeId: string;
  /** Говорящий; нет — рассказчик. */
  speaker?: { entity?: EntityId; name: UiText; portrait?: string };
  /** Персонаж отряда в разговоре. */
  actor: EntityId;
  line?: UiText;
  options: DialogueOptionVM[];
  /** Реплика без вариантов: «Далее» → `dialogueContinue`. */
  canContinue: boolean;
  history: { speaker?: UiText; text: UiText }[];
}

/** Экран броска (проверка в диалоге): результат уже известен ядру, UI «докатывает» d20 до `roll.kept`. */
export interface RollVM {
  id: string;
  kind: RollKind;
  who: EntityId;
  whoName: UiText;
  ability?: Ability;
  skill?: Skill;
  /** Что проверяется: «Убеждение». */
  label: UiText;
  dc: number;
  mode: RollMode;
  bonuses: { label: UiText; value: number; dice?: string }[];
  /** Шанс успеха до броска 0..1. */
  chance: number;
  roll: RollBreakdown;
  success: boolean;
  canUseInspiration: boolean;
  inspirationReasons: Reason[];
  rerolled: boolean;
  canContinue: boolean;
}

export interface EndScreenVM {
  bell?: BellVM;
  partialStatsAfterLoad?: boolean;
  decisiveHighlights?: { rollId: string; actorName: UiText; summary: DecisiveBonusVM }[];
  outcome: string;
  title: UiText;
  xp: { gained: number; total: number; nextLevelAt: number };
  levelUps: { who: EntityId; name: UiText; portrait?: string; level: number; choices: ('asi' | 'feat')[] }[];
  stats: { label: UiText; value: number }[];
  loot: ItemVM[];
  notes: UiText[];
}

/** Чистые функции от состояния сессии (и состояния ввода/подачи); UI их только рисует. */
export interface ReactionOptionsVM {
  optionLabel: UiText;
  options: { value: string; label: UiText }[];
}

export interface ViewModels {
  readonly aiHalted?: AiHaltedVM;
  party(): PartyVM;
  portrait(id: EntityId): PortraitVM | null;
  hotbar(actorId: EntityId): HotbarVM;
  resources(actorId: EntityId): ResourcesVM;
  initiative(): InitiativeVM;
  combatLog(): CombatLogLineVM[];
  tooltip(ref: TooltipRef): TooltipVM | null;
  hoverInfo(): HoverInfoVM | null;
  defenses(id: EntityId): CharacterSheetVM['defenses'];
  /** Localized labels; only the option value is sent back to the rules. */
  reactionPrompt(prompt?: GameState['pendingReaction']): ReactionOptionsVM | null;
  characterSheet(id: EntityId): CharacterSheetVM | null;
  /** `container` — открытый сундук или тело для лута. */
  inventory(id: EntityId, container?: ContainerRef): InventoryVM | null;
  dialogue(): DialogueVM | null;
  pendingRoll(): RollVM | null;
  endScreen(): EndScreenVM | null;
}

// ─── Отладка (контракты §10) ─────────────────────────────────────────────────

export interface DebugApi {
  readonly seed: string;
  /** Последняя загруженная контрольная точка. */
  readonly checkpoint: CheckpointId | undefined;
  /** `true` у MockSession. */
  readonly mock: boolean;
  state(): Readonly<GameState>;
  /** Перейти к контрольной точке (A7 — детерминированным проигрыванием сценария, mock — фикстурой). */
  jump(cp: CheckpointId): void;
  /** Подменить состояние целиком (сохранения, тесты). История событий очищается. */
  load(state: GameState): void;
  /** История событий сессии (журнал боя строится по ней). */
  events(): readonly GameEvent[];
  /** Окна, открытые в контрольной точке (`RecordedFixture.ui`): хаб открывает их после `jump`. */
  ui(): CheckpointUi | undefined;
}

/** `window.__luprodo` (собирает хаб `apps/web`). `setSkin` — id из `SkinModule.id`. */
export interface LuprodoDebugGlobal {
  session: GameSession;
  send(cmd: Command): CommandResult;
  state(): Readonly<GameState>;
  setSkin(id: string): void;
  jump(cp: CheckpointId): void;
  seed: string;
}

// ─── Записанные фикстуры (B0; A7 может перезаписывать их проигрыванием сценария) ──

/** Окна UI контрольной точки. */
export interface CheckpointUi {
  inventory?: { owner: EntityId; container?: ContainerRef };
  sheet?: EntityId;
  endScreen?: boolean;
}

export interface RecordedFixture {
  cp: CheckpointId;
  /** Что изображает снапшот (заметка для разработчиков, не для игрока). */
  note: string;
  seed: string;
  state: GameState;
  /** События до снапшота: журнал боя, история диалога. */
  log: GameEvent[];
  /** Состояние ввода при загрузке (aoe — таргетинг Burning Hands). */
  input?: { selection: EntityId[]; actor?: EntityId; action?: ActionChoice; hover?: PickResult };
  /** Окна UI, открытые в точке (inventory — инвентарь с сундуком). */
  ui?: CheckpointUi;
  /** Записанные ответы на типовые команды из этой точки (последовательно); MockSession воспроизводит их точно. */
  script: { cmd: Command; events: GameEvent[] }[];
}
