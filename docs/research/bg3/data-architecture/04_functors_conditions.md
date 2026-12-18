# 04. Функторы (эффекты) и DSL условий

Это «сердце» data-driven системы BG3: **функторы** — что происходит, **условия** — когда/с кем.
Цифры — подсчёт вызовов в собственных (не унаследованных) полях всех записей.

## 1. Где живут функторы

Поля схемы с типом `StatsFunctors`/`Properties` (28 шт.):

| Запись | Поля-функторы |
|---|---|
| `SpellData` | `SpellProperties`, `SpellSuccess`, `SpellFail`, `Throwable*`, `OriginSpell*` |
| `StatusData` | `OnApplyFunctors`, `OnApplySuccess/Fail`, `TickFunctors`, `OnTickSuccess/Fail`, `OnRemoveFunctors`, `OnRemoveSuccess/Fail`, `AuraStatuses`, `OnSuccess`, `OnRollsFailed` |
| `PassiveData` | `StatsFunctors` (по событию `StatsFunctorContext`), `ToggleOnFunctors`, `ToggleOffFunctors` |
| `InterruptData` | `Properties`, `Success`, `Failure` |
| `Weapon` | `WeaponFunctors` (on-hit оружия; вызываются через `ExecuteWeaponFunctors`) |

## 2. Грамматика

```
FunctorList := Functor (';' Functor)*
Functor     := Prefix* Guard? Call | Wrapper '[' FunctorList ']'
Prefix      := CONTEXT ':'            // GROUND: TARGET: SELF: AOE: CAST: PROJECTILE: AI_ONLY: AI_IGNORE:
Guard       := 'IF(' Condition ')' ':'
Wrapper     := 'CastOffhand' | 'Cast2'..'Cast7'   // доп. удары мультиатаки / оффхенд
Call        := Name '(' Args ')'      // аргументы позиционные, пропуски допустимы: Summon(uuid,10,,,Stack,STATUS)
```

Первый аргумент многих функторов — необязательный **селектор цели**: `SELF` (1280 вхождений),
`OBSERVER_OBSERVER` (95), `SWAP` (91 — поменять источник/цель), `OBSERVER_TARGET` (69), `OBSERVER_SOURCE` (46).
«Наблюдатель» (observer) — участник реакции/пассивки, у которого сработал триггер.

Префиксы контекста (частота): `GROUND` 1012 (выполнить в точке, а не по сущности), `TARGET` 477,
`AI_ONLY` 443, `AI_IGNORE` 398 (подсказки и «костыли» для AI), `CAST` 77, `AOE` 60, `PROJECTILE` 4.
`IF(…):`-охрана — 2 630 функторов (≈20%).

## 3. Каталог функторов (частота использования)

| Функтор | Кол-во | Сигнатура (по данным) / смысл |
|---|---:|---|
| `ApplyStatus` | 4417 | `([target,] STATUS, chance%, duration[, …])` — duration в ходах; `-1` бессрочно; `0` — мгновенный эффект |
| `DealDamage` | 2507 | `(amount, damageType[, Magical/Nonmagical, Nonlethal, …])` |
| `RemoveStatus` | 1016 | `([target,] STATUS | SG_Group)` — можно снимать группой |
| `Summon` | 322 | `(templateUUID, duration, …, stackId, statuses…)` |
| `ExecuteWeaponFunctors` | 286 | `(MainHand|OffHand|BothHands)` — on-hit эффекты оружия |
| `RestoreResource` | 220 | `(resource, amount|100%, level)` |
| `RegainHitPoints` | 211 | `([target,] formula)` |
| `ApplyEquipmentStatus` | 188 | `(slot, STATUS, chance, duration)` — статус на предмет (Shillelagh, Pact Blade) |
| `CreateSurface` | 184 | `(radius, duration, SurfaceType[, …])` |
| `Force` | 169 | `(distance[, origin, aggression])` — толчок/притяжение |
| `SurfaceChange` | 143 | `(Ignite|Douse|Electrify|Freeze|Melt|Vaporize|Condense|Clear|Daylight|…)` |
| `UseSpell` | 131 | `([target,] SpellId, ignoreCosts, ignoreChecks, …)` — каст другого действия (реакции!) |
| `UseActionResource` | 92 | `([target,] resource, amount, level)` |
| `CreateExplosion` | 88 | `(ProjectileSpellId)` — мгновенный взрыв с логикой другого spell |
| `SpawnExtraProjectiles` | 80 | `(ProjectileSpellId)` — рикошет/доп. снаряд |
| `Spawn` | 74 | `(itemTemplateUUID, …)` |
| `BreakConcentration` | 50 | `()` |
| `AdjustRoll` | 45 | `([target,] delta)` — только в реакциях (Bardic Inspiration, Shield) |
| `SetStatusDuration` | 38 | `([target,] STATUS, value[, Add|Set])` |
| `SwitchDeathType` | 38 | смена анимации смерти |
| `SummonInInventory` | 37 | создать предмет в инвентаре (Goodberry) |
| `SetRoll` | 33 | `(value)` — Portent, Shield против Magic Missile |
| `TeleportSource` | 29 | телепорт кастера в точку |
| `Kill` | 28 | |
| `CameraWait` | 23 | презентация |
| `Resurrect` | 16 | `(chance, hp%[, type])` |
| `TriggerRandomCast` | 13 | Wild Magic (таблица `RandomCasts`) |
| `Stabilize` | 11 | |
| `SetDamageResistance` | 10 | Absorb Elements |
| `UseAttack` | 8 | атака оружием (Attack of Opportunity) |
| `ResetCombatTurn` | 7 | |
| `Counterspell`, `SetAdvantage`, `SetDisadvantage`, `SetReroll`, `SwapPlaces`, `Unsummon`, `ResetCooldowns`, `SurfaceClearLayer` | 3–5 | |
| `ShortRest`, `Unlock`, `DisarmWeapon`, `DisarmAndStealWeapon`, `SpawnInInventory`, `RemoveAuraByChildStatus`, `TutorialEvent` | 1 | |

