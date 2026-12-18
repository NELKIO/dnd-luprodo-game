# 08. Предметы, действия оружия и поверхности

## 1. Предмет = шаблон + stats-запись

Предмет в мире — это **RootTemplate** (`_merged.lsf`, `Type = item`, ключ `MapKey`). Он отвечает за:
- визуал и физику;
- инвентарь и контейнеры;
- действия использования (`OnUsePeaceActions`);
- ссылку `Stats = <имя stats-записи>`.

Шаблоны наследуются через `ParentTemplateId`, stats-записи — через `using`. Вся математика живёт в stats.

| Тип stats | Записей | Самые используемые поля |
|---|---:|---|
| `Weapon` | 526 | `RootTemplate` 480, `Rarity`, `Unique`, `PassivesOnEquip` 155, `DefaultBoosts` 146, `Weapon Properties` 136, `BoostsOnEquipMainHand` 127, `Boosts` 100, `Damage`, `Damage Type`, `Proficiency Group`, `WeaponRange`, `WeaponFunctors` 15, `StatusOnEquip`, `VersatileDamage`, `PassivesMainHand/OffHand` |
| `Armor` | 903 | `RootTemplate` 836, `Rarity` 449, `Unique` 418, `PassivesOnEquip` 310, `Boosts` 255, `ArmorClass`, `ArmorType`, `Armor Class Ability`, `Ability Modifier Cap`, `Proficiency Group`, `StatusOnEquip` 66, `Slot` |
| `Object` | 1 710 | `RootTemplate` 1387, `ObjectCategory` 403, `Weight`, `Vitality` 225 (у разрушаемых объектов есть HP), 13 полей сопротивлений, `SupplyValue` 136 (провизия для лагеря), `UseCosts` и `UseConditions` 38, `DefaultBoosts`, `PassivesOnEquip`, `StatusInInventory` |

### Примеры (сокращённо)

```text
WPN_Longsword  using _BaseWeapon
  Damage = 1d8;  Damage Type = Slashing;  VersatileDamage = 1d10
  Weapon Group = MartialMeleeWeapon;  Weapon Properties = Versatile;Melee;Dippable
  Proficiency Group = Longswords;MartialWeapons
  BoostsOnEquipMainHand = UnlockSpell(Target_PommelStrike);UnlockSpell(Target_Slash_New);UnlockSpell(Rush_SpringAttack)
WPN_Longsword_1  using WPN_Longsword:  DefaultBoosts = WeaponEnchantment(1);WeaponProperty(Magical)
ARM_ChainMail_Body  using _Body:  ArmorClass = 16;  ArmorType = ChainMail;  Proficiency Group = HeavyArmor
  Boosts = Disadvantage(Skill,Stealth)
```

Магические предметы почти всегда собраны из тех же кирпичиков, что и фичи персонажа:
- `PassivesOnEquip` (465 у брони и оружия);
- `Boosts` и `DefaultBoosts`;
- `StatusOnEquip`.

Отдельного «языка предметов» нет. Предмет — ещё один **источник пассивок и бустов**.

### Свойства оружия (`Weapon Properties`, флаги)

| Свойство | Кол-во |
|---|---:|
| `Dippable` (окунуть в поверхность: огонь, яд) | 126 |
| `Melee` | 116 |
| `Magical` | 77 |
| `Twohanded` | 47 |
| `Versatile` | 34 |
| `Heavy` | 34 |
| `Light` | 28 |
| `Finesse` | 22 |
| `Thrown` | 20 |
| `Ammunition` | 20 |
| `Reach` | 12 |
| `Loading` | 10 |

Есть также `Lance`, `Net`, `Torch`, `NoDualWield`, `Unstowable`. Свойства 5e (`Finesse`, `Light`, `Heavy`, `Reach`…)
**проверяются условиями** (`HasWeaponProperty`, `WieldingFinesseWeaponInSpecificHand`) в действиях, реакциях и пассивках.
Модуля «правил свойства» нет.

