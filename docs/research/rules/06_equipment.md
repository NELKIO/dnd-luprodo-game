# 06. Снаряжение и магические предметы (SRD 5.2.1)

> **Источник истины:** SRD 5.2.1, глава «Equipment» (строки ~5635–6971 в
> `sources/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md`), «Magic Items» (14197–17351), статьи Rules Glossary
> «Carrying Capacity», «Improvised Weapons», «Unarmed Strike», «Utilize», «Burning», раздел «Attack [Action]».
> Официальный PDF: `sources/srd_5.2.1_official/SRD_CC_v5.2.1.pdf`.
>
> **Индекс магических предметов:** `magic_items_index.csv` (258 записей SRD, русские пересказы своими словами,
> флаги настройки/зарядов/проклятия, оценка сложности реализации).
>
> **Сверка с датасетами (2026-12-18):**
> - 5e-bits 2024 (`5e-SRD-Equipment.json`, 182 записи): все 38 видов оружия и 13 доспехов совпадают с SRD по урону,
>   свойствам, мастерству, весу и цене. Мелочь: у Shield `don_time/doff_time = null` (в SRD — Utilize action).
>   Магические предметы: 277 записей — варианты разбиты отдельно (Armor +1/+2/+3, Horn of Valhalla по металлам и т.п.),
>   по составу соответствуют 258 статьям SRD. Открытый issue 5e-bits/5e-srd-api#1592: у Figurine of Wondrous Power
>   нет блока Giant Fly.
> - Open5e srd-2024 (`Weapon.json` 38, `Armor.json` 13, `WeaponPropertyAssignment.json`): совпадают с SRD; мастерство
>   хранится как свойство с `type: "Mastery"`. `MagicItem.json` — 760 строк (каждый «+1 Weapon» развёрнут по всем
>   базовым видам оружия/доспехов) — для индекса неудобно, для лута удобно.
> - Foundry dnd5e `packs/_source/equipment24` — 632 YAML-документа (оружие, доспехи, инструменты, снаряжение,
>   магические предметы с Activities).
> - Ошибка конвертации в `your5e` (очищенная версия): в свойстве Thrown «throw the **wwizareapon**» — в PDF и в
>   `.untouched.md` текст корректный («throw the weapon»).
>
> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the
> Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
> Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

---

## 1. Монеты и торговля

| Coin | Стоимость в GP |
|---|---|
| Copper Piece (CP, медная) | 1/100 |
| Silver Piece (SP, серебряная) | 1/10 |
| Electrum Piece (EP, электрумовая) | 1/2 |
| Gold Piece (GP, золотая) | 1 |
| Platinum Piece (PP, платиновая) | 10 |

- **50 монет = 1 фунт** веса.
- **Selling Equipment (продажа):** снаряжение продаётся за **половину цены**; trade goods, самоцветы и предметы
  искусства — за полную стоимость. Цены магических предметов — по редкости (см. §9.3).
- Для движка: хранить деньги в **CP как целое** (`int64`), отображать в GP/SP/CP.

---

## 2. Оружие (Weapons)

Каждое оружие: **Category** (Simple/Martial), **Melee/Ranged**, урон и тип, **Properties**, **Mastery**, вес, цена.
**Weapon Proficiency (владение оружием):** без владения нельзя добавить PB к атаке (сама атака возможна).
Монстр владеет любым оружием из своего стат-блока.

### 2.1. Таблица оружия SRD 5.2.1 (38 видов)

| Weapon | Кат. | Тип | Урон | Properties | Mastery | Вес | Цена |
|---|---|---|---|---|---|---|---|
| Club | Simple | Melee | 1d4 Bludgeoning | Light | Slow | 2 lb | 1 SP |
| Dagger | Simple | Melee | 1d4 Piercing | Finesse, Light, Thrown (20/60) | Nick | 1 lb | 2 GP |
| Greatclub | Simple | Melee | 1d8 Bludgeoning | Two-Handed | Push | 10 lb | 2 SP |
| Handaxe | Simple | Melee | 1d6 Slashing | Light, Thrown (20/60) | Vex | 2 lb | 5 GP |
| Javelin | Simple | Melee | 1d6 Piercing | Thrown (30/120) | Slow | 2 lb | 5 SP |
| Light Hammer | Simple | Melee | 1d4 Bludgeoning | Light, Thrown (20/60) | Nick | 2 lb | 2 GP |
| Mace | Simple | Melee | 1d6 Bludgeoning | — | Sap | 4 lb | 5 GP |
| Quarterstaff | Simple | Melee | 1d6 Bludgeoning | Versatile (1d8) | Topple | 4 lb | 2 SP |
| Sickle | Simple | Melee | 1d4 Slashing | Light | Nick | 2 lb | 1 GP |
| Spear | Simple | Melee | 1d6 Piercing | Thrown (20/60), Versatile (1d8) | Sap | 3 lb | 1 GP |
| Dart | Simple | Ranged | 1d4 Piercing | Finesse, Thrown (20/60) | Vex | 1/4 lb | 5 CP |
| Light Crossbow | Simple | Ranged | 1d8 Piercing | Ammunition (80/320; Bolt), Loading, Two-Handed | Slow | 5 lb | 25 GP |
| Shortbow | Simple | Ranged | 1d6 Piercing | Ammunition (80/320; Arrow), Two-Handed | Vex | 2 lb | 25 GP |
| Sling | Simple | Ranged | 1d4 Bludgeoning | Ammunition (30/120; Bullet) | Slow | — | 1 SP |
| Battleaxe | Martial | Melee | 1d8 Slashing | Versatile (1d10) | Topple | 4 lb | 10 GP |
| Flail | Martial | Melee | 1d8 Bludgeoning | — | Sap | 2 lb | 10 GP |
| Glaive | Martial | Melee | 1d10 Slashing | Heavy, Reach, Two-Handed | Graze | 6 lb | 20 GP |
| Greataxe | Martial | Melee | 1d12 Slashing | Heavy, Two-Handed | Cleave | 7 lb | 30 GP |
| Greatsword | Martial | Melee | 2d6 Slashing | Heavy, Two-Handed | Graze | 6 lb | 50 GP |
| Halberd | Martial | Melee | 1d10 Slashing | Heavy, Reach, Two-Handed | Cleave | 6 lb | 20 GP |
| Lance | Martial | Melee | 1d10 Piercing | Heavy, Reach, Two-Handed (unless mounted) | Topple | 6 lb | 10 GP |
| Longsword | Martial | Melee | 1d8 Slashing | Versatile (1d10) | Sap | 3 lb | 15 GP |
| Maul | Martial | Melee | 2d6 Bludgeoning | Heavy, Two-Handed | Topple | 10 lb | 10 GP |
| Morningstar | Martial | Melee | 1d8 Piercing | — | Sap | 4 lb | 15 GP |
| Pike | Martial | Melee | 1d10 Piercing | Heavy, Reach, Two-Handed | Push | 18 lb | 5 GP |
| Rapier | Martial | Melee | 1d8 Piercing | Finesse | Vex | 2 lb | 25 GP |
| Scimitar | Martial | Melee | 1d6 Slashing | Finesse, Light | Nick | 3 lb | 25 GP |
| Shortsword | Martial | Melee | 1d6 Piercing | Finesse, Light | Vex | 2 lb | 10 GP |
| Trident | Martial | Melee | 1d8 Piercing | Thrown (20/60), Versatile (1d10) | Topple | 4 lb | 5 GP |
| Warhammer | Martial | Melee | 1d8 Bludgeoning | Versatile (1d10) | Push | 5 lb | 15 GP |
| War Pick | Martial | Melee | 1d8 Piercing | Versatile (1d10) | Sap | 2 lb | 5 GP |
| Whip | Martial | Melee | 1d4 Slashing | Finesse, Reach | Slow | 3 lb | 2 GP |
| Blowgun | Martial | Ranged | 1 Piercing | Ammunition (25/100; Needle), Loading | Vex | 1 lb | 10 GP |
| Hand Crossbow | Martial | Ranged | 1d6 Piercing | Ammunition (30/120; Bolt), Light, Loading | Vex | 3 lb | 75 GP |
| Heavy Crossbow | Martial | Ranged | 1d10 Piercing | Ammunition (100/400; Bolt), Heavy, Loading, Two-Handed | Push | 18 lb | 50 GP |
| Longbow | Martial | Ranged | 1d8 Piercing | Ammunition (150/600; Arrow), Heavy, Two-Handed | Slow | 2 lb | 50 GP |
| Musket | Martial | Ranged | 1d12 Piercing | Ammunition (40/120; Bullet), Loading, Two-Handed | Slow | 10 lb | 500 GP |
| Pistol | Martial | Ranged | 1d10 Piercing | Ammunition (30/90; Bullet), Loading | Vex | 3 lb | 250 GP |

