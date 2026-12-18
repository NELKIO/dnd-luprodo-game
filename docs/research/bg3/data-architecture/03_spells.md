# 03. Анатомия заклинания/действия (`SpellData`)

В BG3 «spell» — это **любое активное действие**: заклинания, атаки оружием, прыжок, толчок, бросок,
Dash, действия оружия (weapon actions), способности монстров, использование предметов. Всего 4 614 записей.

## 1. Подтипы `SpellType` и их специфичные поля

| SpellType | Кол-во | Механика | Уникальные поля (выборка) |
|---|---:|---|---|
| `Target` | 2437 | Выбор 1..N целей (сущность/точка) в радиусе | `AmountOfTargets`, `TargetRadius`, `ConcentrationSpellID`, `MaximumTotalTargetHP`, `HighlightConditions` |
| `Shout` | 1055 | Без выбора цели, центр — кастер (ауры, самобаффы) | `AoEConditions`, `RitualCosts`, `InterruptPrototype` |
| `Projectile` | 877 | Снаряд(ы) по траектории; взрыв | `ProjectileCount`, `ExplodeRadius`, `Trajectories`, форк/рикошет (`ForkChance`, `ForkLevels`, `ForkingConditions`), прыжок (`SpellJumpType`, `MinJumpDistance`) |
| `Zone` | 145 | Геометрическая область от кастера (конус, прямоугольник) | `Shape` (Cone/Square), `Angle`, `Range`, `Base`, `FrontOffset`, `SurfaceType`, `SurfaceLifetime`, `SurfaceGrowStep/Interval` |
| `Throw` | 34 | Бросок предмета/существа | `ThrowOrigin`, `ThrowableSpellProperties/Roll/Success`, `ThrowableTargetConditions` |
| `Rush` | 21 | Рывок по линии с ударом | `MovementSpeed`, `HitRadius`, `StopAtFirstContact`, `OnlyHit1Target` |
| `Teleportation` | 20 | Перемещение себя/цели | `TeleportSelf`, `TeleportSurface`, `OriginSpell*` (эффекты в точке отправления) |
| `ProjectileStrike` | 15 | «Дождь» снарядов сверху | `StrikeCount`, `ProjectileDelay`, `Height`, `Distribution` |
| `Wall` | 10 | Стена из поверхности/предметов | `MaxDistance`, `Lifetime`, `SurfaceType`, `ItemWall` |

Единицы — **метры**: `TargetRadius 18` = 60 фт, `Movement 9` = 30 фт, 1.5 м = 5 фт.

## 2. Группы полей

| Группа | Поля |
|---|---|
| Идентичность | `SpellType`, `Level` (0 = заговор), `SpellSchool`, `PowerLevel` (уровень ячейки, которой кастуют), `RootSpellID`, `SpellContainerID` / `ContainerSpells` |
| Наведение | `TargetRadius`, `AreaRadius`, `ExplodeRadius`, `AmountOfTargets`, `TargetFloor/TargetCeiling`, `Shape/Angle/Range/Base`, `HitRadius`; условия `TargetConditions`, `CycleConditions` (для авто-перебора целей Tab’ом), `AoEConditions`, `ExtraProjectileTargetConditions` |
| Доступность | `UseCosts`, `DualWieldingUseCosts`, `HitCosts`, `RitualCosts`, `Cooldown` (OncePerTurn/Combat/ShortRest/Rest/…PerItem), `RechargeValues` (монстры: «5-6»), `Requirements` (`Combat`, `!Combat`, `!Immobile`), `RequirementConditions`, `MemoryCost` |
| Разрешение | `SpellRoll` → `SpellSuccess` / `SpellFail`; безусловные `SpellProperties` |
| Флаги | `SpellFlags` (см. §6), `WeaponTypes`, `SpellActionType` (Dash/Hide/Shove/Jump/…), `VerbalIntent`, `SpellStyleGroup`, `SpellCategory` |
| Подсказки UI | `DisplayName`, `Description` + `DescriptionParams`, `ExtraDescription`, `TooltipDamageList`, `TooltipAttackSave`, `TooltipStatusApply`, `TooltipUpcastDescription(+Params)`, `TooltipOnSave`, `TooltipPermanentWarnings`, `Icon`, `PreviewCursor` |
| AI | `AIFlags`, `CombatAIOverrideSpell`, префиксы функторов `AI_ONLY:`/`AI_IGNORE:` |
| Презентация | анимации, эффекты, звуки, `Sheathing`, `HitAnimationType`, `CastTextEvent` (≈30% полей — чистая презентация) |

