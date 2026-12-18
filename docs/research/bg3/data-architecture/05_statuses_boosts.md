# 05. Статусы (`StatusData`) и бусты (`Boosts`)

Статус в BG3 — **универсальный контейнер временного (или бессрочного) состояния**. Через статусы
реализованы D&D-состояния, баффы и дебаффы, концентрационные эффекты, ауры, поверхности, формы,
а также служебная «склейка» между механиками. Записей: 4 443.

## 1. `StatusType`: движковые типы

| StatusType | Кол-во | Смысл / особые поля |
|---|---:|---|
| `BOOST` | 3503 | Универсальный: `Boosts` + функторы + `Passives`. Сюда относятся почти все D&D-состояния (POISONED, BLINDED, FRIGHTENED, RESTRAINED, CHARMED) и баффы |
| `POLYMORPHED` | 389 | Смена облика или шаблона: `TemplateID` (253), `Rules` (91, ссылка на правила `Shapeshift`). Wild Shape, Disguise Self, превращения |
| `EFFECT` | 363 | Чисто визуальный (`BeamEffect` и т.п.), без механики |
| `INCAPACITATED` | 122 | Движок запрещает действия; есть `FreezeTime` и анимации. Примеры: HOLD_PERSON, STUNNED, PARALYZED, PETRIFIED, SLEEPING, KNOCKED_OUT |
| `INVISIBLE` | 20 | Невидимость (движок: видимость и таргетинг) |
| `KNOCKED_DOWN` | 19 | Лежачее положение: PRONE, UNCONSCIOUS |
| `DOWNED` | 14 | 0 HP: `StableRoll` и `StableRollDC`, `NumStableSuccess` и `NumStableFailed`, `OnSuccess`, `OnRollsFailed` |
| `FEAR` | 9 | Бегство (AI-поведение) |
| `HEAL` | 2 | `HealStat`, `HealType`, `HealValue` |
| `SNEAKING`, `DEACTIVATED` | 1 и 1 | Скрытность; выключенный объект |

Вывод: **движковых** типов мало (около 11), и они нужны там, где эффект требует кода: анимации, AI,
блокировки действий, death saves. Всё «табличное» описывается через `BOOST`.

## 2. Анатомия статуса

| Группа | Поля |
|---|---|
| Идентичность | `StatusType`, `StackId`, `StackType`, `StackPriority`, `StatusGroups` (`SG_*`) |
| Постоянный эффект | `Boosts` (модификаторы, пока статус висит), `Passives` (подключает пассивки: 482 статуса) |
| Жизненный цикл | `OnApplyFunctors`, `OnApplyRoll`, `OnApplySuccess` и `OnApplyFail`, `TickType` и `TickFunctors`, `OnTickRoll`, `OnTickSuccess` и `OnTickFail`, `OnRemoveFunctors` |
| Снятие | `RemoveEvents` (на каких событиях проверять) + `RemoveConditions` (если истинно, статус снимается); `Duration` задаётся при наложении |
| Аура | `AuraRadius`, `AuraStatuses` (функторы применяются к попавшим в радиус), `AuraFlags` (`ShouldCheckLOS`) |
| Флаги | `StatusPropertyFlags`, `SurfaceChange` (горящий поджигает поверхность) |
| Тултипы | `TooltipSave`, `TooltipDamage`, `DescriptionParams` |

### Жизненный цикл (по данным)

```
ApplyStatus(STATUS, chance, duration)
  → проверка иммунитетов (StatusImmunity(STATUS | SG_*)) и стека (StackId/StackType/StackPriority)
  → [OnApplyRoll → OnApplySuccess | OnApplyFail]
  → OnApplyFunctors; Boosts и Passives активны
  → каждый TickType (StartTurn | EndTurn | StartRound | EndRound): TickFunctors, [OnTickRoll → OnTickSuccess|Fail], duration--
  → на каждом событии из RemoveEvents: проверить RemoveConditions
  → OnRemoveFunctors (с context RemoveCause: TimeOut | Condition | Death | …)
```

