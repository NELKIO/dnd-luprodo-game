# 11. Рекомендации: data-driven система эффектов для нашего движка

Документ сводит уроки 02–10 в предложение архитектуры. Имена — **наши**, не Larian.
Типы — эскизы на TypeScript (язык схемы, не решение о движке; под любой движок их можно
сгенерировать из JSON Schema). Правила — SRD 5.2.1 / PHB 2024 (см. `docs/research/rules/*`).
Учтены решения из `docs/DECISIONS.md`:
- D3: паки `core-srd` / `extended`;
- D4: метры, 1,5 м = 5 фт;
- D6: уровни 1–20;
- D7: RU+EN с первого дня.

## 1. Что берём у BG3, а что нет

| Берём (работает) | Не берём (источник хрупкости) |
|---|---|
| «Всё — действие»: атака, заклинание, предмет, рывок идут через один конвейер (03) | Строковые DSL без типов (`IF(HasStatus('X')):…`): ошибки видны только в игре (02, 04) |
| Малый набор примитивов-эффектов: 12 функторов дают около 93% вызовов (04) | 130 типов бустов, включая UI, AI и звук, в одном пространстве (05) |
| Разделение **Modifier** (декларативный, пока жив источник) и **Effect** (одноразовый) (05) | Технические статусы как «клей»: около 2 000 скрытых статусов, очереди доп. атак, метки «уже сработало» (05, 06) |
| Условия, которые объясняют отказ (`ConditionResult` + `ConditionError`) и считают шанс для UI (04) | Апкаст копиями (941 запись) и N копий ресурсов (`Portent_1..20`) (03, 07) |
| Пассивки = модификаторы + триггеры, встроенные лимиты `OncePerTurn` (06) | Субъект «по умолчанию цель», `HasContextFlag`-ветвление внутри одной пассивки (04, 06) |
| Реакции на точках конвейера, эвристика «полезно ли предлагать» (06) | AI-логика внутри правил (`AI_ONLY:`, `not Player(context.Source)`) (04) |
| Группы статусов для иммунитетов и снятия, `StackId` (05) | «Save ends», собранный из `RemoveEvents` + `RemoveConditions` (05) |
| Именованные DC-ступени, таблицы по уровням, генерация описаний из данных (03, 07, 10) | Глубина наследования до 9 уровней, полная замена записи при патче (02) |
| Паки и порядок загрузки модулей с переопределением (02) | Неявные единицы (`18` = 60 фт без пометки) |

## 2. Слои

```
content/ (JSON|YAML, паки core-srd, extended, campaign)          ← пишут люди и ИИ
   │  zod-схемы → JSON Schema (автодополнение в редакторе)
   ▼
compiler: parse → validate → resolve extends/patch → link IDs → lint → bundle.json
   │  отчёт ошибок с путями (pack/file/id/field)
   ▼
rules runtime (детерминированный, без рендера)
   ├─ RollService (seeded RNG, d20-тесты, кости, преимущество)
   ├─ ModifierIndex (быстрый запрос «какие модификаторы применимы к броску X»)
   ├─ EventBus + ActionPipeline (окна реакций)
   ├─ EffectExecutor (закрытый набор эффектов)
   └─ ConditionEvaluator (fast / explain режимы)
   ▼
presentation: ViewModels (HitChance, RollBreakdown, Tooltip) · AI (читает правила, хранит свои hints отдельно)
```

## 3. Базовые типы

```ts
type Id<K extends string> = string & { __kind: K };
type ActionId = Id<'action'>; type StatusId = Id<'status'>; type FeatureId = Id<'feature'>;
type ResourceId = Id<'resource'>; type ListId = Id<'list'>; type LocKey = Id<'loc'>; type TagId = Id<'tag'>;

type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
type DamageType = 'acid'|'bludgeoning'|'cold'|'fire'|'force'|'lightning'|'necrotic'|'piercing'|'poison'|'psychic'|'radiant'|'slashing'|'thunder';

/** Дистанции: в данных можно писать {ft: 30}, компилятор переводит в метры по D4 (5 фт = 1,5 м). */
type Distance = { m: number } | { ft: number };

/** Субъект — всегда явно. Роли зависят от события. */
type Subject = 'self' | 'target' | 'source' | 'observer' | 'attacker' | 'defender' | 'caster';

/** Числовые выражения — AST, не строка. */
type ValueExpr =
  | number
  | { dice: string }                                  // '2d6', '1d8'
  | { abilityMod: Ability | 'spellcasting' | 'attack'; of?: Subject }
  | { pb: Subject }                                   // proficiency bonus
  | { level: 'character' | { class: string }; of?: Subject }
  | { table: Id<'scaleTable'>; by: 'characterLevel' | { classLevel: string } | 'slotLevel' }  // аналог LevelMapValue
  | { weaponDamage: 'main' | 'off' }
  | { sum: ValueExpr[] } | { mul: [ValueExpr, number] } | { half: ValueExpr } | { max: ValueExpr[] } | { min: ValueExpr[] }
  | { resourceDie: ResourceId };                      // кость Bardic Inspiration, Superiority

type DcExpr = number | { spellSave: Subject } | { formula: 'weaponMastery' | 'maneuver'; of?: Subject } | { tier: 'veryEasy'|'easy'|'medium'|'hard'|'veryHard'|'nearlyImpossible' };
```