### Атака оружием и on-hit

- Базовая атака — действие `Target_MainHandAttack`. Его `SpellSuccess` содержит
  `DealDamage(MainMeleeWeapon, MainMeleeWeaponDamageType);ExecuteWeaponFunctors(MainHand)`.
- `ExecuteWeaponFunctors` выполняет поле `WeaponFunctors` экипированного оружия (on-hit эффекты магического оружия).
  Временные эффекты на оружие добавляются через `ApplyEquipmentStatus(MainHand, STATUS, …)`:
  Shillelagh, Pact of the Blade, яды и масла (`SG_WeaponCoating`).
- Бусты урона оружия: `WeaponDamage(1d4, Fire)` (у BURNING и масел), `WeaponEnchantment(N)`, `CharacterWeaponDamage(...)`.
  Последний — бонус от персонажа, например урон ярости.

### Действия оружия (weapon actions)

Оружие выдаёт действия бустом `UnlockSpell` в `BoostsOnEquipMainHand`. Пример длинного меча:
Pommel Strike, Slash, Spring Attack. Устройство (см. 03, §7):
- действие `using Target_MainHandAttack` с дополнительным эффектом;
- гейт `CanUseWeaponActions() and IsProficientWithEquippedWeapon()`;
- `Cooldown = OncePerShortRest`.

Это ближайший аналог **Weapon Mastery 2024**, но с важной разницей. В 2024 мастерство — пассивное свойство
**каждого** удара. Его выдаёт класс (персонаж выбирает N видов оружия и меняет выбор на длинном отдыхе),
а не оружие само по себе.

### Использование расходников

- Шаблон зелья: `OnUsePeaceActions` → действие `Consume` (`ActionType 7`) с `StatsId = POTION_OF_HEALING`.
- Статус `POTION_OF_HEALING` содержит `OnApplyFunctors = RegainHitPoints(2d4+2);RemoveStatus(BURNING)` и длительность 0.
  То есть эффект зелья — это **мгновенный статус**.
- Бросок зелья — отдельное действие типа `Throw`. Оно создаёт поверхность-облако (`SurfacePotionHealingCloud`).
- `Object.UseConditions` — условие использования, например `CanRegainHP(HealingType.Living, context.Source)`.

### Текстовые форматы вокруг предметов

| Файл | Формат и смысл |
|---|---|
| `Equipment.txt` | Стартовые наборы: `new equipment "EQP_CC_Barbarian"`, `add equipmentgroup`, `add equipment entry "WPN_Greataxe"`. Группа — это «одно из» |
| `TreasureTable.txt` | Лут (446 таблиц): `new treasuretable`, `new subtable "N,M"` (кол-во, шанс), `StartLevel/EndLevel`, `object category "…",…` |
| `ItemCombos.txt` | Крафт и комбинации: `ItemCombination` (`Type N`, `Object N`, `Transform N = Consume/Dye/Transform`) → `ItemCombinationResult` |
| `ItemTypes.txt` | Редкости (`Common`, `Unique`…): цвет, `minlevel`, `boostgroup` |
| `SpellSet.txt` | Наборы действий для NPC (`new spellset`, `add spell`) |

## 2. Поверхности (surfaces)

Поверхность — это **RootTemplate с `Type = surface`** (86 шаблонов в `Shared`), а не stats-запись. Перечисление
`Surface Type` (76 значений) делится на два слоя: «земля» (Water, Blood, Grease, Fire, Acid, Web, Ice…)
и «облако» (`*Cloud`: Fog, Stinking, Cloudkill, Darkness, облака зелий).

### Анатомия шаблона (на примере Grease)