## 3. Модель исполнения

```
UseCosts/Requirements/RequirementConditions → (выбор целей: TargetConditions/AoEConditions)
  → SpellProperties (выполняется всегда; часто с контекстом GROUND:/TARGET:)
  → для каждой цели: SpellRoll
        ├─ успех → SpellSuccess
        └─ провал → SpellFail
```

- `SpellRoll` — **выражение-условие**, а не «тип броска»:
  - атака: `Attack(AttackType.RangedSpellAttack)` (или `MeleeWeaponAttack`, `MeleeOffHandWeaponAttack`…);
  - спасбросок: `not SavingThrow(Ability.Dexterity, SourceSpellDC())` — «заклинание успешно, если цель **не** прошла спас»;
  - особые: `ShoveCheck()`, `TryCounterspellHigherLevel(3)`.
- Половинный урон при спасе — просто `SpellFail = DealDamage((8d6)/2, Fire, Magical)` (Fireball).
- Мультиатаки: блоки `Cast2[…]`…`Cast7[…]` внутри `SpellSuccess`; оффхенд — `CastOffhand[…]` + `DualWieldingUseCosts`.
- Атака оружием — тоже spell: `Target_MainHandAttack` (`SpellRoll Attack(AttackType.MeleeWeaponAttack)`,
  `SpellSuccess DealDamage(MainMeleeWeapon, MainMeleeWeaponDamageType);ExecuteWeaponFunctors(MainHand)`).
  `ExecuteWeaponFunctors` запускает on-hit эффекты оружия (поле `WeaponFunctors` у `Weapon`).

## 4. Формулы значений

Внутри функторов — мини-язык выражений: кости `8d6`, арифметика `(8d6)/2`, `1d8+SpellCastingAbilityModifier`,
`max(1, MainMeleeWeapon)`, таблицы уровней `LevelMapValue(D10Cantrip)` (масштаб заговоров по уровню персонажа,
см. 07), `ClassLevel(...)`, `ResourceRoll(BardicInspiration,1)` (бросок кости ресурса), переменные оружия
(`MainMeleeWeapon`, `MainRangedWeaponDamageType`), `SpellPowerLevel`, `ProficiencyBonus`, `CurrentHP`, `MaxHP`.
Тип урона + флаги источника (`Magical`, `Nonmagical`, `Nonlethal`).

## 5. Апкаст и контейнеры

**Апкаст = отдельная запись на каждый уровень ячейки.** `Projectile_Fireball` (ур. 3) и
`Projectile_Fireball_4 … _9` (`using` базы): меняются `SpellSuccess/SpellFail` (9d6, 10d6…), `UseCosts`
(`SpellSlotsGroup:1:1:4`), `PowerLevel`, `RootSpellID = Projectile_Fireball`, `TooltipUpcastDescription`.
Масштаб: 941 запись-вариант ссылается на 261 корневое заклинание. UI группирует их по `RootSpellID`
(в XAML есть `NeighboringUpcastsBehavior`).

**Контейнеры** — одно действие на панели раскрывается в подменю: родитель с `ContainerSpells` (113) и
флагом `IsLinkedSpellContainer`, дети с `SpellContainerID` (600). Примеры: Chromatic Orb (6 типов урона),
Spiritual Weapon (6 форм оружия), Disguise Self/Alter Self (раса × пол), Spirit Guardians (тип урона).

## 6. Флаги (`SpellFlags`, топ)