## 4. Условия: AST с объяснением

```ts
type Condition =
  | { all: Condition[] } | { any: Condition[] } | { not: Condition }
  | { ref: Id<'conditionDef'> }                               // именованное макро-условие (без циклов)
  | Predicate;

type Predicate =
  | { p: 'hasStatus'; who: Subject; status: StatusId | { group: string } }
  | { p: 'hasCondition'; who: Subject; condition: ConditionName }       // 15 состояний 2024 + производные
  | { p: 'hasFeature'; who: Subject; feature: FeatureId }
  | { p: 'hasTag'; who: Subject; tag: TagId }
  | { p: 'relation'; a: Subject; b: Subject; is: 'self' | 'ally' | 'enemy' | 'neutral' }
  | { p: 'creatureType'; who: Subject; in: string[] }
  | { p: 'size'; who: Subject; cmp: '<=' | '>=' | '=='; size: Size; relativeTo?: Subject }
  | { p: 'hp'; who: Subject; cmp: '<' | '<=' | '>'; value: ValueExpr | { percent: number } }
  | { p: 'distance'; a: Subject; b: Subject; cmp: '<=' | '>'; d: Distance }
  | { p: 'wielding'; who: Subject; hand?: 'main' | 'off' | 'any'; weapon?: WeaponFilter; shield?: boolean }
  | { p: 'armor'; who: Subject; is: 'none' | 'light' | 'medium' | 'heavy' | 'notHeavy' }
  | { p: 'attack'; kind?: 'melee' | 'ranged'; via?: 'weapon' | 'spell' | 'unarmed' }      // payload события
  | { p: 'outcome'; is: 'hit' | 'miss' | 'crit' | 'saveFailed' | 'saveSucceeded' }
  | { p: 'rollHad'; mode: 'advantage' | 'disadvantage' }
  | { p: 'damageType'; in: DamageType[] }
  | { p: 'action'; tag?: string; id?: ActionId; isSpell?: boolean; spellLevelMin?: number }
  | { p: 'resource'; who: Subject; res: ResourceId; atLeast: number; level?: number }
  | { p: 'canReact' | 'canSee' | 'isConcentrating' | 'inCombat' | 'isOwnTurn'; who: Subject; target?: Subject }
  | { p: 'inHazard'; who: Subject; hazard?: Id<'hazard'> | { layer: 'ground' | 'cloud' } }
  | { p: 'allyAdjacentTo'; who: Subject; within: Distance; excludeIncapacitated: boolean }; // для Sneak Attack

type Reason = { code: string; who?: Subject; params?: Record<string, string | number> };  // code → loc-ключ
type CondResult = { ok: boolean; reasons: Reason[] };
// evaluate(cond, ctx, mode: 'fast' | 'explain'): CondResult
// 'fast' — short-circuit (горячий путь), 'explain' — собирает все причины (UI: «Нельзя: цель вне досягаемости, нет ячейки»)
```

Реестр предикатов задаёт сигнатуры и поля, которые предикат требует от контекста. Компилятор проверяет,
что предикат типа `outcome` используется только там, где событие несёт исход.

## 5. Эффекты (закрытый union)

