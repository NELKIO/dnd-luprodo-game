# Контракты этапа 0 (нормативный документ для всех агентов)

Сопровождает `2026-12-18-stage0-mvp-design.md`. Изменять контракты может только главный агент.
Схема данных правил (Condition, Effect, ActionDef, StatusDef, Modifier, Trigger, ReactionDef, ResourceDef)
**нормативно берётся из** `docs/research/bg3/data-architecture/11_recommendations_for_our_engine.md` (§3–§9).
Правки к нему перечислены в §9 этого документа.

## 1. Пакеты и зависимости

```
@luprodo/rules       ← ни от чего (кроме zod не зависит)
@luprodo/content     ← rules
@luprodo/game        ← rules, content
@luprodo/ui          ← game, react
@luprodo/render-core ← game (только типы), three
@luprodo/scene3d     ← render-core, three
@luprodo/skin-s1..s5 ← render-core, (scene3d), ui (темы и оверрайды)
apps/web             ← всё
```
Правило: `rules` не импортирует DOM, three и React. `game` не импортирует three и React.

## 2. Система координат и единицы

- Метры. 1,5 м = 5 фт (D4). Правая система координат three.js: Y вверх, Z «вглубь карты», X — горизонталь карты.
  Начало карты — угол (0, 0, 0). Следствие правой системы: при взгляде вдоль +Z (камера у ворот смотрит вглубь)
  ось +X идёт **влево** на экране; на виде сверху с +Z вверх экрана +X тоже слева. Стороны света в коде не используются;
  ASCII-схемы карт рисуются «как в игре» (+X слева) или явно подписываются.
- `Vec2 = { x: number; z: number }`, `Vec3 = { x: number; y: number; z: number }`.
- Направление `facing` — радианы вокруг Y, 0 = +Z.
- Время в бою — раунды и ходы. Вне боя исследование идёт в реальном времени (см. §5.3).

## 3. Состояние (GameState) — чистый сериализуемый JSON

```ts
type EntityId = string; type PlayerId = string; type PropId = string;

interface GameState {
  version: 1;
  rng: { seed: string; s: [number, number, number, number] };   // sfc32
  seq: number;                                                   // номер последнего события
  mode: 'exploration' | 'combat' | 'dialogue' | 'ended';
  houseRules: HouseRules;                                        // §5 спецификации
  mapId: string;
  props: Record<PropId, PropState>;                              // двери, сундуки, бочки: { open?, locked?, destroyed?, lootIds? }
  hazards: HazardInstance[];                                     // поверхности и облака: { id, hazard, center: Vec3, radius, ownerId?, expiresAtRound? }
  entities: Record<EntityId, Creature>;
  party: { members: EntityId[]; leader: EntityId; groups: EntityId[][] };  // сцепки
  combat?: CombatState;
  dialogue?: DialogueState;
  pendingReaction?: ReactionPrompt;                              // ожидание решения игрока
  items: Record<string, ItemInstance>;                           // { id, defId, charges?, identified? }
  flags: Record<string, boolean | number | string>;
  xp: number;
}

interface Creature {
  id: EntityId; templateId: string; name: LocKeyOrText;
  faction: 'party' | 'hostile' | 'neutral'; controller: PlayerId | 'ai';
  pos: Vec3; facing: number;
  size: 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';
  abilities: Record<Ability, number>;
  classes: { classId: string; subclassId?: string; level: number }[];
  hp: { current: number; max: number; temp: number };
  resources: Record<ResourceId, { current: number; max: number; byLevel?: number[] }>; // слоты: byLevel
  statuses: StatusInstance[];          // { id, statusId, sourceId, appliedSeq, duration, level?, concentrationOf? }
  features: FeatureId[]; actions: ActionId[]; reactions: ReactionId[];
  proficiencies: { saves: Ability[]; skills: Record<string, 1 | 2>; weapons: string[]; armor: string[] };
  equipment: Partial<Record<EquipSlot, string /* itemId */>>; inventory: string[];
  life: { state: 'alive' | 'downed' | 'stable' | 'dead'; deathSaves: { s: number; f: number } };
  concentration?: { actionId: ActionId; statusIds: string[] };
  reactionPolicy: Record<ReactionId, 'ask' | 'auto' | 'off'>;
  portrait?: string; modelKey: string;  // ключи ассетов; скин сам решает, что показать
}
type EquipSlot = 'head' | 'cloak' | 'body' | 'hands' | 'feet' | 'neck' | 'ring1' | 'ring2' | 'mainHand' | 'offHand' | 'ranged';

interface CombatState {
  round: number;
  order: { entityId: EntityId; initiative: number; tiebreak: number }[];
  index: number;                                   // чей ход
  turn: { actorId: EntityId; movementLeft: number; actionUsed: number; bonusUsed: boolean;
          reactionUsed: Record<EntityId, boolean>; attacksLeft: number; spellSlotSpentThisTurn: boolean };
}
```
Производные значения (КД, бонус атаки, скорость, Сл заклинаний) **не хранятся**: их считают
`rules/queries` через индекс модификаторов.