Итого ≈45 «настоящих» функторов (ещё «IF 20» — артефакт данных `IF(...)X` без двоеточия). Поразительно мало:
**около 93% вызовов приходится на 12 функторов**, а «сложность» живёт в статусах, бустах и условиях.

Распределение по полям (топ): `SpellProperties` 3322 (ApplyStatus 1593, Summon 312, DealDamage 229…),
`SpellSuccess` 2604 (DealDamage 1450, ApplyStatus 735, ExecuteWeaponFunctors 216, Force 122),
`StatsFunctors` 1145, `OnApplyFunctors` 909, `OnRemoveFunctors` 692, `SpellFail` 638, `Interrupt.Properties` 379
(UseSpell 89, ApplyStatus 83, AdjustRoll 45, SetRoll 32), `TickFunctors` 257, `AuraStatuses` 238 (только ApplyStatus).

## 4. DSL условий

### 4.1. Где используются (кол-во непустых полей)

`SpellData.TargetConditions` 1343, `PassiveData.Conditions` 563, `SpellData.SpellRoll` 558,
`StatusData.RemoveConditions` 382, `SpellData.RequirementConditions` 337, `SpellData.CycleConditions` 190,
`InterruptData.Conditions` 152, `InterruptData.EnableCondition` 74, `PassiveData.BoostConditions` 71,
`Object.UseConditions` 38, `SpellData.AoEConditions` 33, `StatusData.OnTickRoll/OnApplyRoll` 29/28 … плюс
`IF(...)` внутри функторов и бустов, `RollConditions` у поверхностей, `Requirements` у фитов,
`MetaConditions.lsx` (глобальные фильтры поверх всех заклинаний).

### 4.2. Как это устроено (ключевая находка)

Условия — это **выражения на Lua-подобном языке thoth (`.khn`)**. Движок компилирует строку условия
простыми заменами (`Game/Scripts/thoth/generateConditionString.khn`): `and → &`, `or → |`, `not → ~`, и
исполняет как `return <expr>` с объектом `context`. Операторы `& | ~` **перегружены** для типа
`ConditionResult`, который:
- не вычисляется «коротким замыканием» — собираются **все** причины;
- несёт список ошибок `ConditionError("IsSelf")`, которые маппятся на локализованные тексты
  (`ErrorDescriptions/ConditionErrors.lsx`: `NoTarget`, `HasConcentration`, …) → UI пишет «почему нельзя».

Часть функций — нативные (C++), часть — скриптовые хелперы в `Mods/Shared/Scripts/thoth/helpers/CommonConditions.khn`
(326 функций) и `CommonConditionsDev.khn` (56), построенные поверх примитивов. Пример идеи (пересказ):
`Sharpshooter(entity)` = «держит оружие с боеприпасами» И «это дальняя атака оружием» И «владеет этим оружием».
Тот же механизм считает **шанс** броска для UI (`chanceEnvironment.khn`, `convertToChanceString.khn`).

Контекст: `context.Source` (4668 упоминаний), `context.Target` (1412), `context.Observer` (917),
`context.HitDescription` (783 — флаги удара: Hit/Miss/Critical/AttackAdvantage…), `context.HasContextFlag(...)`,
`context.PreferredCastingAbility`, `context.StatusId`, `context.CheckedAbility/CheckedSkill`, позиции.
Соглашение: функция без аргумента-сущности проверяет **цель** («Default to Target, like cpp functions»).

### 4.3. Каталог функций условий (топ по частоте, сгруппировано)