```ts
type Effect =
  | { e: 'damage'; to?: Subject; amount: ValueExpr; type: DamageType | 'weapon'; magical?: boolean; crit?: 'double' | 'none' }
  | { e: 'heal'; to?: Subject; amount: ValueExpr }
  | { e: 'tempHp'; to?: Subject; amount: ValueExpr }
  | { e: 'applyStatus'; to?: Subject; status: StatusId; duration?: DurationSpec; level?: number }
  | { e: 'removeStatus'; from?: Subject; status: StatusId | { group: string }; count?: number }
  | { e: 'save'; who: Subject; ability: Ability; dc: DcExpr; onFail: Effect[]; onSuccess?: Effect[] }   // вложенный спас (Topple)
  | { e: 'adjustRoll'; add?: ValueExpr; setD20?: number; reroll?: 'one' | 'all'; keep?: 'new' | 'best' }  // только в окне afterRoll
  | { e: 'move'; who: Subject; kind: 'push' | 'pull' | 'teleport' | 'shift'; d: Distance; from?: Subject; provokes?: boolean }
  | { e: 'attack'; with: 'main' | 'off' | 'unarmed' | ActionId; target: Subject | 'chooseWithin'; within?: Distance; noAbilityModToDamage?: boolean }
  | { e: 'useAction'; action: ActionId; free: boolean; target?: Subject }            // аналог UseSpell
  | { e: 'resource'; who?: Subject; res: ResourceId; delta: ValueExpr; level?: number }
  | { e: 'hazard'; op: 'create'; hazard: Id<'hazard'>; at: Subject | 'point'; radius: Distance; duration?: DurationSpec }
  | { e: 'hazard'; op: 'transform'; reaction: 'ignite' | 'douse' | 'freeze' | 'melt' | 'electrify' | 'clear'; radius: Distance }
  | { e: 'summon'; creature: Id<'creature'>; count?: ValueExpr; duration?: DurationSpec; controlledBy: Subject }
  | { e: 'grantAction'; to?: Subject; action: ActionId; until: DurationSpec; uses?: number }   // вместо «статуса-открывашки»
  | { e: 'endConcentration'; who?: Subject }
  | { e: 'setFlag'; flag: Id<'flag'>; value: boolean | number | string }               // мост в сюжетный слой
  | { e: 'if'; cond: Condition; then: Effect[]; else?: Effect[] }
  | { e: 'chance'; percent: number; then: Effect[] };
```

Около 20 видов. Каждый эффект — чистая функция `(ctx) => StateDelta[]` + запись в журнал событий
(для лога боя и тестов).

## 6. Действия

```ts
type ActionDef = {
  id: ActionId; name: LocKey; description: LocKey; icon?: string;
  extends?: ActionId;                                  // максимум 2 уровня (линтер)
  tags: ('attack' | 'weapon' | 'spell' | 'cantrip' | 'item' | 'movement' | 'harmful')[];
  economy: 'action' | 'bonus' | 'reaction' | 'free' | { movement: Distance };
  costs?: { res: ResourceId; amount: number; level?: number | 'chosenSlot' }[];
  requires?: Condition;                                // доступность (+ объяснение в UI)
  targeting: Targeting;
  resolution:
    | { kind: 'attack'; attack: 'meleeWeapon' | 'rangedWeapon' | 'meleeSpell' | 'rangedSpell' | 'unarmed' }
    | { kind: 'save'; ability: Ability; dc: DcExpr }
    | { kind: 'check'; vs: { who: Subject; ability: Ability; skill?: string } }   // Shove, Grapple 2024 = save; контесты — редкость
    | { kind: 'auto' };
  outcomes: { always?: Effect[]; onHit?: Effect[]; onCrit?: Effect[]; onMiss?: Effect[]; onSaveFail?: Effect[]; onSaveSuccess?: Effect[] | 'half' };
  spell?: { level: number; school: string; components: ('V' | 'S' | 'M')[]; ritual?: boolean;
            concentration?: boolean; duration: DurationSpec;
            upcast?: { perSlotAbove: Partial<Record<'damageDice' | 'targets' | 'duration', string | number>> };
            cantripScaling?: { at: [5, 11, 17]; damageDice: string } };
  variants?: { id: string; name: LocKey; patch: Partial<ActionDef> }[];   // Chromatic Orb, формы Dragon's Breath
  limits?: { per: 'turn' | 'round' | 'shortRest' | 'longRest' | 'combat'; count: number } | { recharge: [number, number] };
  descriptionParams?: Record<string, ValueExpr | DurationSpec | Distance>; // [dmg], [range] — генерация текста
  presentation?: { anim?: string; vfx?: string; sfx?: string };          // отдельно от механики
};

type Targeting =
  | { type: 'self' }
  | { type: 'creature'; range: Distance | 'touch' | 'reach'; count?: ValueExpr; filter?: Condition; distinct?: boolean }
  | { type: 'point'; range: Distance }
  | { type: 'area'; shape: 'sphere' | 'cube' | 'cone' | 'line' | 'cylinder' | 'emanation'; size: Distance; width?: Distance;
      origin: 'self' | 'point'; range?: Distance; filter?: Condition };
```

