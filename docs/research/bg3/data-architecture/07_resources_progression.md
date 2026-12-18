# 07. Ресурсы действий и прогрессия персонажа

## 1. `ActionResourceDefinitions`

87 определений (`Public/*/ActionResourceDefinitions/ActionResourceDefinitions.lsx`, ключ UUID + `Name`).
Одна модель покрывает три разных вида ресурсов:
- экономику хода: действие, бонусное действие, реакция, движение;
- классовые ресурсы: ячейки, Ki, ярость, вдохновение;
- технические «заряды»: `SneakAttack_Charge`, `Interrupt_*_Charge`.

| Поле | Смысл |
|---|---|
| `Name` | Ключ в `UseCosts`, `Cost`, бустах и условиях |
| `ReplenishType` | `Turn` 31, `Rest` 26 (длинный отдых), `ShortRest` 12, `Never` 17, `FullRest` 1 |
| `MaxLevel` | Уровни ресурса: `9` у `SpellSlot`, `WarlockSpellSlot` и `ShadowSpellSlot` (пул на каждый уровень ячейки); `0` — одноуровневый ресурс |
| `DiceType` | Ресурс-кость: `BardicInspiration` d6, `SuperiorityDie` d8 и т.п.; читается функцией `ResourceRoll(Name, level)` |
| `IsSpellResource`, `UpdatesSpellPowerLevel` | Ячейки: уровень потраченной ячейки становится `SpellPowerLevel` действия |
| `PartyActionResource` | Общий пул партии (`InspirationPoint`, `MaxValue 4`, `Never`) |
| `ShowOnActionResourcePanel`, `IsHidden` | Видимость в HUD (56 из 87 скрыты) |

Группы ресурсов (`ActionResourceGroupDefinitions`): `SpellSlotsGroup` = `SpellSlot` + `WarlockSpellSlot` + `ShadowSpellSlot`.
Стоимость `SpellSlotsGroup:1:1:3` означает «одна ячейка 3-го уровня из любого пула группы»; UI предлагает
выбор пула и апкаст.

### Синтаксис стоимости

`UseCosts = ActionPoint:1;SpellSlotsGroup:1:1:3` — список `Resource:amount[:level]`.

Частота по всем действиям:

| Ресурс | Кол-во |
|---|---:|
| `ActionPoint` | 1771 |
| `SpellSlotsGroup` | 1178 |
| `BonusActionPoint` | 582 |
| `ReactionActionPoint` | 112 |
| `KiPoint` | 46 |

Движение тоже ресурс (`Movement:9` в метрах у `_Base`). Действия расходуют его как стоимость:
`Movement:3`, прыжок, подъём с земли.

### Операции над ресурсами

| Где | Что |
|---|---|
| Бусты | `ActionResource(Name, amount, level)` (максимум; 227), `ActionResourceBlock` (195), `ActionResourceOverride`, `ActionResourceMultiplier`, `ActionResourceConsumeMultiplier` (трудная местность = движение ×2), `ActionResourceReplenishTypeOverride`, `ActionResourcePreventReduction` |
| Функторы | `RestoreResource(Name, amount\|100%, level)` (220), `UseActionResource(Name, amount, level)` (92) |
| Условия | `HasActionResource('Name', amount, level, …)` (239) |
| События | `OnActionResourcesChanged` (пересчёт доступности реакций) |

### Наблюдения

- Технические заряды позволяют ограничивать частоту:
  - `SneakAttack_Charge` (`Turn`, скрытый) — «раз в ход»;
  - `Interrupt_Portent_1..20` — 20 отдельных ресурсов, по одному на значение кости Portent.
- `ExtraActionPoint`, `WeaponActionPoint`, `RitualPoint`, `ShortRestPoint`, `HitDice` — служебные пулы.
  BG3 ограничивает число коротких отдыхов ресурсом `ShortRestPoint` (`ReplenishType = FullRest`).
- Heroic Inspiration 2024 в BG3 отсутствует. Ближайший аналог — партийный `InspirationPoint`:
  - максимум 4;
  - пополняется сюжетно, через Osiris и действия по предыстории;
  - тратится в UI броска (`InspirationPoints` в `ActiveRoll`, см. 09).