`IsHarmful` 707, `HasVerbalComponent` 560, `HasSomaticComponent` 551, `IsSpell` 510, `HasHighGroundRangeExtension` 322
(бонус дальности с высоты), `IsMelee` 286, `RangeIgnoreVerticalThreshold` 255, `IsEnemySpell` 254,
`IsConcentration` 199, `ImmediateCast` 124, `CannotTargetItems` 113, `Temporary` 107, `CanAreaDamageEvade` 107
(Evasion), `IsLinkedSpellContainer` 106, `IsTrap` 101, `AddFallDamageOnLand` 96, `IsAttack` 87, `IgnoreVisionBlock` 84,
`IgnoreSilence` 83, `Invisible` 79 (не снимает невидимость), `Stealth` 48, `Wildshape` 45, `IsJump` 38,
`IsDefaultWeaponAction` 36, `CanDualWield` 11, `NoCooldownOnMiss` 5, `IgnoreAoO` 2.

Прочие перечисления: `VerbalIntent` (Damage 237, Buff 169, Utility 154, Control 95, Debuff 55, Healing 51,
Summon 40) — используется AI и UI-фильтрами; `Cooldown` (OncePerTurn 230, OncePerRestPerItem 171,
OncePerCombat 103, OncePerShortRest 95, OncePerRest 80…).

## 7. Действия оружия (weapon actions) — прообраз Weapon Mastery

- Оружие выдаёт действия бустом `BoostsOnEquipMainHand = UnlockSpell(Target_PommelStrike);UnlockSpell(Target_Slash_New);…`.
- Действие гейтится `RequirementConditions = CanUseWeaponActions() and IsProficientWithEquippedWeapon()`,
  обычно `Cooldown = OncePerShortRest`, флаг `IsDefaultWeaponAction`.
- Реализация — специализация атаки: `Target_Topple using Target_MainHandAttack` +
  `SpellSuccess = DealDamage(...);IF(... not SavingThrow(Ability.Dexterity, ManeuverSaveDC()+2)):ApplyStatus(PRONE,100,1)`.
- В D&D 2024 мастерство — **пассивное свойство каждого удара**, а не отдельное перезаряжаемое действие:
  у нас его логичнее делать триггером `onHit/onMiss` (см. 11).

## 8. Концентрация, ритуалы, прочее

- Концентрация: флаг `IsConcentration`; при наложении статуса движок связывает статус с концентрацией кастера;
  `BreakConcentration()` — функтор; `ConcentrationSpellID` — «повторное применение» (Hunter's Mark).
- Ритуал: `RitualCosts = ActionPoint:1` (без ячейки, вне боя).
- `Requirements = Combat|!Combat|!Immobile` — грубые флаги доступности; тонкие — `RequirementConditions`.
- Заклинания монстров: `RechargeValues = 5-6` (перезарядка броском d6).

## 9. Шаблонизация описаний

`Description` содержит плейсхолдеры `[1]`, `[2]`, которые заполняются из `DescriptionParams`
(`DealDamage(1d8,Fire)`, `Distance(3)`, `LevelMapValue(RageDamage)`, просто `3`), и разметку:
`<LSTag Tooltip="AttackRoll">…</LSTag>` (термин глоссария, 4453 вхождения), `<LSTag Type="Status" Tooltip="PRONE">`
(1613), `Type="Spell"` (756), `Type="ActionResource"` (111), `Type="Passive"` (44). Глоссарий — `TooltipExtras`
(UUID-ключи используются и в `TooltipOnSave`, `TooltipPermanentWarnings`). Числа в тексте **генерируются из
данных** — это то, что нам нужно повторить.

## 10. Выводы для нашего движка

1. «Всё есть действие» (атака, рывок, предмет, заклинание) с единым конвейером — берём.
2. `SpellRoll`-как-условие элегантно, но инверсия `not SavingThrow` путает. У нас — явное поле
   `resolution: { kind: 'attack' | 'save' | 'auto' | 'contest', … }` и ветки `onHit/onMiss/onSaveFail/onSaveSuccess/always`.
3. Апкаст — **формулой масштабирования**, а не N копиями (`upcast: { perSlotAbove: { damageDice: '+1d6' } }`).
4. Контейнеры (варианты одного действия) — полезный UX-паттерн; реализуем как `variants[]` у действия.
5. Описания генерировать из тех же данных (параметры + теги ссылок) — никакого ручного дублирования чисел.