## 7. Статусы и модификаторы

```ts
type DurationSpec =
  | { rounds: number }
  | { until: 'startOfTurn' | 'endOfTurn'; whose: Subject; which: 'current' | 'next' }     // «до конца вашего следующего хода»
  | { minutes: number } | { hours: number }
  | 'instant' | 'permanent' | 'concentration'
  | { untilRest: 'short' | 'long' };

type StatusDef = {
  id: StatusId; name: LocKey; description: LocKey; icon?: string;
  groups?: string[];                                   // 'condition', 'poison', 'charm', 'magical'…
  implies?: ConditionName[];                           // Paralyzed → ['incapacitated']
  modifiers?: Modifier[];
  triggers?: Trigger[];                                // onApply / onTurnStart / onTurnEnd / onRemove / onEvent
  endsOn?: ({ event: EventType; if?: Condition } | { saveAt: 'endOfTurn' | 'startOfTurn'; ability: Ability; dc: DcExpr })[];
  stacking?: { key?: string; policy: 'replace' | 'refresh' | 'ignore' | 'stackDuration' | 'stackInstances'; priority?: number };
  levels?: { max: number; onMax?: Effect[] };          // Exhaustion
  aura?: { radius: Distance; affects: Condition; apply: StatusId; los?: boolean };
  visibility?: { portrait?: boolean; log?: boolean; overhead?: boolean };   // UI отдельно от механики
};

type RollSelector =
  | { roll: 'attack'; side: 'by' | 'against'; attack?: 'melee' | 'ranged' | 'weapon' | 'spell' }   // BG3: AttackRoll / AttackTarget
  | { roll: 'save'; ability?: Ability | 'all' }
  | { roll: 'check'; ability?: Ability | 'all'; skill?: string }
  | { roll: 'd20Test' }                                // все d20-тесты: атаки, спасброски, проверки (Exhaustion)
  | { roll: 'initiative' } | { roll: 'deathSave' } | { roll: 'concentration' };

type Modifier = { when?: Condition } & (
  | { m: 'rollMode'; on: RollSelector; mode: 'advantage' | 'disadvantage' }
  | { m: 'rollBonus'; on: RollSelector; value: ValueExpr }               // Bless: {dice:'1d4'}
  | { m: 'autoResult'; on: RollSelector; result: 'fail' | 'success' }    // Paralyzed: Str/Dex saves fail
  | { m: 'critOnHit'; against: 'self'; within: Distance }                // «crit if within 5 ft»
  | { m: 'critRange'; min: number }
  | { m: 'ac'; add?: ValueExpr; formula?: { base: number; abilities: Ability[]; maxDex?: number } }
  | { m: 'resistance'; types: DamageType[] | 'all'; level: 'resist' | 'immune' | 'vulnerable' }
  | { m: 'conditionImmunity'; conditions: (ConditionName | StatusId | { group: string })[] }
  | { m: 'speed'; add?: Distance; multiply?: number; set?: Distance | 0 }
  | { m: 'movementCost'; multiply: number }                              // трудная местность
  | { m: 'resourceMax'; res: ResourceId; add: ValueExpr; level?: number }
  | { m: 'block'; what: 'actions' | 'reactions' | 'bonusActions' | 'movement' | 'speech' | 'spellcasting' }
  | { m: 'proficiency'; in: string[] } | { m: 'expertise'; in: string[] }
  | { m: 'ability'; ability: Ability; add?: number; setMin?: number; max?: number }
  | { m: 'hpMax'; add: ValueExpr }
  | { m: 'damageBonus'; on: { attack?: 'melee' | 'ranged' | 'weapon' | 'spell' }; value: ValueExpr; type?: DamageType }
  | { m: 'grant'; actions?: ActionId[]; reactions?: Id<'reaction'>[]; features?: FeatureId[] }
  | { m: 'sense'; sense: 'darkvision' | 'blindsight' | 'tremorsense' | 'truesight'; range: Distance }
  | { m: 'tag'; tags: TagId[] }
);
```