Заметки:
- **Огнестрел (Musket, Pistol) входит в SRD 5.2.1** как Martial Ranged; SRD отмечает, что для 1 уровня он слишком
  дорог и доступен на усмотрение мастера. Для сеттинга академии можно исключить или сделать редкостью.
- **Blowgun** наносит фиксированный 1 урон — модификатор характеристики к фиксированному урону **не добавляется**
  («Damage Rolls» в Playing the Game).
- Новые/изменённые относительно 2014: Spear — Thrown + Versatile, Trident 1d8, War Pick — Versatile (1d10), Lance —
  Two-Handed «unless mounted», Heavy у Longbow и Heavy Crossbow.

### 2.2. Свойства оружия (Properties) — точные правила

| Property | Правило |
|---|---|
| **Ammunition (боеприпасы)** | Дальняя атака только при наличии боеприпаса указанного типа; каждая атака тратит 1 шт. Достать боеприпас — часть атаки (для одноручного оружия нужна свободная рука для заряжания). После боя за **1 минуту** можно собрать **половину** (с округлением вниз) потраченного. |
| **Finesse (фехтовальное)** | Для атаки и урона — Str **или** Dex на выбор, одинаково для обоих бросков. |
| **Heavy (тяжёлое)** | **Disadvantage** на атаки: Melee — если Str < 13; Ranged — если Dex < 13. |
| **Light (лёгкое)** | Если в свой ход вы совершаете **Attack action** и атакуете Light-оружием, можно позже в тот же ход сделать **одну доп. атаку Bonus Action** **другим** Light-оружием; к урону доп. атаки модификатор характеристики **не добавляется** (кроме отрицательного). |
| **Loading (перезарядка)** | При использовании действия, Bonus Action или Reaction для выстрела — только **один** боеприпас, независимо от числа атак (т.е. Extra Attack не помогает). |
| **Range (дистанция)** | Два числа: нормальная/максимальная дистанция. За нормальной — **Disadvantage**; за максимальной атаковать нельзя. |
| **Reach (досягаемость)** | +5 фт к досягаемости при атаке и для Opportunity Attacks этим оружием. |
| **Thrown (метательное)** | Можно метнуть для дальней атаки и **достать оружие как часть атаки**. Для Melee-оружия используется тот же модификатор, что и для рукопашной атаки им (Str, или Dex при Finesse). |
| **Two-Handed (двуручное)** | Требует двух рук **при атаке**. |
| **Versatile (универсальное)** | Можно в одной или двух руках; урон в скобках — при рукопашной атаке двумя руками. |

**Equipping and Unequipping Weapons (Attack action):** в рамках каждой атаки Attack action можно **экипировать
или убрать одно оружие** (до или после атаки); экипировать — достать из ножен или поднять, убрать — вложить,
спрятать или бросить. Плюс вне этого — **одно бесплатное взаимодействие с объектом за ход** (во время движения
или действия); остальные требуют **Utilize action**.

**Improvised Weapons (импровизированное оружие):** предмет как оружие (ножка стола, сковорода) **или** настоящее
оружие, использованное не по назначению (Ranged оружие в рукопашную, метание Melee-оружия без Thrown):
**без PB к атаке**, урон **1d4** подходящего типа, метание 20/60; если предмет похож на оружие, мастер может считать
его этим оружием (ножка стола = Club).

**Unarmed Strike (безоружный удар)** — не оружие; три варианта: **Damage** (атака Str + PB, урон 1 + Str mod
Bludgeoning), **Grapple** и **Shove** (спасбросок цели Str или Dex на выбор цели против DC 8 + Str mod + PB).
Подробно — `02_combat.md`.

### 2.3. Weapon Mastery (мастерство оружия) — точные эффекты

Свойство мастерства есть у каждого оружия, но использовать его может только персонаж с особенностью, которая это
открывает (классовая **Weapon Mastery**). Русские названия ниже — рабочие, официальные — см. `glossary_ru_en.md`.