## 2. Прогрессии (`Progressions`)

1 004 узла `Progression`: класс (`ProgressionType 0`) 493, подкласс (`1`) 431, раса (`2`) 75.
Узел задаёт **один уровень одной таблицы**.

| Поле | Смысл |
|---|---|
| `TableUUID` | Таблица, на которую ссылаются `ClassDescription.ProgressionTableUUID` и `Race.ProgressionTableUUID` |
| `Name`, `Level` | Имя таблицы и уровень (кап BG3: 12) |
| `Boosts` | Постоянные бусты уровня: владения, `ActionResource(SpellSlot,1,2)`, `ProficiencyBonus(SavingThrow,X)` |
| `PassivesAdded` / `PassivesRemoved` | Фичи уровня (`ExtraAttack`, `UnlockedSpellSlotLevel3`), замены |
| `Selectors` | Выборы игрока (см. ниже) |
| `AllowImprovement` | Уровень с выбором фита или ASI (52 узла: по 12 на уровнях 4, 8, 12 и по одному на 6 и 10; в 5e это дополнительные ASI у Fighter и Rogue) |
| `IsMulticlass` | Отдельные «урезанные» узлы 1-го уровня при мультиклассе (13), с меньшими владениями |
| Дочерний `SubClasses` | Список подклассов на уровне выбора (Fighter 3, Wizard 2) |

Важно: **ячейки заклинаний задаются приращениями по уровням**, а не таблицей. Wizard 3 получает
`ActionResource(SpellSlot,1,1);ActionResource(SpellSlot,2,2)`. Мультикласс-ячейки считаются через
`ClassDescription.MulticlassSpellcasterModifier`.

### Селекторы (сигнатуры по данным)

| Селектор | Кол-во | Формат и смысл |
|---|---:|---|
| `SelectSpells` | 294 | `(spellListUUID, amount, swapAmount, selectorId, castingAbility, actionResource, prepareType, cooldown)`; например `SelectSpells(<list>,3,0,,,,AlwaysPrepared)` |
| `AddSpells` | 240 | `(spellListUUID, selectorId, ability, actionResource, prepareType)` — выдать без выбора |
| `SelectPassives` | 38 | `(passiveListUUID, amount, selectorId)`; например `(…,1,FightingStyle)`, `(…,3,Maneuvers)` |
| `SelectSkills` | 20 | `(skillListUUID, amount)` |
| `ReplacePassives` | 18 | Замена ранее выбранного (смена Fighting Style, инвокаций) |
| `SelectAbilityBonus` | 12 | `(abilityListUUID, AbilityBonus, 2, 1)` — «+2 и +1», гибкие бонусы расы в стиле Tasha/2024 |
| `SelectSkillsExpertise` | 6 | Экспертиза |
| `SelectEquipment` | 3 | Выбор снаряжения |
| `SelectAbilities` | — | Используется в фитах: `SelectAbilities(<list>,2,2,FeatASI)` (ASI-фит), `(…,1,1,LightlyArmoredASI)` |

Списки (`Lists/*.lsx`): `SpellList` 358, `PassiveList` 33, `SkillList` 15, `AbilityList` 6,
`EquipmentList` 2. Это UUID + `;`-список имён. Селектор ссылается на список, а не перечисляет варианты сам.

`DefaultValues` (75): преднастроенные выборы по таблице, уровню и `SelectorId`. Используются для
компаньонов, NPC и быстрого создания (`Add = Dexterity;Wisdom`).

### Пример уровня (Fighter 1, сокращено)

```text
Boosts    = ProficiencyBonus(SavingThrow,Strength);ProficiencyBonus(SavingThrow,Constitution);
            Proficiency(LightArmor);…;Proficiency(MartialWeapons)
Selectors = SelectSkills(<FighterSkills>,2);AddSpells(<SecondWind>);
            SelectPassives(<FightingStyles>,1,FightingStyle);SelectAbilityBonus(<Abilities>,AbilityBonus,2,1)
```

## 3. Описание классов, рас, фитов, предысторий