```text
Name = SurfaceGrease;  Type = surface;  SurfaceCategory = 9
RollConditions = Character() and not SavingThrow(Ability.Dexterity, SourceSpellDC(12), AdvantageOnSlipping())
OnEnterDistanceOverride = 1.0;  OnMoveDistanceOverride = 4.0
StatusData[]:
  { StatusId = PRONE_GREASE,      AffectedByRoll = True,  ApplyTypes = 19, Duration = 6.0, KeepAlive = False }
  { StatusId = DIFFICULT_TERRAIN, AffectedByRoll = False, ApplyTypes = 11, Duration = 6.0, KeepAlive = True  }
```

Поля `StatusData`:
- `StatusId`, `Chance`, `Duration` (в секундах; 6 с = 1 раунд);
- `ApplyTypes` — битовая маска моментов применения: вход, начало хода внутри, перемещение по поверхности.
  Встречаются значения 3, 7, 11, 15, 19; точная раскладка битов в LSLib не описана;
- `AffectedByRoll` — подчиняется ли эффект `RollConditions` (спасбросок);
- `KeepAlive` — держать статус, пока стоишь в поверхности;
- `OnlyOncePerTurn`, `VanishOnApply` (поверхность исчезает после срабатывания), `ApplyToCharacters` и `ApplyToItems`, `Remove`.

Чтение примера: «трудная местность всегда; падение ничком — если провален спас Ловкости DC 12».
Это прямое отражение заклинания Grease, но выраженное как **свойство поверхности**, а не заклинания.
Поэтому разлитое масло, лёд и Grease ведут себя единообразно.

### Взаимодействия

- Функторы: `CreateSurface(radius, duration, type)` (184), `SurfaceChange(...)` (143), `SurfaceClearLayer(...)`.
- Перечисление `Surface Change`: `Ignite`, `Douse`, `Electrify`, `Deelectrify`, `Freeze`, `Melt`, `Vaporize`,
  `Condense`, `DestroyWater`, `Clear`, `Daylight`, `TurnHellfire`. Это «химия» поверхностей:
  - огонь + вода → пар;
  - вода + молния → электрифицированная вода;
  - холод → лёд.
- Статусы тоже взаимодействуют с поверхностями: BURNING имеет `SurfaceChange = Ignite` (горящий поджигает масло),
  WET и подобные снимаются группой `SG_Surface`.
- Условия: `InSurface` (37), `Surface` (32), `IsInSunlight`, `HasObscuredState` (облака дают затенение).
- Поиск пути и AI: `Character.PathInfluence` задаёт «цену» поверхностей. AI обходит огонь.
- `Wall`- и `Zone`-действия создают поверхности по геометрии (`SurfaceType`, `SurfaceLifetime`, `SurfaceGrowStep`).

## 3. Выводы для нашего движка

1. Разделение «шаблон мира / механика» сохраняем: `ItemDef` (механика) ≠ `ItemPrefab` (визуал, сцена).
2. Магические предметы = `modifiers` + `features` (пассивки) + `grantedActions` + `onHit` эффекты. Тот же словарь,
   что у фич персонажа, без отдельной подсистемы.
3. Свойства оружия 2024 — типизированный набор (`light`, `finesse`, `heavy`, `reach`, `thrown{range}`, `versatile{die}`,
   `ammunition{range}`, `loading`, `twoHanded`) **плюс** поле `mastery: 'cleave'|'graze'|'nick'|'push'|'sap'|'slow'|'topple'|'vex'`.
   Правило мастерства срабатывает как триггер `onHit` или `onMiss`, если у персонажа открыто мастерство этого вида оружия (см. 11).
4. Расходник = действие (`ActionDef`) с `consumesItem: true`. «Мгновенный статус» как носитель эффекта не нужен.
5. Поверхности — отдельный тип данных `HazardDef`:
   - `layer: 'ground' | 'cloud'`;
   - `onEnter` / `onStartTurn` / `whileInside` с эффектами и спасбросками;
   - `obscurity`, `difficultTerrain`;
   - таблица взаимодействий `reactions: { fire: 'ignite' … }`.

   Для 5e-кампании химию можно урезать до нужного минимума: огонь, вода, лёд, масло, туман/тьма.