| Mastery | Триггер | Эффект | Ограничения |
|---|---|---|---|
| **Cleave (рассечение)** | **Попадание** рукопашной атакой | Доп. атака тем же оружием по **второму** существу в 5 фт от первого и в вашей досягаемости; при попадании — урон оружия **без** модификатора характеристики (кроме отрицательного) | 1 раз в ход |
| **Graze (задевание)** | **Промах** атакой | Урон цели = модификатору характеристики, использованному для атаки; тип — как у оружия; увеличивается только ростом модификатора | — |
| **Nick (надрез)** | Доп. атака свойства **Light** | Доп. атаку можно сделать **в рамках Attack action**, а не Bonus Action | 1 раз в ход |
| **Push (толчок)** | **Попадание** | Оттолкнуть существо **Large или меньше** до 10 фт прямо от себя | — |
| **Sap (ослабление)** | **Попадание** | Цель получает **Disadvantage** на **следующий** бросок атаки до начала вашего следующего хода | — |
| **Slow (замедление)** | **Попадание с уроном** | Speed цели −10 фт до начала вашего следующего хода | Несколько попаданий Slow не складываются сверх −10 фт |
| **Topple (опрокидывание)** | **Попадание** | Цель — спасбросок **Con**, DC 8 + модификатор атаки + PB; провал — **Prone** | — |
| **Vex (раздражение)** | **Попадание с уроном** | **Advantage** на **следующий** ваш бросок атаки по этому существу до конца вашего следующего хода | — |

**Кто получает Weapon Mastery (SRD 5.2.1):**

| Класс | Кол-во видов оружия по уровням | Ограничение | Смена |
|---|---|---|---|
| **Barbarian** | 2 (1 ур.) → 3 (4 ур.) → 4 (10 ур.) | Simple или Martial **Melee** | 1 вид после Long Rest |
| **Fighter** | 3 (1) → 4 (4) → 5 (10) → 6 (16) | Simple или Martial | 1 вид после Long Rest |
| **Paladin** | 2 | оружие, которым владеет | все виды после Long Rest |
| **Ranger** | 2 | оружие, которым владеет | все виды после Long Rest |
| **Rogue** | 2 | оружие, которым владеет | все виды после Long Rest |

Bard, Cleric, Druid, Monk, Sorcerer, Warlock, Wizard в SRD мастерства не получают. В PHB 2024 есть черта
Weapon Master, дающая мастерство, — её **нет в SRD**.

Взаимодействия, важные для кода:
- **Light + Nick + Two-Weapon Fighting:** Light даёт доп. атаку Bonus Action; Nick переносит её в Attack action
  (освобождая Bonus Action); Two-Weapon Fighting (Fighting Style feat) возвращает модификатор к урону доп. атаки.
- **Cleave** — это доп. **атака**, а не доп. урон: она может критовать, на неё действуют Advantage/Disadvantage.
- **Graze** срабатывает на промах — нужен хук `onAttackMissed`; Graze-урон — не «попадание», on-hit эффекты не
  срабатывают.
- **Vex/Slow** требуют «попадание **и** урон» (урон 0 после Resistance/Immunity — вопрос интерпретации; предлагаем
  считать, что урон > 0).
- **Topple DC** использует тот же модификатор, что и атака (Str или Dex для Finesse).

---

## 3. Доспехи (Armor)

| Armor | Категория | AC | Str | Stealth | Вес | Цена |
|---|---|---|---|---|---|---|
| Padded Armor | Light | 11 + Dex | — | Disadvantage | 8 lb | 5 GP |
| Leather Armor | Light | 11 + Dex | — | — | 10 lb | 10 GP |
| Studded Leather Armor | Light | 12 + Dex | — | — | 13 lb | 45 GP |
| Hide Armor | Medium | 12 + Dex (max 2) | — | — | 12 lb | 10 GP |
| Chain Shirt | Medium | 13 + Dex (max 2) | — | — | 20 lb | 50 GP |
| Scale Mail | Medium | 14 + Dex (max 2) | — | Disadvantage | 45 lb | 50 GP |
| Breastplate | Medium | 14 + Dex (max 2) | — | — | 20 lb | 400 GP |
| Half Plate Armor | Medium | 15 + Dex (max 2) | — | Disadvantage | 40 lb | 750 GP |
| Ring Mail | Heavy | 14 | — | Disadvantage | 40 lb | 30 GP |
| Chain Mail | Heavy | 16 | Str 13 | Disadvantage | 55 lb | 75 GP |
| Splint Armor | Heavy | 17 | Str 15 | Disadvantage | 60 lb | 200 GP |
| Plate Armor | Heavy | 18 | Str 15 | Disadvantage | 65 lb | 1 500 GP |
| Shield | Shield | +2 | — | — | 6 lb | 10 GP |

- **Don/Doff (надеть/снять):** Light — 1 мин / 1 мин; Medium — 5 мин / 1 мин; Heavy — 10 мин / 5 мин;
  Shield — **Utilize action** / Utilize action.
- **Strength:** если Str ниже указанной — **Speed −10 фт**.
- **Stealth:** Disadvantage на Dex (Stealth).
- **Базовый AC без брони:** 10 + Dex. Классовые альтернативы (Unarmored Defense Barbarian/Monk, Draconic Resilience
  у Sorcerer и т.п.) — **только одна формула AC одновременно** (правило мультикласса «Armor Class»).
- **One at a Time:** один доспех и один щит одновременно.

### 3.1. Armor Training (тренированность с доспехами)

- Носите Light/Medium/Heavy **без обучения** → **Disadvantage на любой D20 Test, связанный со Str или Dex**, и
  **нельзя творить заклинания**.
- Щит без обучения → **не даёт бонус AC**.

| Класс | Armor Training | Weapon Proficiencies |
|---|---|---|
| Barbarian | Light, Medium, Shields | Simple, Martial |
| Bard | Light | Simple |
| Cleric | Light, Medium, Shields | Simple |
| Druid | Light, Shields | Simple |
| Fighter | Light, Medium, Heavy, Shields | Simple, Martial |
| Monk | — | Simple + Martial с Light |
| Paladin | Light, Medium, Heavy, Shields | Simple, Martial |
| Ranger | Light, Medium, Shields | Simple, Martial |
| Rogue | Light | Simple + Martial с Finesse или Light |
| Sorcerer | — | Simple |
| Warlock | Light | Simple |
| Wizard | — | Simple |