| Определение | Кол-во | Ключевые поля |
|---|---:|---|
| `ClassDescriptions` | 70 (классы + подклассы через `ParentGuid`) | `BaseHp`, `HpPerLevel` (фиксированный прирост), `PrimaryAbility`, `SpellCastingAbility`, `SpellList`, `MustPrepareSpells`, `CanLearnSpells` (книга волшебника), `LearningStrategy`, `MulticlassSpellcasterModifier`, `ProgressionTableUUID`, `ClassEquipment`, `SubclassTitle`, раскладка хотбара |
| `Races` | 156 (дерево через `ParentGuid`: раса → подраса) | `ProgressionTableUUID`, `RaceEquipment`, визуальные поля |
| `Feats` | 41 | `PassivesAdded`, `Selectors`, `Requirements` (`FeatRequirementAbilityGreaterEqual('Strength',13)`), `CanBeTakenMultipleTimes` (ASI) |
| `Backgrounds` | 22 | Только `Passives`: навыки выдаются бустами пассивки |
| `LevelMapValues` | 40 серий (`LevelMapSeries`, `Level1..Level12`) | Значения по уровню персонажа или класса: `D10Cantrip` (1d10 → 2d10 с 5-го → 3d10 с 10-го), `SneakAttack`, `RageDamage`, `MartialArts`, `SuperiorityDie`, `BardicInspiration`, `EldritchBlast`, `BreathWeapon`. Значения разрежены: пропуск наследует предыдущий уровень |
| `XPData.txt` | — | `key "Level1","300"`… и `MaxXPLevel` |

Тексты фичей в UI собираются из тех же данных: `DescriptionParams = LevelMapValue(RageDamage)`.

## 4. Связь с D&D 2024

| 2024 | BG3 | Как делать у нас |
|---|---|---|
| Предыстория: +2/+1 (или +1/+1/+1), Origin Feat, 2 навыка, инструмент, снаряжение | Предыстория = 1 пассивка; бонусы характеристик перенесены на расу (`SelectAbilityBonus`) | `BackgroundDef { abilityChoices, originFeat, skills, tool, equipmentPackages }` |
| Виды (species) без бонусов характеристик | Раса + подраса с прогрессией | `SpeciesDef { traits[], size, speed, progression }` |
| Подкласс на 3-м уровне у всех классов | Уровень выбора зависит от класса (1, 2 или 3) | Единое правило в данных: `subclassLevel: 3` |
| Weapon Mastery: число свойств по классу, смена на длинном отдыхе | Нет; есть перезаряжаемые weapon actions | Селектор `chooseWeaponMastery(count)` + `swapOn: 'longRest'` |
| Масштаб заговоров на 5/11/17 | `LevelMapValue(DxCantrip)` (кап 12) | `scaling: characterLevel` с таблицей уровней |
| Ячейки по общей таблице | Приращения в каждом узле | Таблица ячеек кастера + коэффициент мультикласса (одна таблица, без приращений) |
| Heroic Inspiration (на персонажа, максимум 1) | Партийный `InspirationPoint` (максимум 4) | `ResourceDef { id:'heroicInspiration', max:1, scope:'character' }` |

## 5. Выводы для нашего движка

1. Единая модель ресурса хорошо работает. Повторяем, но с явными полями:
   - `recharge: 'turn'|'shortRest'|'longRest'|'never'|{dice:'d6', on:[5,6]}`;
   - `levels`, `die`, `scope: 'character'|'party'`, `visibility`.
2. «Технические заряды» для лимитов частоты не нужны: лимиты (`perTurn`) — поля триггера или действия.
3. Прогрессия — **декларативная таблица уровней** с `grants` (фичи, модификаторы, ресурсы) и `choices`
   (типизированные селекторы со ссылкой на список, количеством и правилом замены). Это прямо ложится на
   идею BG3, но с именованными полями вместо позиционных аргументов.
4. Ячейки заклинаний — вычислять из таблицы по уровню кастера, а не накапливать бустами.
5. `DefaultValues` — полезный паттерн для автосборки NPC и компаньонов: «пресет выборов» на ту же схему селекторов.
