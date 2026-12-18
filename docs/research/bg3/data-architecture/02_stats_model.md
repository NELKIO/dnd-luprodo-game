# 02. Модель данных «Stats»: записи, схема, наследование `using`

Все цифры — по извлечённым данным (модули `Shared → SharedDev → Gustav → GustavDev → GustavX`,
после применения переопределений). Источник: `_reference/analysis/stats_report.txt`.

## 1. Три слоя данных BG3

| Слой | Формат | Ключ | Что описывает |
|---|---|---|---|
| **Stats** | текстовые `.txt` (`Public/<Module>/Stats/Generated/Data/*.txt`) | строковое имя (`Projectile_Fireball`) | Вся «математика»: заклинания/действия, статусы, пассивки, реакции, оружие, броня, предметы, стат-блоки |
| **Definitions / Resources** | `.lsx` (XML) / `.lsf` (бинарный) | UUID | Таблицы прогрессий, классы, расы, фиты, списки заклинаний, ресурсы действий, уровни сложности, тултип-глоссарий, ошибки условий |
| **RootTemplates** | `_merged.lsf` | UUID (`MapKey`) | «Объект мира»: визуал, физика, инвентарь, скрипты, действия при использовании; ссылается на stats-запись полем `Stats` |

Ключевая идея: **механика отделена от представления**. Stats-запись не знает о модели/меше; шаблон
не знает о формулах. Персонаж/предмет = шаблон + stats-запись + накопленные бусты/статусы/пассивки.

## 2. Формат stats-файла

```text
new entry "Target_Bless"
type "SpellData"
data "SpellType" "Target"
using "<BaseEntry>"            ← (необязательно) наследование
data "SpellProperties" "ApplyStatus(BLESS, 100, 10)"
```

- Каждое значение — **строка**; тип поля задаёт схема (см. §3). Сложные поля (функторы, условия, бусты,
  стоимости, флаги) — это мини-языки внутри строки.
- Локализуемые поля (`DisplayName`, `Description`, `ExtraDescription`) содержат `handle;version`
  (`h5e48…;1`) → строка в `english.loca`.
- Помимо `new entry` есть специализированные форматы: `Equipment.txt` (`new equipment` + группы),
  `TreasureTable.txt` (`new treasuretable` / `subtable` / `object category`), `ItemCombos.txt`,
  `SpellSet.txt`, `ItemTypes.txt`, `Data.txt` (глобальные константы `key "ThrowDistanceMax","18"`).

## 3. Схема: `Structure/Modifiers.txt` + `Structure/Base/ValueLists.txt`

`Modifiers.txt` — фактически **типизированная схема**: `modifier type "<RecordType>"` и список
`modifier "<Field>","<ValueType>"`. `ValueLists.txt` — 112 перечислений (`valuelist "Damage Type"` →
`value "Fire" : 7`). Типы значений: `FixedString`, `ConstantInt`, `ConstantFloat`, `Guid`, `TranslatedString`,
`YesNo`, перечисления (`SpellSchool`, `Damage Type`, `CooldownType`…), флаговые списки (`SpellFlagList`,
`StatusPropertyFlags`, `PassiveFlags`, `WeaponFlags`…), и **DSL-типы**: `StatsFunctors` / `Properties`
(эффекты), `Conditions` / `TargetConditions` / `RollConditions` (условия), `Requirements`, `StatusIDs`.

| Тип записи | Записей | Полей в схеме | Реально используемых полей |
|---|---:|---:|---:|
| `SpellData` | 4 614 | 204 | 157 |
| `StatusData` | 4 443 | 123 | 90 |
| `PassiveData` | 1 770 | 32 | 27 |
| `Object` (расходники, предметы мира) | 1 710 | 54 | 50 |
| `Character` (стат-блоки) | 1 548 | 55 | 52 |
| `Armor` | 903 | 51 | 38 |
| `Weapon` | 526 | 61 | 44 |
| `InterruptData` (реакции) | 239 | 35 | 22 |
| `CriticalHitTypeData` | 1 | 13 | 13 |
| **Итого** | **15 754** | | |

Подтипы через поле-дискриминатор:
- `SpellType`: Target 2437, Shout 1055, Projectile 877, Zone 145, Throw 34, Rush 21, Teleportation 20,
  ProjectileStrike 15, Wall 10 (см. 03_spells).
- `StatusType`: BOOST 3503, POLYMORPHED 389, EFFECT 363, INCAPACITATED 122, INVISIBLE 20, KNOCKED_DOWN 19,
  DOWNED 14, FEAR 9, HEAL 2, DEACTIVATED 1, SNEAKING 1 (см. 05_statuses).

Вывод: у Larian есть схема, но она **слабая**: DSL-поля — просто строки, их синтаксис проверяет редактор/движок,
а не схема. Перечисления — числовые id, которые сериализуются по имени.

## 4. Наследование `using`

- `using "Base"` = **полевое наследование**: дочерняя запись получает все поля базы и перекрывает только
  объявленные. Списки/строки не сливаются — поле перезаписывается целиком.
- Масштаб: **11 725 из 15 754 записей (74%)** имеют `using`. Гистограмма глубины цепочки:
  `0:4407, 1:4579, 2:2625, 3:2006, 4:1628, 5:629, 6:213, 7:34, 8:8, 9:3`.