Monk weapons (для Martial Arts): Simple Melee + Martial Melee со свойством Light.

---

## 4. Инструменты (Tools)

Каждый инструмент: **Ability** (характеристика проверки), **Utilize** (что можно сделать Utilize action, с DC),
**Craft** (что можно изготовить), **Variants** (каждый вариант — отдельное владение).
**Tool Proficiency:** +PB к проверкам с инструментом; **если вдобавок есть владение подходящим навыком — Advantage**.

| Tool | Цена | Ability | Utilize (DC) | Craft |
|---|---|---|---|---|
| Alchemist's Supplies | 50 GP | Int | опознать вещество (15), развести огонь (15) | Acid, Alchemist's Fire, Component Pouch, Oil, Paper, Perfume |
| Brewer's Supplies | 20 GP | Int | обнаружить яд в напитке (15), опознать алкоголь (10) | Antitoxin |
| Calligrapher's Supplies | 10 GP | Dex | текст, защищённый от подделки (15) | Ink, Spell Scroll |
| Carpenter's Tools | 8 GP | Str | заколотить/вскрыть дверь или ящик (20) | Club, Greatclub, Quarterstaff, Barrel, Chest, Ladder, Pole, Portable Ram, Torch |
| Cartographer's Tools | 15 GP | Wis | набросать карту небольшой области (15) | Map |
| Cobbler's Tools | 5 GP | Dex | Advantage на следующую Acrobatics носителя (10) | Climber's Kit |
| Cook's Utensils | 1 GP | Wis | улучшить вкус (10), обнаружить испорченное/отравленное (15) | Rations |
| Glassblower's Tools | 30 GP | Int | что было в стеклянном сосуде за 24 ч (15) | Glass Bottle, Magnifying Glass, Spyglass, Vial |
| Jeweler's Tools | 25 GP | Int | оценить самоцвет (15) | Arcane Focus, Holy Symbol |
| Leatherworker's Tools | 5 GP | Dex | узор на коже (10) | Sling, Whip, Hide/Leather/Studded Leather Armor, Backpack, кейсы, Parchment, Pouch, Quiver, Waterskin |
| Mason's Tools | 10 GP | Str | выбить символ/отверстие в камне (10) | Block and Tackle |
| Painter's Supplies | 10 GP | Wis | узнаваемое изображение увиденного (10) | Druidic Focus, Holy Symbol |
| Potter's Tools | 10 GP | Int | что было в керамике за 24 ч (15) | Jug, Lamp |
| Smith's Tools | 20 GP | Str | вскрыть дверь/ящик (20) | Melee-оружие (кроме Club, Greatclub, Quarterstaff, Whip), Medium (кроме Hide) и Heavy доспехи, Ball Bearings, Bucket, Caltrops, Chain, Crowbar, пули, Grappling Hook, Iron Pot, Iron Spikes |
| Tinker's Tools | 50 GP | Dex | собрать Tiny поделку из хлама, распадается через 1 мин (20) | Musket, Pistol, Bell, Bullseye/Hooded Lantern, Flask, Hunting Trap, Lock, Manacles, Mirror, Shovel, Signal Whistle, Tinderbox |
| Weaver's Tools | 1 GP | Dex | зашить одежду (10), вышить Tiny узор (10) | Padded Armor, Basket, Bedroll, Blanket, Fine Clothes, Net, Robe, Rope, Sack, String, Tent, Traveler's Clothes |
| Woodcarver's Tools | 1 GP | Dex | вырезать узор (10) | Club, Greatclub, Quarterstaff, Ranged оружие (кроме Pistol, Musket, Sling), Arcane/Druidic Focus, Arrows, Bolts, Ink Pen, Needles |
| Disguise Kit | 25 GP | Cha | грим (10) | Costume |
| Forgery Kit | 15 GP | Dex | подделать ≤10 слов почерка (15), печать (20) | — |
| Gaming Set | varies | Wis | заметить шулерство (10), выиграть (20) | варианты: dice, dragonchess, playing cards, three-dragon ante |
| Herbalism Kit | 5 GP | Int | опознать растение (10) | Antitoxin, Candle, Healer's Kit, Potion of Healing |
| Musical Instrument | varies | Cha | сыграть известную мелодию (10), импровизировать (15) | варианты: bagpipes, drum, dulcimer, flute, horn, lute, lyre, pan flute, shawm, viol |
| Navigator's Tools | 25 GP | Wis | проложить курс (10), определить позицию по звёздам (15) | — |
| Poisoner's Kit | 50 GP | Int | обнаружить отравленный предмет (10) | Basic Poison |
| Thieves' Tools | 25 GP | Dex | вскрыть замок (15), обезвредить ловушку (15) | — |

Для CRPG важнее всего: **Thieves' Tools** (замки/ловушки), **Herbalism Kit** (зелья лечения), **Alchemist's
Supplies** (метательные алхимические предметы), **Calligrapher's Supplies** (свитки), **Smith's Tools** (крафт
оружия/брони), **Disguise Kit** (социальные квесты).

---

## 5. Снаряжение искателя приключений (Adventuring Gear) — что важно для CRPG

Полный прайс (≈80 позиций) есть в SRD и в датасетах (5e-bits `adventuring-gear`, Open5e `Item.json`, Foundry
`equipment24/adventuring-gear`). Ниже — предметы с **игровой механикой**.

### 5.1. Боевые расходники (заменяют одну атаку в Attack action)

| Item | Цена | Дистанция | Спасбросок | Эффект |
|---|---|---|---|---|
| **Acid** | 25 GP | 20 фт, существо или объект | Dex, DC 8 + Dex mod + PB | 2d6 Acid |
| **Alchemist's Fire** | 50 GP | 20 фт | Dex, то же DC | 1d4 Fire и **Burning** (1d4 Fire в начале каждого хода; потушить — действием упасть Prone и кататься, или облить/погрузить) |
| **Holy Water** | 25 GP | 20 фт, существо | Dex, то же DC | 2d8 Radiant, если цель Fiend или Undead |
| **Net** | 1 GP | 15 фт | Dex, то же DC | **Restrained**, пока не освободится; Huge+ — автоуспех. Освобождение: действие + Str (Athletics) DC 10 (сама цель или существо в 5 фт); сеть AC 10, 5 HP, Immunity к Bludgeoning/Poison/Psychic |
| **Oil (метнуть)** | 1 SP | 20 фт | Dex, то же DC | Покрыта маслом на 1 мин; если получит Fire — +5 Fire |
| **Torch (как оружие)** | 1 CP | рукопашная | атака | Simple Melee, 1 Fire при попадании |