| Категория | Функции (кол-во) |
|---|---|
| Статусы/пассивки/теги | `HasStatus` 2149, `Tagged` 1054, `HasPassive` 235, `HasAnyStatus` 95, `IsImmuneToStatus` 39, `StatusHasStatusGroup` 23, `StatusDurationLessThan` 32 |
| Отношения/тип | `Self` 957, `Character` 805, `Enemy` 480, `Ally` 325, `Item` 238, `Player` 147, `Party` 24, `Summon` 15, `UndeadOrFiend` 27 |
| Жизнь/состояние | `Dead` 925, `IsDowned` 19, `CanStand` 130, `Grounded` 36, `Immobilized` 7, `IsCrowdControlled` 27, `IsConcentrating` 29, `Combat` 81, `TurnBased` 35 |
| Броски | `SavingThrow` 729, `Attack` 223, `SourceSpellDC` 344, `ManeuverSaveDC` 57, `CalculateSpellDC` 18, `SkillCheck` 3, `RollDieAgainstDC` 7, `HasAdvantage/HasDisadvantage` 12/10 |
| Контекст удара | `HasDamageEffectFlag` 102, `IsMiss` 65, `IsHit` 27, `IsCritical` 41, `IsKillingBlow` 56, `IsMeleeAttack` 64, `IsWeaponAttack` 59, `IsAttackType` 14, `IsSpell` 60, `IsCantrip` 22, `SpellId` 197, `HasSpellFlag` 31, `IsDamageType*` (Fire 20…), `TotalDamageDoneGreaterThan` 25 |
| Реакции | `HasInterruptedAttack` 82, `HasInterruptedSavingThrow` 67, `IsAbleToReact` 88, `IsFlatValueInterruptInteresting` 40, `IsPortentInterruptInteresting` 40 |
| События статусов | `RemoveCause` 188 (`StatusRemoveCause.TimeOut/Condition/Death`), `StatusId` 99, `IsStatusEvent` 56, `HasContextFlag` 112 |
| Ресурсы/уровни | `HasActionResource` 239, `ClassLevelHigherOrEqualThan` 165, `CharacterLevelGreaterThan` 10, `HasUseCosts` 22, `SpellPowerLevelEqualTo` 22 |
| Экипировка | `WieldingWeapon` 128, `HasMetalWeapon/Armor` 50/19, `HasShieldEquipped` 12, `HasHeavyArmor` 24, `HasWeaponProperty` 18, `IsProficientWithEquippedWeapon` 19, `CanUseWeaponActions` 20 |
| Пространство/среда | `DistanceToTargetGreaterThan` 14, `InSurface` 37, `Surface` 32, `HasObscuredState` 53, `IsInSunlight` 17, `HasAllyWithinRange` 20, `TargetSizeEqualOrSmaller` 33, `SizeEqualOrGreater` 22 |
| HP | `HasHPLessThan` 26, `HasHPPercentageEqualOrLessThan` 26, `HasTemporaryHP` 24, `LethalHP` 5 |
| Хелперы «под фичу» | `AdvantageOnFrightened` 31, `IsImprovedPactOfTheChain` 28, `MagicMissileSpellCheck` 13, `ExtraAttackSpellCheck` 7 … (десятки одноразовых) |

Полный каталог (≈330 имён) — `_reference/analysis/stats_report.txt`, раздел «CONDITION FUNCTION CATALOG».

### 4.4. Наблюдения

- Сильная сторона: одно и то же выражение условия используется для таргетинга, доступности, триггеров,
  бустов, снятия статусов, **и** для объяснения игроку, почему действие недоступно, **и** для расчёта шанса.
- Слабая сторона: строковый DSL без типов; длинные «простыни» (`Interrupt_AttackOfOpportunity.Conditions` —
  ~10 исключений через `not HasStatus(...)`), много одноразовых хелперов под конкретную фичу/квест,
  а условие на AI «вшито» прямо в правила (`not Player(context.Source) and …`).

## 5. Рекомендации

1. Эффекты — **закрытый discriminated union** (≈20 видов) с типизированными аргументами; у BG3 12 видов дают около 93% вызовов.
2. Условия — **AST** (`{all:[…]}`, `{any:[…]}`, `{not:…}`, `{pred:'hasStatus', subject:'target', status:'PRONE'}`),
   реестр предикатов с сигнатурами; результат — `{ ok, reasons[] }` (наш аналог `ConditionResult`), без
   short-circuit в «режиме объяснения» и с short-circuit в «горячем» режиме.
3. Явные субъекты (`self|target|source|observer`) вместо «по умолчанию цель».
4. Предикаты «под фичу» — запрещены; вместо них именованные **макро-условия** в данных (`conditionDefs`)
   с проверкой на циклы.
5. AI-подсказки — отдельным слоем (`aiHints`), не в правилах.