- `duration` считается в ходах (раундах): `-1` означает бессрочно, `0` означает мгновенное применение.
- `TickType`: EndTurn 195, StartTurn 183, StartRound 7, EndRound 5.
- Флаг `TickingWithSource` (58) переносит тик на ход **источника**. Это реализует D&D-формулировку
  «до конца следующего хода заклинателя» (так устроены FRIGHTENED и SPIRIT_GUARDIANS_RADIANT).
- `RemoveEvents`:

  | Событие | Кол-во |
  |---|---:|
  | `OnTurn` | 92 |
  | `OnDamage` | 79 |
  | `OnStatusRemoved` | 69 |
  | `OnStatusApplied` | 68 |
  | `OnSpellCast` | 45 |
  | `OnAttacked` | 37 |
  | `OnAttack` | 35 |
  | `OnCombatEnded` | 32 |
  | `OnObscurityChanged` | 15 |
  | `OnHeal` | 14 |
  | `OnSourceDeath` | 13 |
  | `OnMove` | 8 |
  | `OnEquip` и `OnUnequip` | 7 и 6 |

### Пример: «save ends» без отдельного механизма (HOLD_PERSON, сокращено)

```text
StatusType = INCAPACITATED;  TickType = EndTurn
Boosts = AbilityFailedSavingThrow(Strength);AbilityFailedSavingThrow(Dexterity);
         CriticalHit(AttackTarget,Success,Always,3);Advantage(AttackTarget);ActionResourceBlock(Movement)
RemoveEvents = OnTurn;   RemoveConditions = SavingThrow(Ability.Wisdom, SourceSpellDC())
StatusGroups = SG_Incapacitated;SG_Condition;SG_Paralyzed;   OnApplyFunctors = BreakConcentration()
```

«Повторный спасбросок в конце хода» здесь получается из `RemoveEvents=OnTurn` и условия-спасброска.
Правило «крит при попадании в пределах 5 фт» выражено как `CriticalHit(...,Always,3)` (3 м).

### Пример: аура (Spirit Guardians)

`SPIRIT_GUARDIANS_RADIANT_AURA` (на кастере) задаёт `AuraRadius = 3` и
`AuraStatuses = TARGET:IF(Enemy() and not Dead()…):ApplyStatus(SPIRIT_GUARDIANS_RADIANT,100,-1)`. Устроено это так:
- Дочерний статус на врагах накладывает `ActionResourceConsumeMultiplier(Movement,2,0)`, то есть трудную местность.
- `OnApplyRoll` и `OnTickRoll` содержат `not SavingThrow(Ability.Wisdom, SourceSpellDC())`.
- `OnApply/OnTick Success/Fail` наносят урон 3d8 или половину.
- Ограничение «урон один раз за ход» сделано **служебным статусом** `SPIRIT_GUARDIANS_DAMAGE_RECEIVED`.
  Это типичный BG3-паттерн: лимит частоты реализуется технической меткой-статусом.

### Пример: DOWNED (0 HP)

Поля: `StableRoll = 1d20`, `StableRollDC = 10`, `NumStableSuccess = 3`, `NumStableFailed = 3`,
`OnSuccess = RegainHitPoints(1)`, `OnRollsFailed = ApplyStatus(DYING,100,-1)`. В `Boosts` заданы автопровал
Str и Dex, авто-крит вблизи и `StatusImmunity(SG_Condition)`. Отклонение от 5e: три успеха поднимают
персонажа с 1 HP, а не стабилизируют на 0.

## 3. Стекинг

- `StackId` задаёт «слот» эффекта, всего 1 495 разных значений. Статусы с одинаковым `StackId`
  взаимоисключают друг друга. Пример: INVISIBLE и GREATER_INVISIBILITY делят `StackId = INVISIBILITY`.