DC алхимии и сети в 2024 — **8 + Dex mod + PB** (а не фиксированное, как в 2014) — масштабируется с уровнем.

### 5.2. Контроль местности (Utilize action)

| Item | Цена | Эффект |
|---|---|---|
| **Ball Bearings** | 1 GP | Рассыпать: ровный квадрат 10×10 фт в пределах 10 фт. Существо, впервые за ход входящее в область: Dex DC 10 или **Prone**. Сбор — 10 мин |
| **Caltrops** | 1 GP | Квадрат 5×5 фт в пределах 5 фт. Впервые за ход входящий: Dex DC 15 или 1 Piercing и **Speed 0** до начала своего следующего хода. Сбор — 10 мин |
| **Oil (разлить)** | 1 SP | Квадрат 5×5 фт в 5 фт; если поджечь — горит до конца хода через 2 раунда (12 с), 5 Fire при входе или окончании хода в области (не чаще 1 раза в ход) |
| **Hunting Trap** | 5 GP | Установить; наступивший: Dex DC 13 или 1d4 Piercing и Speed 0 до начала своего хода, затем привязан цепью (~3 фт); освободиться — действие + Str (Athletics) DC 13, каждый провал — 1 Piercing |

### 5.3. Лечение, связывание, утилиты

| Item | Цена | Механика |
|---|---|---|
| **Healer's Kit** | 5 GP | 10 использований; Utilize — **стабилизировать** существо на 0 HP без проверки Medicine |
| **Potion of Healing** | 50 GP | Магический предмет; **Bonus Action** выпить или дать существу в 5 фт: 2d4 + 2 HP |
| **Antitoxin** | 50 GP | Bonus Action: Advantage на спасброски против Poisoned 1 час |
| **Basic Poison** | 100 GP | Bonus Action: покрыть оружие или 3 боеприпаса; +1d4 Poison при Piercing/Slashing уроне; 1 мин или до нанесения |
| **Rope** | 1 GP | Узел — Utilize + Dex (Sleight of Hand) DC 10; связать можно только Grappled/Incapacitated/Restrained; связанные ноги — Restrained; побег Dex (Acrobatics) DC 15; порвать Str (Athletics) DC 20 |
| **Chain** | 5 GP | Опутать Grappled/Incapacitated/Restrained существо в 5 фт: Str (Athletics) DC 13; побег DC 18 (Acrobatics), разорвать DC 20 |
| **Manacles** | 2 GP | Small/Medium Grappled/Incapacitated/Restrained: Dex (Sleight of Hand) DC 13; связанный — Disadvantage на атаки (Restrained, если прикован); побег DC 20, разорвать DC 25; замок — Thieves' Tools DC 15 |
| **Grappling Hook** | 2 GP | Utilize: зацепить за выступ в 50 фт — Dex (Acrobatics) DC 13; с верёвкой — лезть |
| **Climber's Kit** | 25 GP | Utilize: закрепиться; падение не более 25 фт от якоря |
| **Crowbar** | 2 GP | Advantage на Str проверки с рычагом |
| **Portable Ram** | 4 GP | +4 к Str проверке выбить дверь; помощник даёт Advantage |
| **Lock** | 10 GP | Без ключа — Thieves' Tools, Dex (Sleight of Hand) DC 15 |
| **Spell Scroll (Cantrip / Level 1)** | 30 / 50 GP | Заклинание из своего классового списка, без материальных компонентов; DC 13, атака +5 |
| **Book** | 25 GP | +5 к Int (Arcana/History/Nature/Religion) по теме книги |
| **Map** | 1 GP | +5 к Wis (Survival) для ориентирования в отображённой местности |
| **Perfume** | 5 GP | 1 час Advantage на Persuasion к Indifferent гуманоиду в 5 фт |
| **Costume** | 5 GP | Advantage на проверки, чтобы выдать себя за изображаемого |
| **Bell / Signal Whistle** | 1 GP / 5 CP | Utilize: звук слышен на 60 / 600 фт |

### 5.4. Свет

| Источник | Яркий свет | Тусклый свет | Время/топливо |
|---|---|---|---|
| Candle | 5 фт | +5 фт | 1 час |
| Torch | 20 фт | +20 фт | 1 час |
| Lamp | 15 фт | +30 фт | Oil, 6 часов на флягу |
| Hooded Lantern | 30 фт | +30 фт | Oil 6 ч; Bonus Action — прикрыть до Dim 5 фт |
| Bullseye Lantern | Cone 60 фт | +60 фт | Oil 6 ч |

Tinderbox: зажечь свечу/лампу/факел — **Bonus Action**, другой огонь — 1 минута.

### 5.5. Контейнеры, фокусы, боеприпасы, наборы

- **Ammunition:** Arrows 20 шт. (1 GP, Quiver), Bolts 20 (1 GP, Case), Firearm Bullets 10 (3 GP, Pouch),
  Sling Bullets 20 (4 CP, Pouch), Needles 50 (1 GP, Pouch).
- **Spellcasting Focus:** Arcane Focus (Crystal, Orb, Rod, Staff, Wand — Sorcerer/Warlock/Wizard), Druidic Focus
  (sprig of mistletoe, wooden staff, yew wand — Druid/Ranger), Holy Symbol (Amulet, Emblem на ткани/щите,
  Reliquary — Cleric/Paladin), Musical Instrument (Bard). Фокус заменяет материальные компоненты без цены, если они
  не расходуются. **Component Pouch** (25 GP) — то же для любого кастера.
- **Контейнеры:** Backpack 30 lb / 1 куб. фут, Sack 30 lb, Pouch 6 lb, Basket 40 lb, Chest 12 куб. футов,
  Quiver 20 стрел, Bolt Case 20 болтов.
- **Packs:** Burglar's 16 GP, Diplomat's 39 GP, Dungeoneer's 12 GP, Entertainer's 40 GP, Explorer's 10 GP,
  Priest's 33 GP, Scholar's 40 GP (состав — в SRD/датасетах).
- **Bedroll / Blanket:** автоуспех / Advantage на спасброски против экстремального холода.

---

## 6. Ездовые животные и транспорт (кратко)