## 4. Команды и события

```ts
type Command =
  | { t: 'moveTo'; actor: EntityId; dest: Vec3; group?: boolean }          // group: ведомые идут строем
  | { t: 'stop'; actor: EntityId; at: Vec3 }                               // прерывание real-time-движения (§5.3)
  | { t: 'useAction'; actor: EntityId; action: ActionId; targets: TargetSpec; variant?: string; slotLevel?: number; itemId?: string }
  | { t: 'endTurn'; actor: EntityId }
  | { t: 'reaction'; promptId: string; accept: boolean; option?: string }
  | { t: 'interact'; actor: EntityId; target: { prop: PropId } | { entity: EntityId }; verb: 'talk' | 'open' | 'loot' | 'pickLock' | 'climb' | 'use' }
  | { t: 'dialogueChoose'; optionId: string }
  | { t: 'dialogueContinue' } | { t: 'useInspiration' }
  | { t: 'equip'; actor: EntityId; itemId: string; slot: EquipSlot } | { t: 'unequip'; actor: EntityId; slot: EquipSlot }
  | { t: 'transferItem'; itemId: string; from: EntityId | { prop: PropId }; to: EntityId }
  | { t: 'setGroups'; groups: EntityId[][] } | { t: 'setLeader'; actor: EntityId }
  | { t: 'triggerZone'; zoneId: string; actor: EntityId }
  | { t: 'setReactionPolicy'; actor: EntityId; reaction: ReactionId; policy: 'ask' | 'auto' | 'off' };

type TargetSpec = { entities?: EntityId[]; point?: Vec3; direction?: Vec3; props?: PropId[] };

type CommandResult = { ok: true; state: GameState; events: GameEvent[] } | { ok: false; reasons: Reason[] };  // Reason — §4 документа 11; ядро чистое: возвращает новое состояние
```

События — единственный источник для UI, журнала боя и анимаций. Все события имеют `seq: number`.