- `StackPriority` определяет, кто из статусов одного слота остаётся (пример: у HASTE стоит 10).
- `StackType` (перечисление):

  | StackType | Кол-во | Поведение |
  |---|---:|---|
  | `Overwrite` | 90 | Новое наложение заменяет старое или обновляет длительность; судя по данным, это поведение по умолчанию |
  | `Ignore` | 71 | Повторное наложение игнорируется |
  | `Additive` | 29 | Длительности складываются (дренажи характеристик, проклятия) |
  | `Stack` | 5 | Несколько экземпляров |
  | `Deactivate`, `Variable` | 0 | Есть в перечислении, в данных не используются |

  Явное значение `StackType` задано лишь у 202 статусов.
- Правило 5e «одноимённые эффекты не складываются» в BG3 реализуется именно через `StackId`.

## 4. `StatusGroups` и флаги

`StatusGroups` — **теги-группы** для массовых операций, таких как `RemoveStatus(SG_Poisoned)` и
`StatusImmunity(SG_Charmed)`, и для условий (`StatusHasStatusGroup`). Самые частые:

| Группа | Кол-во |
|---|---:|
| `SG_RemoveOnRespec` | 220 |
| `SG_Condition` | 85 |
| `SG_Cursed` | 41 |
| `SG_Incapacitated` | 35 |
| `SG_Polymorph` | 24 |
| `SG_Disease` | 22 |
| `SG_Surface` | 21 |
| `SG_Poisoned` | 21 |
| `SG_Rage` | 18 |
| `SG_Restrained` | 17 |
| `SG_Charmed` | 17 |
| `SG_Unconscious` | 14 |
| `SG_WeaponCoating` | 10 |
| `SG_Paralyzed` | 8 |
| `SG_Frightened` | 7 |

Группы `SG_Prone`, `SG_Blinded`, `SG_Stunned`, `SG_Petrified` и `SG_Exhausted` встречаются по 1–5 раз.

`StatusPropertyFlags` (самые частые) в основном отвечают за **видимость в UI**:

| Флаг | Кол-во |
|---|---:|
| `DisableCombatlog` | 1224 |
| `DisableOverhead` | 1190 |
| `DisablePortraitIndicator` | 1088 |
| `IgnoreResting` | 320 |
| `ApplyToDead` | 289 |
| `InitiateCombat` | 122 |
| `BringIntoCombat` | 87 |
| `TickingWithSource` | 58 |
| `LoseControl` | 32 |
| `FreezeDuration` | 28 |
| `MultiplyEffectsByDuration` | 19 |
| `IsInvulnerable` | 15 |
| `NonExtendable` | 10 |

Важная метрика: **1 965 статусов полностью скрыты от игрока**. Ещё 276 статусов названы `*_TECHNICAL`,
68 — `AI_HELPER_*`. То есть почти половина статусов — это служебная «склейка»:
- флаги «уже сработало в этом ходу»;
- очереди доп. атак;
- метки для AI.

## 5. D&D-состояния в BG3 (сопоставление с SRD 5.2 / 2024)