- Mounts (грузоподъёмность / цена): Camel 450 lb / 50 GP, Elephant 1 320 lb / 200 GP, Draft Horse 540 lb / 50 GP,
  Riding Horse 480 lb / 75 GP, Mastiff 195 lb / 25 GP, Mule 420 lb / 8 GP, Pony 225 lb / 30 GP,
  Warhorse 540 lb / 400 GP. Стат-блоки животных — в «Monsters».
- Тянущее животное везёт до **×5** базовой грузоподъёмности (включая повозку).
- **Barding** (броня для скакуна): любой доспех, цена ×4, вес ×2.
- Сёдла: Military Saddle — Advantage удержаться в седле; Exotic Saddle — для летающих/водных.
- Повозки: Carriage, Cart, Chariot, Sled, Wagon. Корабли: Airship, Galley, Keelboat, Longship, Rowboat, Sailing Ship,
  Warship (скорость, экипаж, AC, HP, Damage Threshold, цена).
- Быт: Lifestyle Expenses (Wretched … Aristocratic, 0–10 GP/день), еда и ночлег, Hirelings (2 GP/день обученный,
  2 SP/день необученный), услуги заклинаний (Cantrip 30 GP … 9 ур. 100 000 GP, доступность по размеру поселения).

---

## 7. Вес и грузоподъёмность (Carrying Capacity)

- По умолчанию SRD говорит: «обычно можно не считать вес», правило включается, когда несут необычно тяжёлое.
- **Carrying Capacity (Rules Glossary):** Tiny Str×7.5 lb; Small/Medium Str×15 lb; Large ×30; Huge ×60;
  Gargantuan ×120. **Drag/Lift/Push** — вдвое больше. Если тащите/поднимаете больше, чем можете нести —
  **Speed не выше 5 фт**.
- **В SRD 5.2.1 нет варианта Encumbrance** (порогов Str×5 / Str×10 из PHB 2014). Для CRPG рекомендуем:
  либо только жёсткий лимит грузоподъёмности, либо собственные пороги «как в BG3» (BG3: Encumbered / Heavily
  Encumbered со снижением скорости) — это будет **наше домашнее правило**, его нужно пометить в данных.
- Goliath **Powerful Build** — считается на размер больше; Boots of Striding and Springing — Speed не снижается
  от груза.

---

## 8. Стартовое снаряжение и крафт

### 8.1. Стартовое снаряжение классов (вариант A или золото)

| Класс | (A) | (B) |
|---|---|---|
| Barbarian | Greataxe, 4 Handaxes, Explorer's Pack, 15 GP | 75 GP |
| Bard | Leather Armor, 2 Daggers, Musical Instrument, Entertainer's Pack, 19 GP | 90 GP |
| Cleric | Chain Shirt, Shield, Mace, Holy Symbol, Priest's Pack, 7 GP | 110 GP |
| Druid | Leather Armor, Shield, Sickle, Druidic Focus (Quarterstaff), Explorer's Pack, Herbalism Kit, 9 GP | 50 GP |
| Fighter | (A) Chain Mail, Greatsword, Flail, 8 Javelins, Dungeoneer's Pack, 4 GP; (B) Studded Leather, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Dungeoneer's Pack, 11 GP | (C) 155 GP |
| Monk | Spear, 5 Daggers, Artisan's Tools или Musical Instrument, Explorer's Pack, 11 GP | 50 GP |
| Paladin | Chain Mail, Shield, Longsword, 6 Javelins, Holy Symbol, Priest's Pack, 9 GP | 150 GP |
| Ranger | Studded Leather, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Druidic Focus (mistletoe), Explorer's Pack, 7 GP | 150 GP |
| Rogue | Leather Armor, 2 Daggers, Shortsword, Shortbow, 20 Arrows, Quiver, Thieves' Tools, Burglar's Pack, 8 GP | 100 GP |
| Sorcerer | Spear, 2 Daggers, Arcane Focus (crystal), Dungeoneer's Pack, 28 GP | 50 GP |
| Warlock | Leather Armor, Sickle, 2 Daggers, Arcane Focus (orb), Book (occult lore), Scholar's Pack, 15 GP | 100 GP |
| Wizard | 2 Daggers, Arcane Focus (Quarterstaff), Robe, Spellbook, Scholar's Pack, 5 GP | 55 GP |

Плюс снаряжение предыстории (пакет или 50 GP, см. `05_species_backgrounds_feats.md`). Золото можно сразу потратить
по ценам «Equipment». Старт на высоком уровне — таблица в `05`, §1.4.

### 8.2. Крафт немагических предметов

- Нужен **инструмент из списка Craft** и владение им (помощники — тоже с владением).
- **Сырьё:** половина цены предмета (с округлением вниз).
- **Время:** цена в GP / 10 = дни по 8 часов (дробь округляется вверх); дни не обязательно подряд; время делится
  на число работающих (обычно максимум 1 помощник).
- **Potion of Healing:** владение Herbalism Kit, 25 GP сырья, 1 день.
- **Spell Scrolls:** владение Arcana **или** Calligrapher's Supplies; заклинание подготовлено каждый день работы;
  материальные компоненты под рукой (расходуемые тратятся по завершении). Свиток использует ваш DC и бонус атаки.

| Уровень | Время | Цена |
|---|---|---|
| Cantrip | 1 день | 15 GP |
| 1 | 1 день | 25 GP |
| 2 | 3 дня | 100 GP |
| 3 | 5 дней | 150 GP |
| 4 | 10 дней | 1 000 GP |
| 5 | 25 дней | 1 500 GP |
| 6 | 40 дней | 10 000 GP |
| 7 | 50 дней | 12 500 GP |
| 8 | 60 дней | 15 000 GP |
| 9 | 120 дней | 50 000 GP |

### 8.3. Крафт магических предметов

- Владение **Arcana** у вас и помощников; инструмент по категории: Armor — Leatherworker's/Smith's/Weaver's;
  Potion — Alchemist's или Herbalism; Ring — Jeweler's; Rod/Staff/Wand — Woodcarver's; Scroll — Calligrapher's;
  Weapon — Leatherworker's/Smith's/Woodcarver's; Wondrous — Tinker's или инструмент базового предмета.
- Если предмет творит заклинания — все они должны быть подготовлены каждый день работы.
- Сырьё в городе доступно с шансом 75 %, в других поселениях 25 %; при неудаче — ждать ≥ 7 дней.
- Базовый предмет (оружие/доспех) оплачивается или крафтится отдельно.