```ts
type GameEvent = { seq: number } & (
  | { t: 'moved'; actor: EntityId; path: Vec3[]; kind: 'walk' | 'dash' | 'jump' | 'climb' | 'forced' | 'teleport'; cost: number }
  | { t: 'combatStarted'; order: CombatState['order']; surprise?: EntityId[] } | { t: 'combatEnded'; result: 'victory' | 'defeat' | 'fled' }
  | { t: 'roundStarted'; round: number } | { t: 'turnStarted'; actor: EntityId } | { t: 'turnEnded'; actor: EntityId }
  | { t: 'actionDeclared'; actor: EntityId; action: ActionId; targets: TargetSpec; slotLevel?: number }
  | { t: 'roll'; roll: RollBreakdown }                         // атаки, спасброски, проверки, инициатива, смерть
  | { t: 'damage'; target: EntityId; source?: EntityId; amount: number; type: DamageType; crit: boolean; parts: { dice: string; rolls: number[]; bonus: number; type: DamageType }[]; resisted?: 'resist' | 'immune' | 'vulnerable' }
  | { t: 'healed'; target: EntityId; amount: number } | { t: 'tempHp'; target: EntityId; amount: number }
  | { t: 'statusApplied'; target: EntityId; statusId: StatusId; instanceId: string } | { t: 'statusRemoved'; target: EntityId; statusId: StatusId; instanceId: string }
  | { t: 'resource'; who: EntityId; res: ResourceId; delta: number; level?: number }
  | { t: 'hazard'; op: 'created' | 'changed' | 'removed'; hazard: HazardInstance }
  | { t: 'prop'; prop: PropId; change: Partial<PropState>; fx?: 'explode' | 'open' | 'unlock' | 'break' }
  | { t: 'life'; who: EntityId; state: Creature['life']['state'] }
  | { t: 'concentration'; who: EntityId; op: 'start' | 'end'; actionId: ActionId }
  | { t: 'reactionPrompt'; prompt: ReactionPrompt } | { t: 'reactionUsed'; who: EntityId; reaction: ReactionId }
  | { t: 'dialogue'; op: 'start' | 'line' | 'choices' | 'checkResult' | 'end'; dialogueId: string; nodeId: string; payload?: unknown }
  | { t: 'item'; op: 'equipped' | 'unequipped' | 'transferred' | 'gained'; who: EntityId; itemId: string; slot?: EquipSlot }
  | { t: 'flag'; key: string; value: boolean | number | string } | { t: 'xp'; amount: number; total: number }
  | { t: 'levelUpAvailable'; who: EntityId; level: number } | { t: 'sceneEnded'; outcome: string }
);

interface RollBreakdown {
  id: string; kind: 'attack' | 'save' | 'check' | 'initiative' | 'deathSave' | 'concentration';
  who: EntityId; against?: EntityId; ability?: Ability; skill?: string;
  mode: 'normal' | 'advantage' | 'disadvantage'; d20: number[]; kept: number;   // все выпавшие d20 и выбранный
  mods: { label: LocKeyOrText; value: number; dice?: string }[];              // Бонус мастерства +2, Bless 1d4=3…
  total: number; target?: { kind: 'AC' | 'DC'; value: number };
  outcome: 'success' | 'failure' | 'critSuccess' | 'critFailure';
}
```
Все броски — в ядре. Скин S5 «докатывает» физические кости до уже известного результата.

## 5. GameSession — API клиентской игры (`@luprodo/game`)

```ts
interface GameSession {
  getState(): Readonly<GameState>;
  subscribe(fn: (s: GameState) => void): () => void;
  onEvents(fn: (ev: GameEvent[]) => void): () => void;
  send(cmd: Command): CommandResult;                 // через Transport (этап 0: LocalTransport)
  content: ContentBundle; map: CompiledMap;
  vm: ViewModels;                                   // §5.1
  input: InputController;                           // §5.2
  presentation: PresentationQueue;                  // §5.4
  live: LivePositions;                              // §5.3
  debug: DebugApi;
}
interface Transport { submit(cmd: Command): CommandResult; onRemoteEvents?(fn: (ev: GameEvent[]) => void): () => void }
```

### 5.1 ViewModels (чистые функции от состояния; UI их только рисует)
`party()`, `portrait(id)`, `hotbar(actorId)` (кнопки, стоимость, доступность + `reasons`), `resources(actorId)`,
`initiative()`, `combatLog()` (строки с `RollBreakdown`), `tooltip(ref)` — дерево с ключевыми словами для вложенных
тултипов, `hoverInfo()` (шанс попадания %, ожидаемый урон, путь, предупреждения об OA), `characterSheet(id)`,
`inventory(id)`, `dialogue()`, `pendingRoll()`, `endScreen()`.

### 5.2 InputController (общий для всех скинов)
Скин передаёт сырые события: `pointerMove(pick)`, `pointerDown(pick, button, mods)`, `key(code)`, где
`pick = renderer.pick(x, y)`. Контроллер держит режим (`select | move | targeting(action) | dialogue`)
и публикует `OverlayState` для рендера и `cursor` для UI. Горячие клавиши: 1–0 — хотбар, Space — конец хода,
Esc — отмена, Tab — подсветка интерактива, C — лист персонажа, I — инвентарь, G — сцепка/расцепка, F9 — смена стиля.