| Состояние 2024 | В BG3 | Реализация и отклонения |
|---|---|---|
| Blinded | `BLINDED` (BOOST) | `Disadvantage(AttackRoll)`, `Advantage(AttackTarget)`, `SightRangeMaximum(3)`. Близко к правилам |
| Charmed | `CHARMED` (BOOST) | `CannotHarmCauseEntity(CannotHarmCharmer)`, `Advantage(SourceDialogue,Charisma)`. Близко |
| Deafened | нет | В ядре отсутствует |
| Exhaustion | `EXHAUSTED` | Пустой плейсхолдер без бустов. Уровней 2024 нет: в 2024 каждый уровень даёт −2 к d20-тестам и −5 фт скорости, на 6-м уровне смерть |
| Frightened | `FRIGHTENED` (BOOST) | `Disadvantage(AllAbilities)` и `Disadvantage(AttackRoll)`, `ActionResourceBlock(Movement)` — движение заблокировано целиком, а не только «ближе к источнику»; `TickingWithSource`, `RemoveEvents=OnSourceDeath` |
| Grappled | `GRAPPLED` (INCAPACITATED) | Сюжетный «захват монстром» (`Invulnerable`, `DialogueBlock`), а не правило 5e |
| Incapacitated | движковый тип и `SG_Incapacitated` | Отдельного статуса нет; это **свойство** других статусов |
| Invisible | `INVISIBLE` (тип INVISIBLE) | `Invisibility()`, `Advantage(AttackRoll)`. Снимается на атаку или каст через `RemoveEvents` и `RemoveConditions` |
| Paralyzed | `PARALYZED` (INCAPACITATED) | Автопровал Str и Dex, `Advantage(AttackTarget)`, авто-крит в пределах 3 м, блок движения. Соответствует |
| Petrified | `PETRIFIED` (INCAPACITATED) | Набор `Resistance(*,Resistant)`. Близко |
| Poisoned | `POISONED` (BOOST) | `Disadvantage(AttackRoll)`, `Disadvantage(AllAbilities)`. Соответствует |
| Prone | `PRONE` (KNOCKED_DOWN) | **Отклонение**: `Disadvantage` на спасы Str и Dex вместо помехи на атаки лежащего; дальних помех нет. Подъём стоит 50% движения; логика подъёма размазана по `OnRemoveFunctors` (около 8 `IF`-веток на комбинации фитов) |
| Restrained | `RESTRAINED` (BOOST) | `Advantage(AttackTarget)`, `Disadvantage(AttackRoll)`, `Disadvantage(SavingThrow,Dexterity)`, блок движения. Соответствует |
| Stunned | `STUNNED` (INCAPACITATED) | Автопровал Str и Dex, `Advantage(AttackTarget)`, `BreakConcentration()`. Соответствует |
| Unconscious | `UNCONSCIOUS` (KNOCKED_DOWN), а также `SLEEPING`, `KNOCKED_OUT` (INCAPACITATED) | Три статуса под разные причины |

Наш справочник правил по состояниям: `docs/research/rules/03_conditions.md`.

## 6. Бусты (`Boosts`): каталог модификаторов

Буст — это **декларативный модификатор, активный, пока существует его источник**. Источники бустов:
- `StatusData.Boosts`;
- `PassiveData.Boosts`, с фильтрами `BoostContext` и `BoostConditions`;
- `Character.DefaultBoosts` и `Object.DefaultBoosts`;
- `Weapon` и `Armor`: `DefaultBoosts`, `BoostsOnEquipMainHand`, `BoostsOnEquipOffHand`;
- узлы `Progressions` (поле `Boosts`).

Синтаксис: `Name(args)` через `;`. Условная форма — `IF(cond):Boost(...)` (пример у PRONE:
`IF(not DistanceToTargetGreaterThan(3)):Advantage(AttackTarget)`). Всего около 130 типов.