## 8. Фичи, триггеры, реакции

```ts
type EventType =
  | 'turnStart' | 'turnEnd' | 'roundStart' | 'combatStart' | 'combatEnd' | 'restShort' | 'restLong'
  | 'actionDeclared' | 'actionResolved' | 'attackRolled' | 'attackHit' | 'attackMissed' | 'saveRolled'
  | 'damageDealt' | 'damageTaken' | 'healed' | 'statusApplied' | 'statusRemoved'
  | 'moved' | 'leftReach' | 'enteredReach' | 'enteredHazard' | 'reducedToZero' | 'died';

type Trigger = {
  on: EventType;
  as?: 'actor' | 'target' | 'observer';               // роль владельца в событии (вместо OnDamage/OnDamaged)
  if?: Condition;
  do: Effect[];
  limit?: { per: 'attack' | 'turn' | 'round' | 'shortRest' | 'longRest' | 'combat'; count: number };
  cost?: { res: ResourceId; amount: number }[];
};

type FeatureDef = {
  id: FeatureId; name: LocKey; description: LocKey; source: 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'item' | 'status';
  modifiers?: Modifier[];
  triggers?: Trigger[];
  grants?: { actions?: ActionId[]; reactions?: Id<'reaction'>[]; resources?: { res: ResourceId; max: ValueExpr }[] };
  toggle?: { defaultOn: boolean; group?: string };     // Great Weapon Master: модификаторы с when: {toggle}
  hidden?: boolean;
};

type PipelineWindow =
  | 'beforeAction'    // Counterspell
  | 'afterRoll'       // Shield, Bardic Inspiration, Heroic Inspiration, Lucky, Portent
  | 'onHit'           // Divine Smite, Sneak Attack, Weapon Mastery
  | 'beforeDamage'    // Uncanny Dodge, Deflect Attacks
  | 'afterDamage'     // Hellish Rebuke
  | 'leftReach' | 'enteredReach' | 'reducedToZero';

type ReactionDef = {
  id: Id<'reaction'>; name: LocKey; window: PipelineWindow;
  scope: 'self' | { observerWithin: Distance; canSee?: boolean };
  if: Condition;
  cost: { res: ResourceId; amount: number; level?: number | 'chosenSlot' }[];  // 'reaction' — просто ресурс
  prompt: 'ask' | 'auto' | 'off';                     // дефолт; игрок переопределяет на персонажа
  usefulness?: 'changesOutcome' | 'always';           // не спрашивать, если −5 к атаке ничего не меняет
  do: Effect[];
  limit?: Trigger['limit'];
};
```

### Конвейер действия (контракт runtime)

```
declare(action, targets)
  → validate(requires, costs, targeting)              [explain → UI]
  → window beforeAction                                [Counterspell]
  → payCosts
  → for each target:
       roll (attack | save | check) → window afterRoll [Shield, Inspiration]
       outcome → window onHit                          [Smite, Sneak Attack, Mastery]
       compute damage → window beforeDamage → apply → window afterDamage
       outcomes.* effects
  → events actionResolved; concentration; limits++
```

Реакции собираются из всех подписчиков окна в порядке инициативы. Каждая проверяется (`if`, `limit`,
`cost`, `usefulness`) и предлагается по `prompt`. В мультиплеере решает владелец персонажа, с таймаутом
→ значение по умолчанию.

## 9. Ресурсы и прогрессия