| Редкость | Время | Стоимость |
|---|---|---|
| Common | 5 дней | 50 GP |
| Uncommon | 10 дней | 200 GP |
| Rare | 50 дней | 2 000 GP |
| Very Rare | 125 дней | 20 000 GP |
| Legendary | 250 дней | 100 000 GP |

Время и стоимость **вдвое меньше для расходуемых** предметов (кроме Spell Scroll — у него своя таблица).

---

## 9. Магические предметы (Magic Items)

### 9.1. Использование

- **Identifying (опознание):** заклинание Identify **или** Short Rest в контакте с предметом (свойства, но не
  проклятие). Зелье опознаётся «пробой на вкус»; прочее — экспериментами.
- **Attunement (настройка):** отдельный Short Rest, сосредоточенный на предмете (не тот же, что для опознания);
  прерванный отдых — неудача. **Не более 3 настроенных предметов**, нельзя настроиться на 2 копии одного предмета.
  Настройка заканчивается: перестали соответствовать требованиям; предмет > 100 фт дальше 24 часов; смерть;
  настроилось другое существо; добровольно — ещё один Short Rest (не для проклятых).
  **Требования к настройке:** «by a Wizard», «by a Spellcaster» (может творить хотя бы одно заклинание своими
  особенностями, не предметом) и т.п.
- **Wearing and Wielding:** предмет носится по назначению; один комплект обуви, перчаток, наручей, доспеха,
  головного убора, плаща. **Парные предметы** работают только вместе.
- **Activating:** по умолчанию — **Magic action**. Command word — слово, произносимое/жестовое (не работает в
  Silence). **Consumables** исчезают после использования. **Spells from items:** минимальный уровень заклинания и
  заклинателя, без ячеек и компонентов (если не сказано иное), обычное время каста, дальность, длительность,
  **Concentration** требуется; если предмет требует вашу характеристику — при её отсутствии +0 и ваш PB.
- **Charges (заряды):** число узнаётся Identify или настройкой; «восстанавливает … at dawn» — на рассвете
  (на планах без рассвета — по решению мастера).
- **Cursed Items:** проклятие указано в описании; Identify его обычно **не** раскрывает; настройку на проклятый
  предмет нельзя прекратить, пока проклятие не снято (Remove Curse).
- **Resilience:** большинство магических предметов (кроме зелий и свитков) имеют **Resistance ко всему урону**;
  Artifact уничтожается только особым способом.

### 9.2. Категории (9)

Armor, Potions, Rings, Rods, Scrolls, Staffs, Wands, Weapons, Wondrous Items.
- **Potions:** выпить или дать выпить — **Bonus Action**; масла (oils) — дольше, по описанию. **Смешивание зелий** —
  таблица d100 (от взрыва 4d10 Force до вечного эффекта).
- **Rods / Wands:** по умолчанию можно использовать как Arcane Focus. **Staffs** — как Quarterstaff и Arcane Focus.
- **Magic weapon с Ammunition:** выпущенные из него боеприпасы считаются магическими.
- **Scrolls:** читает любое существо, понимающее письменный язык (если не указано иное); Spell Scroll — только
  заклинания из своего списка.

### 9.3. Редкость и цены (Magic Item Values by Rarity)

| Rarity | Цена |
|---|---|
| Common | 100 GP |
| Uncommon | 400 GP |
| Rare | 4 000 GP |
| Very Rare | 40 000 GP |
| Legendary | 200 000 GP |
| Artifact | бесценен |

Расходуемые (кроме Spell Scroll) — **половина цены**; Spell Scroll — **двойная стоимость написания**. Если предмет
включает базовое снаряжение (оружие/доспех) — прибавить его цену (пример SRD: +1 Plate Armor = 4 000 + 1 500).

**Spell Scroll по уровням:** Cantrip/1 — Common, DC 13, +5; 2 — Uncommon, 13/+5; 3 — Uncommon, 15/+7;
4 — Rare, 15/+7; 5 — Rare, 17/+9; 6 — Very Rare, 17/+9; 7–8 — Very Rare, 18/+10; 9 — Legendary, 19/+11.
Если уровень заклинания выше доступного вам — проверка характеристики заклинаний DC 10 + уровень (провал —
заклинание пропадает). Копирование Wizard-свитка в книгу — Int (Arcana) DC 10 + уровень, свиток уничтожается.

### 9.4. Sentient Magic Items (разумные предметы)

SRD 5.2.1 даёт **только генератор** (Int/Wis/Cha 4d6 drop lowest, мировоззрение d100, способ общения d10,
чувства d4, особая цель d10) и правило **конфликта**: носитель делает Cha save (DC 12 + Cha mod предмета); при
провале предмет выдвигает требования; при отказе может запретить настройку, подавить свойства или попытаться
захватить контроль (Charmed на 1d12 часов, раз в день). **Ни один конкретный предмет в SRD 5.2.1 не описан как
разумный** (именные разумные мечи DMG — Blackrazor, Wave, Whelm и т.п. — не в SRD). Для сюжета манхвы
(«говорящий меч/артефакт наставника») — генератор SRD + собственный текст.

### 9.5. Индекс 258 предметов SRD 5.2.1

Полный список — **`magic_items_index.csv`** (колонки: `name_en, category, base_item, rarity, attunement,
attunement_requirement, charges, cursed, impl_complexity, summary_ru, srd_md_line`). Пересказы — собственные,
краткие; авторитетный текст — SRD.

| Категория | Кол-во | | Редкость | Кол-во |
|---|---|---|---|---|
| Wondrous Item | 127 | | Common | 2 (+ варьируемые) |
| Weapon | 33 | | Uncommon | 73 |
| Potion | 24 | | Rare | 82 |
| Ring | 22 | | Very Rare | 55 |
| Armor | 19 | | Legendary | 32 |
| Wand | 13 | | Artifact | 1 (Dragon Orb) |
| Staff | 12 | | Rarity Varies / по варианту | 13 |
| Rod | 7 | | | |
| Scroll | 1 | | | |

- Требуют настройки: **140**; имеют заряды (эвристика по тексту): **51**; проклятые: **5** (Armor of Vulnerability,
  Berserker Axe, Demon Armor, Mysterious Deck, Shield of Missile Attraction).