| Категория | Бусты (кол-во) |
|---|---|
| Выдача возможностей | `UnlockSpell` 1226, `UnlockInterrupt` 194, `UnlockSpellVariant` 90, `AttackSpellOverride` 32, `Tag` 213, `Proficiency` 80 |
| Броски | `Advantage` 317 и `Disadvantage` 296 (цели: `AttackRoll`, `AttackTarget` — атаки **по** носителю, `SavingThrow,X`, `AllSavingThrows`, `Ability,X`, `AllAbilities`, `Skill,X`, `Concentration`, `DeathSavingThrow`, `SourceDialogue`), `RollBonus` 306 (`RollBonus(Attack,1d4)`; цели: SavingThrow, Attack, SkillCheck, RawAbility, конкретные типы атак, DeathSavingThrow), `AbilityFailedSavingThrow` 69, `CriticalHit` 83, `ReduceCriticalAttackThreshold` 14, `Reroll` 15, `MinimumRollResult` 12, `Initiative` 22, `SpellSaveDC` 23, `WeaponAttackRollBonus` 15 |
| Характеристики | `Ability` 349, `ProficiencyBonus` 341 (владение спасброском или навыком: `ProficiencyBonus(SavingThrow,Constitution)` 188, `ProficiencyBonus(Skill,X)` 153), `Skill` 106, `ExpertiseBonus` 6, `AbilityOverrideMinimum` 22 (пояс силы), `IncreaseMaxHP` 87, `TemporaryHP` 72 |
| Защита | `Resistance` 571 (`Resistance(Fire,Resistant/Immune/Vulnerable)`), `StatusImmunity` 328, `AC` 109, `ACOverrideFormula` 5 (Mage Armor: `13 + Dex`), `DamageReduction` 55, `Invulnerable` 27, `RedirectDamage` 9 |
| Урон | `WeaponProperty` 166, `WeaponEnchantment` 107, `CharacterWeaponDamage` 90, `WeaponDamage` 87, `DamageBonus` 85, `CharacterUnarmedDamage` 40, `IgnoreResistance` 19, `CriticalDamageOnHit` 13, `WeaponDamageDieOverride` 4 |
| Ресурсы и действия | `ActionResource` 227 (`ActionResource(Movement,9,0)` у HASTE), `ActionResourceBlock` 195, `BlockRegainHP` 187, `BlockSpellCast` 40, `ActionResourceOverride` 20, `MovementSpeedLimit` 19, `ActionResourceMultiplier` 17, `ActionResourceConsumeMultiplier` 14, `BlockVerbalComponent` 7 |
| Восприятие и мир | `DetectDisturbancesBlock` 76, `DarkvisionRangeMin` 27, `ActiveCharacterLight` 24, `GameplayLight` 24, `SightRangeOverride` 13, `Invisibility` 8 |
| Служебные | `Attribute` 114 (`Grounded`, `ForceMainhandAlternativeEquipBones`…), `DialogueBlock` 43, `AiArchetypeOverride` 41, `FactionOverride` 26, `VoicebarkBlock` 24, `FallDamageMultiplier` 24, `ScaleMultiplier` 11 |

Полный список с числами: `_reference/analysis/stats_report.txt`, раздел «BOOST CATALOG».

### Бусты и функторы: разница

| | Буст | Функтор |
|---|---|---|
| Время жизни | Пока жив источник; снимается автоматически | Одноразовое действие |
| Пересчёт | Декларативный, пересчитывается | Мутирует состояние |
| Примеры | Модификаторы к броскам и AC, сопротивления, выдача действий | Урон, лечение, наложение статуса, перемещение |

На этом разделении держится вся система: состояния D&D — это почти всегда **только бусты**.

## 7. Выводы для нашего движка

1. Разделять `Modifier` (декларативный, пересчитываемый) и `Effect` (одноразовый). Это главный урок.
2. Состояния 2024 оформить как статусы с **полностью типизированными** модификаторами. Типов модификаторов
   должно быть меньше, чем у BG3: около 40 против 130, без UI, AI и презентационных бустов.
3. Длительность моделировать явно: `rounds`, `untilEndOfTurn(source|target, next)`, `untilSave`
   (с указанием, когда бросать), `concentration`, `permanent`. Не собирать «save ends» из `RemoveEvents`
   и `RemoveConditions`.
4. Стекинг задавать явной политикой (`stackKey`, `policy: replace|refresh|ignore|stackDuration|stackInstances`,
   `priority`). Правило «одноимённые эффекты не складываются» сделать умолчанием.
5. Группы статусов оставить (`groups: ['condition','incapacitating']`): они удобны для иммунитетов и снятия.
6. Лимиты частоты («раз в ход», «урон один раз за вход в ауру») сделать **встроенными полями** триггеров.
   Технические статусы-метки для этого не использовать.
7. Exhaustion 2024 с уровнями реализовать честно, через `levels` или `stacks` и формулу модификатора.
   В BG3 этого просто нет.