```ts
type ResourceDef = {
  id: ResourceId; name: LocKey;
  max: ValueExpr;                                     // из класса или уровня; может быть 0
  recharge: 'turn' | 'shortRest' | 'longRest' | 'never' | { dawn: true } | { roll: string; on: number[] };
  levels?: number;                                    // ячейки 1–9
  die?: string | { table: Id<'scaleTable'> };         // d6 → d8 → d10 → d12 (Bardic Inspiration)
  scope?: 'character' | 'party';
  ui?: { panel: boolean; hidden?: boolean };
};

type ClassDef = {
  id: string; hitDie: 6 | 8 | 10 | 12; primary: Ability[]; saves: [Ability, Ability];
  proficiencies: { armor: string[]; weapons: string[]; tools?: string[]; skills: { choose: number; from: ListId } };
  spellcasting?: { ability: Ability; progression: 'full' | 'half' | 'third' | 'pact'; prepared: 'list' | 'book' | 'known' };
  subclassLevel: 3;                                   // 2024: у всех классов
  levels: { level: number; grants?: Grant[]; choices?: Choice[] }[];   // 1..20
  multiclass?: { requires: Condition; proficiencies: Partial<ClassDef['proficiencies']> };
};

type Grant = { feature: FeatureId } | { resource: ResourceId; max: ValueExpr } | { action: ActionId } | { modifier: Modifier };

type Choice =
  | { c: 'feature'; from: ListId; count: number; id: string; replaceOn?: 'levelUp' | 'longRest' }   // Fighting Style (feat 2024), Invocations, Maneuvers
  | { c: 'spells'; from: ListId; count: number; maxLevel?: number; prepared?: boolean }
  | { c: 'skills' | 'expertise'; from: ListId; count: number }
  | { c: 'abilityScoreImprovement' }                  // ASI или фит (2024: «General Feat»)
  | { c: 'subclass' }
  | { c: 'weaponMastery'; count: ValueExpr; kinds: WeaponFilter; swapOn: 'longRest' };

type BackgroundDef = { id: string; abilities: [Ability, Ability, Ability]; originFeat: FeatureId;   // +2/+1 или +1/+1/+1 из трёх
                       skills: [string, string]; tool: string; equipment: { packages: ListId[]; orGold: number } };
type SpeciesDef = { id: string; size: Size[]; speed: Distance; traits: FeatureId[]; lineage?: { from: ListId } };
```

`scaleTable` — аналог `LevelMapValues`, но на 1–20 (D6) и с явными точками: заговоры 5/11/17, Sneak Attack
`ceil(level/2)d6`, Rage Damage, Martial Arts.

## 10. D&D 2024 в этой модели (проверка выразительности)

### Weapon Mastery: 8 свойств — 8 правил, а не 8 × N действий

Мастерство — свойство **вида оружия** (`WeaponDef.mastery`). Персонаж открывает его выбором
`weaponMastery`. Движок добавляет к атаке оружием с открытым мастерством соответствующий триггер:

```yaml
- id: mastery.topple      # Опрокидывающее
  on: attackHit
  as: actor
  if: { p: attack, via: weapon }
  do:
    - e: save
      who: target
      ability: con
      dc: { formula: weaponMastery }      # 8 + мод. атаки + PB
      onFail: [ { e: applyStatus, to: target, status: prone } ]
- id: mastery.graze       # Секущее
  on: attackMissed
  as: actor
  do: [ { e: damage, to: target, amount: { abilityMod: attack }, type: weapon } ]
- id: mastery.vex         # Отвлекающее (попадание с уроном)
  on: damageDealt
  as: actor
  if: { p: attack, via: weapon }
  do: [ { e: applyStatus, to: self, status: vexAdvantage, duration: { until: endOfTurn, whose: self, which: next } } ]
  # vexAdvantage — rollMode advantage, when: target == помеченная цель; снимается после следующей атаки
- id: mastery.sap         # Ослабляющее
  on: attackHit
  do: [ { e: applyStatus, to: target, status: sapped, duration: { until: startOfTurn, whose: source, which: next } } ]
- id: mastery.slow        # Замедляющее (попадание с уроном); не стакается выше −10 фт → stacking.policy: refresh
  on: damageDealt
  as: actor
  if: { p: attack, via: weapon }
  do: [ { e: applyStatus, to: target, status: slowed10, duration: { until: startOfTurn, whose: self, which: next } } ]
- id: mastery.push        # Отталкивающее, Large и меньше
  on: attackHit
  if: { p: size, who: target, cmp: '<=', size: large }
  do: [ { e: move, who: target, kind: push, d: { ft: 10 }, from: self } ]
- id: mastery.cleave      # Прорубающее, раз в ход
  on: attackHit
  if: { p: attack, kind: melee, via: weapon }
  limit: { per: turn, count: 1 }
  do: [ { e: attack, with: main, target: chooseWithin, within: { ft: 5 }, noAbilityModToDamage: true } ]
  # chooseWithin: второе существо в 5 фт от первой цели И в вашей досягаемости; мод. характеристики — только если отрицательный
- id: mastery.nick        # Быстрое — модификатор экономики, не триггер
  modifier: { m: grant, actions: [ lightOffhandAttackAsPartOfAttack ] }
```