- Абстрактные базы с префиксом `_`: `_BaseWeapon`, `_Body`, `_Shield`, `_Potion → _Consumable → _BaseItem`,
  `_Base → _Hero` (персонажи).
- Типовые паттерны:
  - **Вариант уровня** (апкаст): `Projectile_Fireball_4` `using Projectile_Fireball` меняет только урон,
    стоимость (`SpellSlotsGroup:1:1:4`), `PowerLevel`, `RootSpellID`.
  - **Вариант контейнера**: `Projectile_ChromaticOrb_Fire` `using Projectile_ChromaticOrb_Acid` меняет тип урона и поверхность.
  - **Специализация атаки**: `Target_Topple`, `Target_CommanderStrike_Attack_D8` `using Target_MainHandAttack` —
    переопределяют `SpellSuccess`/стоимость, сохраняя анимации и бросок атаки.
  - **Статус-«наследник»**: `HASTE_LETHARGY using STUNNED`.
- Пример цепочки предмета: `WPN_Longsword_1 → WPN_Longsword → _BaseWeapon` (+1 меч = база + `DefaultBoosts
  WeaponEnchantment(1);WeaponProperty(Magical)` + `Rarity`).

## 5. Модули и переопределения

Позднейший модуль может объявить запись с тем же именем — она **заменяет** запись целиком (в данных:
Shared→SharedDev 89 случаев, SharedDev→GustavX 18, Shared→GustavX 13, GustavDev→GustavX 6…). Так патчи
правят баланс без редактирования исходных файлов. В LSX-определениях (прогрессии) переопределение идёт
по тому же `UUID` узла (пример: в GustavX у `Elf` уровня 1 убран `Ability(Dexterity,2)` — бонусы
характеристик переехали в выбор `SelectAbilityBonus`).

## 6. Наиболее используемые поля (выборка)

**SpellData** (4 614): `UseCosts` 2357, `DisplayName` 2257, `SpellProperties` 1855, `SpellFlags` 1575,
`SpellSuccess` 1402, `TargetConditions` 1371, `TooltipDamageList` 1250, `RootSpellID` 1204,
`TooltipStatusApply` 1117, `PowerLevel` 1020, `Cooldown` 842, `DescriptionParams` 827, `VerbalIntent` 809,
`TargetRadius` 714, `SpellContainerID` 712, `SpellRoll` 674, `SpellFail` 654, `Level` 602, `AreaRadius` 498,
`RequirementConditions` 392, `ContainerSpells` 334 (полный список — в отчёте).

**StatusData** (4 443): `Boosts` 1900, `StackId` 1825, `StatusPropertyFlags` 1678, `StatusGroups` 556,
`OnApplyFunctors` 549, `OnRemoveFunctors` 489, `RemoveEvents` 458, `Passives` 450, `RemoveConditions` 431,
`TickType` 412, `TickFunctors` 244, `AuraStatuses` 225, `StackType` 202.

**PassiveData** (1 770): `Properties` 892, `Boosts` 825, `StatsFunctors` 698, `StatsFunctorContext` 631,
`Conditions` 573, `BoostContext` 78, `BoostConditions` 73, `ToggleOn/OffFunctors` 31/30.

**Character** (1 548): шесть характеристик, `Vitality` (HP), `Passives` 613, `Progressions` 271,
`DefaultBoosts` 183, `ActionResources` 159 (база: `ActionPoint:1;BonusActionPoint:1;Movement:9;ReactionActionPoint:1`),
13 полей сопротивлений `<Type>Resistance`, `PersonalStatusImmunities`, `PathInfluence` (цены поверхностей для AI-пути).

## 7. Соглашения об именах (полезно перенять)

- Префикс = тип действия: `Target_`, `Projectile_`, `Shout_`, `Zone_`, `Rush_`, `Throw_`, `Teleportation_`,
  `Wall_`, `ProjectileStrike_`; реакции — `Interrupt_`.
- Статусы — `UPPER_SNAKE` (`HOLD_PERSON`), технические — `*_TECHNICAL` (276 шт.), `AI_HELPER_*` (68).
- Предметы: `WPN_`, `ARM_`, `OBJ_`, `MAG_` (магические), `ALCH_` (алхимия), `UNI_` (уникальные).
- Контент кампании помечен кодом локации (`LOW_`, `UND_`, `GOB_`, `SCL_`…) — ≈1100 заклинаний — это
  NPC-способности и сюжетные вещи; «классическое» ядро заметно меньше общего числа.

## 8. Что это значит для нас

1. Разделение «механика / объект мира / локализация» — правильно; повторяем.
2. Полевое наследование очень продуктивно для вариантов, но глубина 5–9 делает данные трудночитаемыми:
   нужен инструмент «показать resolved-запись» (мы сделали `show_entry.py`) и ограничение глубины.
3. DSL в строках — главный источник хрупкости: опечатка в `IF(HasStatus('X'))` обнаруживается только в игре.
   У нас — **типизированные структуры** (JSON/TS) с валидацией ссылок и арности (см. 11_recommendations).
4. Переопределение по имени между модулями — удобный механизм модов/патчей; у нас — пакеты контента с
   явным порядком загрузки и операциями `extends`/`patch`.