```ts
interface OverlayState {
  selection: EntityId[]; hovered?: { entity?: EntityId; prop?: PropId };
  path?: { points: Vec3[]; reachableUpTo: number; total: number; warnOA: Vec3[] };
  aoe?: { shape: 'sphere' | 'cone' | 'line' | 'cube' | 'cylinder' | 'emanation'; origin: Vec3; dir?: Vec3; size: number; width?: number; valid: boolean; affected: EntityId[] };
  rangeRings: { center: Vec3; radius: number; kind: 'move' | 'action' }[];
  highlights: { entity?: EntityId; prop?: PropId; kind: 'ally' | 'enemy' | 'neutral' | 'interactable' | 'target' | 'invalid' }[];
  markers: { at: Vec3; kind: 'moveDest' | 'invalid' | 'jumpArc' }[];
}
```

### 5.3 Real-time-исследование
Ядро на `moveTo` считает путь, ставит **конечную** позицию и шлёт `moved` (путь + стоимость). `LivePositions`
в `game` интерполирует позицию по пути со скоростью ходьбы (4,5 м/с) — её рисуют рендер и UI. Новый клик
во время движения → `stop{at: текущая точка}` (ядро проверяет, что точка лежит на пути) → новый `moveTo`.
Попадание в зону-триггер проверяет `game` по живым позициям → команда `triggerZone`.

### 5.4 PresentationQueue
События из ядра ставятся в очередь. Рендер возвращает Promise «анимация закончена» (`Renderer.present`).
Ход ИИ и следующий шаг сценария ждут пустой очереди (с таймаутом 4 с на событие). UI обновляется сразу,
но числа урона и полосы HP отображаются синхронно с анимацией (по `seq`).

### 5.5 ИИ противников (`game/ai`)
```ts
interface AiBrain { decide(state: GameState, actorId: EntityId, ctx: { content: ContentBundle; map: CompiledMap }): Command[] }
```
Utility-ИИ: кандидаты (движение + атака, заклинание, рывок, лечение, отход) оцениваются по ожидаемому урону, шансу добить,
риску атак по возможности, ценности высоты и укрытия. Использует только `rules/queries` (без доступа к скрытому броску).
Команды ИИ проходят тот же `send`, что и команды игрока.

## 6. Карта (`MapDef` → `CompiledMap`)

```ts
interface MapDef {
  id: string; name: LocKey; size: { w: number; d: number }; cell: 0.5;
  brushes: { id: string; kind: 'floor' | 'platform' | 'ramp' | 'stairs' | 'wall' | 'pillar' | 'block' | 'rubble';
             min: Vec3; max: Vec3; rotY?: 0 | 90 | 180 | 270; material: string; tags?: string[] }[];
  props: { id: PropId; kind: string /* chest, barrel_oil, torch, door, ladder, statue, brazier, banner, crate, debris… */;
           pos: Vec3; rotY: number; blocks?: { min: Vec3; max: Vec3 }; interact?: ('open' | 'loot' | 'pickLock' | 'climb' | 'use')[];
           state?: PropState; hazardOnBreak?: string; lockDc?: number; lootTable?: string }[];
  spawns: { id: string; entityTemplate: string; pos: Vec3; facing: number; faction: Creature['faction']; hidden?: boolean }[];
  zones: { id: string; kind: 'trigger' | 'exit' | 'cameraBounds'; poly: Vec2[] }[];
  lighting: { timeOfDay: 'dawn' | 'day' | 'dusk' | 'night'; sunDir?: Vec3; fog?: number; mood?: string };
  climbLinks?: { from: Vec3; to: Vec3; kind: 'ladder' | 'jump' }[];
}
interface CompiledMap { def: MapDef; height: Float32Array; walkable: Uint8Array; cols: number; rows: number;
  blockers: { min: Vec3; max: Vec3; cover: 'half' | 'threeQuarters' | 'full'; propId?: PropId }[] }
```
Скины рисуют `brushes` и `props` своими ассетами и **могут добавлять любой не мешающий декор** (декор не влияет
на правила). Навигация — A* по сетке 0,5 м со сглаживанием. LOS и укрытия — лучи против `blockers` в 3D.

## 7. Рендер и скин (`@luprodo/render-core`)