BG3-аналог (`Target_Topple using Target_MainHandAttack` + `OncePerShortRest`) — отдельное действие.
В 2024 это **бесплатная надбавка к каждому удару**. Наша модель выражает это без новых сущностей.

### Состояния 2024 как `StatusDef` (сокращённо)

| Состояние | Модификаторы / правила |
|---|---|
| Blinded | `rollMode dis {attack by}`, `rollMode adv {attack against}`, автопровал проверок, требующих зрения (предикат `canSee`) |
| Charmed | `block` атак по очаровавшему (`when` relation), `rollMode adv` социальных проверок очаровавшего |
| Deafened | автопровал проверок слуха (в BG3 отсутствует) |
| Exhaustion | `levels: {max: 6, onMax: [death]}`, `rollBonus {d20Test} = −2 × level`, `speed add = −5 фт × level`; длинный отдых: −1 уровень |
| Frightened | `rollMode dis {attack by; check}` при `canSee(source)`; запрет движения **к** источнику (предикат на перемещение, а не `block movement`, как в BG3) |
| Grappled | `speed set 0`; `rollMode dis` на атаки по всем, кроме схватившего; схвативший тащит (движение ×2). Источник и escape DC — параметры экземпляра статуса (`source`, `escapeDc`); побег — действие-проверка Str (Athletics) или Dex (Acrobatics) |
| Incapacitated | `block actions, bonusActions, reactions`; концентрация рвётся; `rollMode dis` на инициативу |
| Invisible | `rollMode adv {initiative}`; `adv/dis` для атак при невидимости наблюдателя (`canSee`) |
| Paralyzed / Stunned / Unconscious / Petrified | `implies: [incapacitated]` + свои модификаторы (`autoResult fail` на Str/Dex, `critOnHit within 5 фт`, `resistance all` у Petrified) |
| Poisoned | `rollMode dis {attack by; check}` |
| Prone | `rollMode dis {attack by}`; `rollMode adv` для атак по цели в пределах 5 фт и `dis` дальше; подъём = половина скорости (как поле статуса, а не 8 `IF`-веток) |
| Restrained | `speed set 0`, `rollMode dis {attack by}`, `adv {attack against}`, `dis {save dex}` |

### Прочее

- **Heroic Inspiration** — `ResourceDef {max:1, recharge:'never', scope:'character'}`. Реакция-окно `afterRoll` с `prompt:'ask'`:
  `adjustRoll {reroll:'one', keep:'new'}`. Human получает её на `restLong`.
- **Opportunity Attack** — `ReactionDef {window:'leftReach', cost: reaction, do:[attack main]}`, `prompt:'auto'` по умолчанию.
- **Concentration** — встроенный механизм runtime: одна на существо; `damageTaken` → спас Con DC `max(10, ⌊dmg/2⌋)`
  (максимум 30, 2024); `incapacitated` → конец. Статусы помечаются `duration:'concentration'` и снимаются при разрыве.
- **Масштаб заговоров** — `cantripScaling {at:[5,11,17]}` по уровню персонажа.

## 11. Валидация контента

Компилятор (`content build`) выполняет проверки:
1. **Схема** — zod (TS-first) → экспорт JSON Schema для автодополнения в VS Code. Неизвестные поля — ошибка.
2. **Ссылки** — каждый `StatusId`, `ActionId`, `ListId`, `ResourceId`, `TagId`, `flag` существует в загруженных паках.
   Паки объявляют зависимости (`extended` → `core-srd`).
3. **Типы контекста** — предикат или эффект допустим в данном месте:
   - `outcome` есть только у событий атаки или спасброска;
   - `adjustRoll` возможен только в окне `afterRoll`.
4. **Наследование** — `extends` глубиной не больше 2, без циклов. `patch` из другого пака — только по явному id
   с отчётом «что переопределено».
5. **Локализация** — каждый `LocKey` есть в RU и EN (D7). Плейсхолдеры `{dmg}` в тексте совпадают
   с `descriptionParams`. Ссылки-термины `{status:prone}` резолвятся.
6. **Лицензии** — у пака `license` (`CC-BY-4.0` для `core-srd`). Линтер запрещает ссылки `core-srd` → `extended` (D3).
7. **Здравый смысл**:
   - статус без способа закончиться (нет `duration` и `endsOn`) — предупреждение;
   - реакция без стоимости или лимита — предупреждение;
   - недостижимые фичи — предупреждение.

## 12. Тесты