- Оценка сложности реализации: **L 151** (пассивные бонусы), **M 75** (активируемые тактические эффекты),
  **H 32** (планарные, призывы, случайные таблицы, нарративные).
- **Переименования в SRD** (для юридической чистоты используем только SRD-имена): **Mysterious Deck** (в DMG —
  Deck of Many Things), **Dragon Orb** (в DMG 2014 — Orb of Dragonkind); предметы без «именных» префиксов:
  Instant Fortress, Feather Token, Marvelous Pigments, Handy Haversack и т.п. (в DMG 2014 — Daern's, Quaal's,
  Nolzur's, Heward's — имена персонажей сеттинга). Варианты «+1/+2/+3» в SRD — одна статья на семейство (Armor, Weapon, Shield, Ammunition,
  Wand of the War Mage).
- Чего **нет** в SRD (только DMG 2024): именные артефакты и разумные предметы, большая часть новых предметов DMG 2024.
  Их не использовать; свой лут — свои названия и тексты.

---

## 10. Заметки по реализации

### 10.1. Модель инвентаря (эскиз)

```ts
interface ItemDef {
  id: string; source: "srd-5.2.1" | "luprodo";
  kind: "weapon" | "armor" | "shield" | "tool" | "gear" | "ammo" | "focus" | "consumable" | "magic";
  weightLb: number; costCp: number;
  weapon?: { category: "simple" | "martial"; ranged: boolean; dice: string; damageType: DamageType;
             properties: WeaponProperty[]; versatileDice?: string; range?: [number, number];
             ammoType?: "arrow" | "bolt" | "bullet" | "needle"; mastery: Mastery };
  armor?: { category: "light" | "medium" | "heavy"; baseAc: number; dexCap: number | null;
            strReq?: number; stealthDisadvantage: boolean; donMin: number; doffMin: number };
  magic?: { rarity: Rarity; attunement?: { required: true; by?: string[] }; charges?: { max: number | string; regain?: string };
            cursed?: boolean; activities: ActivityRef[]; passiveEffects: EffectRef[] };
}
interface Equipped { armor?: ItemId; shield?: ItemId; mainHand?: ItemId; offHand?: ItemId;
  slots: { head?: ItemId; cloak?: ItemId; neck?: ItemId; hands?: ItemId; bracers?: ItemId; belt?: ItemId;
           feet?: ItemId; ring1?: ItemId; ring2?: ItemId; }; attuned: ItemId[] /* ≤ 3 */ }
```

- Активные свойства предметов и заклинания стоит описывать **одной моделью «Activity»** (как в Foundry dnd5e:
  attack / save / damage / heal / utility / summon / cast, с `consumption` зарядов, `uses.recovery` на рассвете
  или отдыхе). Пассивные — эффектами-модификаторами (как Foundry Active Effects).
- Ограничения слотов SRD: 1 доспех, 1 щит, по одному: обувь, перчатки, наручи, головной убор, плащ; кольца —
  ограничение только настройкой (в BG3 — 2 слота колец; можно принять как UX-правило).
- **Два набора оружия (melee/ranged)** как в BG3 удобно ложатся на правило 2024 «экипировать/убрать одно оружие за
  атаку»: переключение набора = бесплатная экипировка в рамках атаки или бесплатное взаимодействие с объектом.
- Деньги — целые CP; вес — десятые доли фунта (`weight×10` как int), чтобы избежать float-ошибок.

### 10.2. Сложные для компьютеризации предметы

| Предмет | Проблема | Предложение |
|---|---|---|
| **Mysterious Deck** | 13/22 карты с мировыми последствиями (потеря предметов, тюрьма, желание) | Не включать или заменить своим «проклятым артефактом» с ограниченным набором исходов |
| **Bag of Holding / Handy Haversack / Portable Hole** | Вложенность и портал в Astral при вложении | Запретить вложение в UI или реализовать как катастрофическое событие (уничтожение + засасывание в 10 фт) |
| **Wand of Wonder** | Таблица d100 из ~20 разнородных эффектов | Реализуемо через таблицу Activity-эффектов; часть исходов — только визуал |
| **Figurine of Wondrous Power** | 9 видов существ, разные сроки и перезарядки, нужны стат-блоки | Призыв как Activity `summon` + ссылки на стат-блоки; стат-блок Giant Fly (для Ebony Fly) вложен прямо в статью предмета SRD и отсутствует в 5e-bits (issue #1592) |
| **Bag of Beans, Bag of Tricks, Deck of Illusions, Efreeti Bottle, Robe of Useful Items** | Случайные таблицы, призывы, предметы-трансформации | Таблицы лута/призыва в данных |
| **Crystal Balls, Cubic Gate, Well of Many Worlds, Amulet of the Planes, Rod of Security** | Наблюдение, межпланарные путешествия | Сюжетные предметы; в бою не использовать |
| **Sentient items** | Личность, конфликт, захват контроля | Диалоговая система + Cha save |
| **Ring of Three Wishes / Luck Blade (Wish)** | Wish | Ограничить «безопасными» опциями Wish (дублировать заклинание ≤ 8 ур. и т.п.) |
| **Immovable Rod, Sovereign Glue, Marvelous Pigments, Instant Fortress** | Изменение геометрии уровня | Требуют поддержки динамической навигации/коллизий |
| **Apparatus of the Crab, Carpet/Broom of Flying, Folding Boat** | Транспорт | Отложить |

### 10.3. Параллели с BG3

- BG3 реализовал почти все боевые расходники 2014 (Alchemist's Fire, Acid, Holy Water, Oil, Caltrops, Ball Bearings,
  Net — частично) как бросаемые предметы с поверхностями (горящее масло, лёд). 2024 даёт им формулу DC
  8 + Dex + PB, что хорошо масштабируется — берём.
- В BG3 у каждого оружия есть свои «weapon actions» (Topple, Cleave, Lacerate, Pommel Strike…), которые раздаются по
  владению оружием и тратят ресурс за короткий отдых. **Weapon Mastery 2024 — официальный аналог этой идеи**, но
  без расхода ресурса и с выбором видов оружия на Long Rest. UI: иконка мастерства на оружии + переключатель
  «изученных видов» в лагере.
- Зелье лечения в BG3 — Bonus Action (как в 2024); бросок зелья в союзника — домашнее правило BG3, не SRD.
- Вес в BG3 — с порогами нагрузки; в SRD 5.2.1 порогов нет (см. §7), решение — наше.