```ts
// Ruling (B2): render-core не зависит от ui, поэтому SkinModule обобщён: SkinModule<TUi> с ui?: Partial<TUi>;
// UiLayoutId дублируется в render-core тем же объединением. camera.zoom(d>0) — ближе; rotate(deg>0) — вид поворачивается
// вправо на экране; pick/worldToScreen — CSS-пиксели относительно контейнера. OverlayHints (reachLength, cover, highGround)
// берутся из vm.hoverInfo() до тех пор, пока A7 не внесёт их в OverlayState.
interface SkinModule {
  id: 's1-painted-iso' | 's2-stylized-3d' | 's3-manhwa' | 's4-pixel-3d' | 's5-tabletop';
  title: LocKey; theme: { cssUrl: string; layout: UiLayoutId; fonts?: string[] };
  ui?: Partial<UiOverrides>;                 // замена отдельных компонентов UI (например, диалог-вебтун в S3)
  createRenderer(ctx: RendererContext): Renderer;
}
interface RendererContext { container: HTMLElement; session: GameSession; assetsBase: string; quality: 'low' | 'high' }
interface Renderer {
  init(): Promise<void>;                     // загрузка ассетов, построение сцены по CompiledMap
  sync(state: GameState): void;              // полная пересинхронизация (смена стиля, загрузка)
  present(events: GameEvent[]): Promise<void>;
  setOverlay(o: OverlayState): void;
  pick(x: number, y: number): { point?: Vec3; entity?: EntityId; prop?: PropId };
  worldToScreen(p: Vec3): { x: number; y: number; visible: boolean };
  camera: { focus(t: { entity?: EntityId; point?: Vec3 }, opts?: { instant?: boolean }): void; setMode(m: 'free' | 'tactical'): void; rotate(deg: number): void; zoom(d: number): void };
  resize(w: number, h: number): void; dispose(): void;
}
```
Рендер владеет своим RAF-циклом и читает `session.live` каждый кадр. Смена стиля: `dispose()` старого → `init()` и
`sync()` нового без изменения GameState.

## 8. UI (`@luprodo/ui`)

- Слоты: `PartyPanel, Hotbar, ResourceBar, InitiativeBar, CombatLog, Tooltip, FloatingText, DialogueView, RollView,
  CharacterSheet, Inventory, ReactionPrompt, TopBar, PauseMenu, EndScreen, LevelUpPreview, Toasts`.
- Раскладки `UiLayoutId`: `'bg3' | 'diablo' | 'webtoon' | 'pixel' | 'tabletop'` — CSS grid-areas + видимость слотов.
- Темы: CSS-переменные (`--ui-bg`, `--ui-frame`, `--ui-accent`, `--ui-font-title`, …) + `border-image` и
  фоновые текстуры. Компоненты не содержат цвета и шрифтов «зашитыми».
- `FloatingText` использует `renderer.worldToScreen` для привязки чисел урона к юнитам.
- Все тексты через `t(key, params)`. Ключи: `ui.*`, `rules.*`, `content.<pack>.<kind>.<id>.name|desc`, `story.*`.

## 9. Правки к схеме из документа 11

1. Пакеты контента: `core-srd521`, `original`, `homerules-bg3style`, `extended-2024` (D3), `campaign-stage0`.
   У каждой записи есть `source` и `license`.
2. `Distance` в данных — `{ ft }` или `{ m }`, компилятор приводит к метрам.
3. Диалоги — `DialogueDef` (узлы `line | choice | check | effect | end`). Проверки бросает ядро
   (`rules/story`), флаги и эффекты сюжета — `StoryEffect` (`setFlag`, `giveItem`, `startCombat{encounter, ambush}`,
   `removeEntity`, `xp`, `endScene`).
4. Мастерство оружия (Weapon Mastery) 2024 — 8 правил по §10 документа 11. Свойство привязано к оружию, право
   на использование — фича класса.

## 10. Debug API (для тестов и агентов)

`window.__luprodo = { session, send, state(), setSkin(id), jump(cp: 'start'|'dialogue'|'roll'|'combat'|'aoe'|'inventory'|'end'), seed }`.
URL-параметры: `?skin=s2-stylized-3d&seed=42&cp=combat&lang=ru&ui=1`.
Контрольные точки (`cp`) создаются детерминированным проигрыванием команд сценария, а не ручной правкой состояния.