| Уровень | Что | Как |
|---|---|---|
| Примитивы | Каждый `Effect`, `Modifier`, `Predicate` | Unit-тесты на фикстурах (`dummy`-существа) |
| Правила | Цитаты SRD как тест-кейсы: «Prone: атака в пределах 5 фт с преимуществом» | Сценарий → ожидаемый `RollBreakdown` |
| Контент-smoke | **Каждое** действие из бандла исполняется на тестовой арене без исключений; каждый статус накладывается и снимается, модификаторы возвращаются к базе | Автогенерация по бандлу (у BG3 такие ошибки доходят до игроков) |
| Golden | Скриптованные бои с фиксированным seed → снапшот журнала событий | Дифф при изменениях правил или контента |
| Свойства | Инварианты: HP ∈ [0, max]; ресурсы ∈ [0, max]; после `remove` статуса модификаторов нет; повтор seed даёт тот же лог | property-based (fast-check) |
| Баланс | Симуляции DPR и выживаемости по уровням 1–20 | Отчёт-регрессия, не пороговые тесты |

## 13. Таблица соответствия BG3 → наше

| BG3 | Наше |
|---|---|
| `SpellData` (+`SpellType`) | `ActionDef` (+`targeting`, `resolution`) |
| `SpellRoll` + `SpellSuccess` / `SpellFail` | `resolution` + `outcomes.onHit / onMiss / onSaveFail / onSaveSuccess` |
| `SpellProperties` | `outcomes.always` |
| `*_N` апкаст-копии, `RootSpellID` | `spell.upcast.perSlotAbove` |
| `ContainerSpells` | `variants[]` |
| Functors (строки) | `Effect` (union) |
| Conditions (Lua-строки) | `Condition` (AST) + `conditionDefs` |
| `StatusData` (`BOOST`…) | `StatusDef` |
| `Boosts` | `Modifier[]` (`when`) |
| `RemoveEvents` + `RemoveConditions` | `duration` + `endsOn` (в т.ч. `saveAt`) |
| `StackId` / `StackType` / `StackPriority` | `stacking { key, policy, priority }` |
| `StatusGroups` | `groups` + `implies` |
| `PassiveData` (`Boosts` / `StatsFunctors`) | `FeatureDef` (`modifiers` / `triggers`) |
| `OncePerTurn` и др. в `Properties` | `Trigger.limit` |
| `InterruptData` | `ReactionDef` (`window`, `scope`, `prompt`, `usefulness`) |
| `ActionResourceDefinitions` | `ResourceDef` |
| `Progressions` + Selectors | `ClassDef.levels[] { grants, choices }` |
| `LevelMapValues` | `scaleTable` (1–20) |
| Weapon actions (`UnlockSpell` на оружии) | `WeaponDef.mastery` + выбор `weaponMastery` |
| Surface templates | `HazardDef` |
| `DifficultyClasses` | `DcExpr.tier` |
| Osiris goals | `storyRules` (события + таблицы фактов) |
| `AI_ONLY:` / `AI_IGNORE:` | Отдельный слой `aiHints` |

## 14. План внедрения (фазы)

1. **Ядро правил**:
   - Dice/RNG с seed, d20-тест с преимуществом и помехой;
   - `ValueExpr`, `Condition` (fast и explain), `ModifierIndex`, `EventBus`;
   - компилятор контента со схемой и ссылками.
   - Тесты примитивов.
2. **Боевой срез**:
   - атака оружием, урон и крит, 15 состояний, концентрация;
   - Opportunity Attack, ресурсы хода;
   - 8 Weapon Mastery;
   - 1–2 класса до 5-го уровня (Fighter, Rogue).
   - Golden-тесты боёв.
3. **Магия**: save- и attack-заклинания, области, апкаст, ритуалы, реакции (Shield, Counterspell), ячейки по таблице кастера.
4. **Прогрессия 1–20**: все классы `core-srd`, предыстории и виды 2024, фиты, мультикласс.
5. **Предметы и окружение**: магические предметы на том же словаре, `HazardDef` и минимальная «химия».
6. **Сюжетный слой**: диалоговый граф на тех же `Condition` и `Effect`, флаги с декларацией, `storyRules`.

Ориентир по объёму: в BG3 15,7 тыс. stats-записей, из них «классическое» ядро — несколько тысяч.
С параметризацией (апкаст, варианты, мастерство, ресурсы-кости) у нас тот же охват уложится примерно
в 3–5 раз меньшее число записей.
