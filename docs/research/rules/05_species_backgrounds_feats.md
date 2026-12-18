# 05. Создание персонажа: виды, предыстории, черты (SRD 5.2.1)

> **Источник истины:** System Reference Document 5.2.1, разделы «Character Creation», «Character Origins»,
> «Feats», «Gameplay Toolbox → Creating a Background». Рабочая Markdown-копия:
> `sources/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md` (строки ~813–1391, 5162–5634, 13578–13609).
> Официальный PDF: `sources/srd_5.2.1_official/SRD_CC_v5.2.1.pdf`.
>
> **Сверка с датасетами (2026-12-18):** 5e-bits (`5e-SRD-Species/Subspecies/Traits/Backgrounds/Feats.json`),
> Open5e srd-2024 (`Species/SpeciesTrait/Background/BackgroundBenefit/Feat/FeatBenefit.json`),
> Foundry dnd5e (`packs/_source/origins24`, `feats24`). Во всех трёх: **9 видов, 4 предыстории, 17 черт** —
> совпадает с SRD. Расхождений по составу нет.
>
> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the
> Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
> Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Термины: английский канон первым, русский рабочий вариант в скобках при первом упоминании. Официальные русские
эквиваленты сверять с `glossary_ru_en.md`.

---

## 1. Порядок создания персонажа (Create Your Character)

SRD 5.2.1 задаёт 5 шагов. Важное отличие от 2014: **класс выбирается первым**, а бонусы к характеристикам дают
не вид (раса), а **предыстория (Background)**.

1. **Choose a Class (выбор класса).** Таблица классов: Barbarian (Str), Bard (Cha), Cleric (Wis), Druid (Wis),
   Fighter (Str или Dex), Monk (Dex и Wis), Paladin (Str и Cha), Ranger (Dex и Wis), Rogue (Dex), Sorcerer (Cha),
   Warlock (Cha), Wizard (Int). Фиксируются уровень, XP (0), Armor Training (тренированность с доспехами).
2. **Determine Origin (происхождение)** = **Background (предыстория)** + **Species (вид)** + **Languages (языки)**.
   Предыстория даёт: 3 характеристики для повышения, 1 Origin feat (черта происхождения), 2 навыка, 1 инструмент,
   стартовое снаряжение (пакет **или** 50 GP). Вид даёт тип существа, размер, скорость, особенности (traits).
3. **Determine Ability Scores (характеристики):** генерация → распределение → поправка от предыстории → модификаторы.
4. **Choose an Alignment (мировоззрение)** — 9 мировоззрений; механических эффектов в SRD почти нет
   (используется в некоторых предметах, например Talisman of Pure Good / Ultimate Evil).
5. **Fill in Details (детали):** спасброски, навыки, Passive Perception, HP 1-го уровня, Hit Dice, Initiative
   (= Dex mod), AC, атаки, параметры заклинаний.

### 1.1. Генерация характеристик (Generate Your Scores)

| Метод | Правило |
|---|---|
| **Standard Array (стандартный набор)** | 15, 14, 13, 12, 10, 8 |
| **Random Generation (случайная генерация)** | 6 раз: 4d6, сумма трёх лучших |
| **Point Cost (покупка за очки)** | 27 очков; стоимость: 8→0, 9→1, 10→2, 11→3, 12→4, 13→5, 14→7, 15→9 (до поправок, максимум 15) |

SRD даёт рекомендуемое распределение Standard Array по классам (таблица в «Assign Ability Scores»), например
Barbarian 15/13/14/10/12/8, Wizard 8/12/13/15/14/10 (Str/Dex/Con/Int/Wis/Cha). Его удобно использовать как
пресет «быстрого создания» в UI.

### 1.2. Поправка от предыстории (Adjust Ability Scores)

Предыстория перечисляет **три** характеристики. Игрок выбирает **либо** +2 к одной и +1 к другой (из этих трёх),
**либо** +1 ко всем трём. **Ни одна поправка не поднимает значение выше 20.**

Модификатор: `mod = floor((score − 10) / 2)` (таблица 3→−4 … 20→+5; для монстров до 30→+10).

### 1.3. Языки (Choose Languages)

Каждый персонаж знает **Common (Общий)** + **2 стандартных языка** по выбору (или 1d12):
Common Sign Language, Draconic, Dwarvish, Elvish, Giant, Gnomish, Goblin, Halfling, Orc.
**Rare languages (редкие):** Abyssal, Celestial, Deep Speech, Druidic, Infernal, Primordial (диалекты Aquan,
Auran, Ignan, Terran взаимопонятны), Sylvan, Thieves' Cant, Undercommon — только через особенности.

> Для игры: языки — это флаги для диалоговых проверок и чтения записок. Набор языков мира можно заменить своим
> (SRD явно говорит, что стандартные языки «распространены в сеттинге»), сохранив механику «Common + 2».

### 1.4. Числа 1-го уровня, зависящие от происхождения

- **HP 1-го уровня:** Barbarian 12, Fighter/Paladin/Ranger 10, Bard/Cleric/Druid/Monk/Rogue/Warlock 8,
  Sorcerer/Wizard 6 — плюс Con mod. Далее за уровень: фиксированно 7/6/5/4 + Con (или бросок Hit Die, минимум 1).
- **Proficiency Bonus (бонус мастерства):** +2 на 1–4 уровнях, +3 на 5–8, +4 на 9–12, +5 на 13–16, +6 на 17–20.
- **Passive Perception (пассивное Восприятие):** 10 + все модификаторы проверки Wis (Perception).
- **Стартовое снаряжение на высоких уровнях:** 2–4 ур. — обычное + 1 Common предмет; 5–10 — +500 GP + 1d10×25 GP,
  1 Common + 1 Uncommon; 11–16 — +5 000 GP + 1d10×250 GP, 2 Common, 3 Uncommon, 1 Rare; 17–20 — +20 000 GP +
  1d10×250 GP, 2 Common, 4 Uncommon, 3 Rare, 1 Very Rare. Подробнее — `06_equipment.md`.
- **Trinkets (безделушки):** таблица 1d100 крошечных предметов (чисто флейвор; годится как лут-«мусор»).

---

## 2. Виды (Character Species)

Общие правила SRD:
- **Creature Type:** все 9 видов SRD — **Humanoid (гуманоид)**.
- **Size (размер):** Medium или Small; у Human и Tiefling размер выбирается при создании.
- **Speed (скорость):** 30 фт, у Goliath 35 фт, у Wood Elf 35 фт.
- Продолжительность жизни ~80 лет, если не указано иное; зрелость у всех видов наступает примерно одинаково.
- **Особенности с ограниченным числом использований** в 2024 почти всегда считаются как
  **«число раз = Proficiency Bonus, восстановление на Long Rest»** (исключение — Orc Adrenaline Rush: Short или
  Long Rest).
- Особенности, дающие заклинания (Elven Lineage, Gnomish Lineage, Fiendish Legacy), позволяют выбрать
  **Intelligence, Wisdom или Charisma** как характеристику заклинаний; заклинание уровня 1+ можно сотворить
  **1 раз без ячейки за Long Rest** и всегда — через имеющиеся ячейки; оно **always prepared (всегда подготовлено)**.

### 2.1. Сводная таблица

| Species | Размер | Скорость | Darkvision | Ключевые особенности | Ресурсы |
|---|---|---|---|---|---|
| **Dragonborn (драконорождённый)** | Medium | 30 | 60 фт | Draconic Ancestry, Breath Weapon, Damage Resistance, Draconic Flight (5 ур.) | Breath: PB/LR; Flight: 1/LR |
| **Dwarf (дварф)** | Medium | 30 | 120 фт | Dwarven Resilience, Dwarven Toughness, Stonecunning | Stonecunning: PB/LR |
| **Elf (эльф)** | Medium | 30 (Wood Elf 35) | 60 фт (Drow 120) | Elven Lineage, Fey Ancestry, Keen Senses, Trance | заклинания линии 1/LR |
| **Gnome (гном)** | Small | 30 | 60 фт | Gnomish Cunning, Gnomish Lineage | Speak with Animals PB/LR (Forest) |
| **Goliath (голиаф)** | Medium | 35 | — | Giant Ancestry, Large Form (5 ур.), Powerful Build | Ancestry: PB/LR; Large Form: 1/LR |
| **Halfling (полурослик)** | Small | 30 | — | Brave, Halfling Nimbleness, Luck, Naturally Stealthy | — |
| **Human (человек)** | Medium или Small | 30 | — | Resourceful, Skillful, Versatile | Heroic Inspiration каждый LR |
| **Orc (орк)** | Medium | 30 | 120 фт | Adrenaline Rush, Relentless Endurance | Adrenaline: PB/SR или LR; Relentless: 1/LR |
| **Tiefling (тифлинг)** | Medium или Small | 30 | 60 фт | Fiendish Legacy, Otherworldly Presence | заклинания наследия 1/LR |

### 2.2. Dragonborn

- **Draconic Ancestry (драконий предок):** выбор вида дракона определяет тип урона Breath Weapon и Damage Resistance.

| Дракон | Тип урона | Дракон | Тип урона |
|---|---|---|---|
| Black | Acid | Gold | Fire |
| Blue | Lightning | Green | Poison |
| Brass | Fire | Red | Fire |
| Bronze | Lightning | Silver | Cold |
| Copper | Acid | White | Cold |

- **Breath Weapon (оружие дыхания):** когда вы совершаете **Attack action** в свой ход, можно **заменить одну из
  атак** выдохом: **Cone 15 фт** или **Line 30×5 фт** (форма выбирается каждый раз). Спасбросок **Dex**,
  DC = 8 + Con mod + PB. Провал — **1d10** урона типа предка, успех — половина. Урон растёт на уровнях персонажа
  5 (2d10), 11 (3d10), 17 (4d10). Использований — **PB за Long Rest**.
- **Damage Resistance:** Resistance к типу урона предка.
- **Darkvision 60 фт.**
- **Draconic Flight (5 ур. персонажа):** Bonus Action — спектральные крылья на 10 минут (или пока не убрать / не
  получить Incapacitated): **Fly Speed = Speed**. 1 раз за Long Rest.

### 2.3. Dwarf

- **Darkvision 120 фт.**
- **Dwarven Resilience:** Resistance к Poison; Advantage на спасброски, чтобы избежать/закончить Poisoned.
- **Dwarven Toughness:** максимум HP +1 и ещё +1 за каждый уровень (ретроактивно = +уровень персонажа).
- **Stonecunning:** Bonus Action — **Tremorsense 60 фт на 10 минут**, если вы на камне или касаетесь камня
  (естественного или обработанного). PB раз за Long Rest.

### 2.4. Elf

- **Darkvision 60 фт.**
- **Elven Lineage (эльфийская линия):** выбор линии; заклинание 3-го и 5-го уровня персонажа добавляются позже.

| Lineage | 1 ур. | 3 ур. | 5 ур. |
|---|---|---|---|
| **Drow** | Darkvision 120 фт; cantrip Dancing Lights | Faerie Fire | Darkness |
| **High Elf** | cantrip Prestidigitation (после Long Rest можно заменить на другой cantrip из списка Wizard) | Detect Magic | Misty Step |
| **Wood Elf** | Speed 35 фт; cantrip Druidcraft | Longstrider | Pass without Trace |

- **Fey Ancestry:** Advantage на спасброски, чтобы избежать/закончить Charmed.
- **Keen Senses:** владение навыком Insight, Perception **или** Survival (на выбор).
- **Trance:** не нужно спать, магия не может усыпить; Long Rest за **4 часа** медитации (в сознании).

### 2.5. Gnome

- **Darkvision 60 фт.**
- **Gnomish Cunning:** Advantage на спасброски **Int, Wis и Cha**.
- **Gnomish Lineage:**
  - **Forest Gnome (лесной гном):** cantrip Minor Illusion; Speak with Animals всегда подготовлено, без ячейки
    **PB раз за Long Rest** (и через ячейки).
  - **Rock Gnome (скальный гном):** cantrips Mending и Prestidigitation; за 10 минут каста Prestidigitation —
    **Tiny заводное устройство** (AC 5, 1 HP) с одним эффектом Prestidigitation, активируется Bonus Action
    касанием; одновременно до 3 устройств, каждое распадается через 8 часов или разбирается Utilize action.

### 2.6. Goliath

- **Speed 35 фт.**
- **Giant Ancestry (наследие великанов)** — выбрать **один** дар, PB раз за Long Rest:

| Дар | Эффект |
|---|---|
| **Cloud's Jaunt** (Cloud Giant) | Bonus Action: телепорт до 30 фт в видимое свободное пространство |
| **Fire's Burn** (Fire Giant) | При попадании атакой с уроном: +1d10 Fire |
| **Frost's Chill** (Frost Giant) | При попадании атакой с уроном: +1d6 Cold и −10 фт Speed цели до начала вашего следующего хода |
| **Hill's Tumble** (Hill Giant) | При попадании атакой с уроном по Large или меньшему: цель получает Prone |
| **Stone's Endurance** (Stone Giant) | Reaction при получении урона: уменьшить урон на 1d12 + Con mod |
| **Storm's Thunder** (Storm Giant) | Reaction при получении урона от существа в 60 фт: 1d8 Thunder этому существу |

- **Large Form (5 ур. персонажа):** Bonus Action — стать **Large** (если хватает места) на 10 минут: Advantage на
  проверки Str, Speed +10 фт. 1 раз за Long Rest.
- **Powerful Build:** Advantage на проверки, чтобы закончить Grappled; при расчёте грузоподъёмности считается на
  размер больше.

### 2.7. Halfling

- **Brave:** Advantage на спасброски, чтобы избежать/закончить Frightened.
- **Halfling Nimbleness:** можно проходить через пространство существа **на размер больше** (но не останавливаться).
- **Luck (удача):** выпала **1 на d20 в D20 Test** — можно перебросить, используется новый результат.
- **Naturally Stealthy:** можно совершать Hide action, если скрыты только существом как минимум на размер больше.

### 2.8. Human

- **Size:** Medium (4–7 фт) или Small (2–4 фт) — выбор.
- **Resourceful:** получаете **Heroic Inspiration (героическое вдохновение)** после каждого Long Rest.
  (Heroic Inspiration: потратить, чтобы перебросить любой свой бросок кости сразу после броска; если получаете
  второе — передайте другому PC, иначе пропадает.)
- **Skillful:** владение одним навыком на выбор.
- **Versatile:** одна **Origin feat** на выбор (SRD рекомендует Skilled).

### 2.9. Orc

- **Adrenaline Rush:** Dash как **Bonus Action**; при этом Temporary HP = PB. PB раз, восстановление на
  **Short или Long Rest**.
- **Darkvision 120 фт.**
- **Relentless Endurance:** при падении до 0 HP (если не убит сразу) — остаться с 1 HP. 1 раз за Long Rest.

### 2.10. Tiefling

- **Size:** Medium (4–7 фт) или Small (3–4 фт) — выбор.
- **Darkvision 60 фт.**
- **Fiendish Legacy (инфернальное наследие):**

| Legacy | 1 ур. | 3 ур. | 5 ур. |
|---|---|---|---|
| **Abyssal** | Resistance к Poison; cantrip Poison Spray | Ray of Sickness | Hold Person |
| **Chthonic** | Resistance к Necrotic; cantrip Chill Touch | False Life | Ray of Enfeeblement |
| **Infernal** | Resistance к Fire; cantrip Fire Bolt | Hellish Rebuke | Darkness |

- **Otherworldly Presence:** cantrip Thaumaturgy (характеристика — как у Fiendish Legacy).

> **Датасеты:** 5e-bits моделирует выборы видов как `Subspecies` (24 записи: 10 драконьих предков, 3 линии эльфов,
> 2 линии гномов, 6 даров голиафа, 3 наследия тифлинга) — удобная плоская структура для UI выбора.
> Foundry хранит виды как Item с `advancement` (Size, Trait, ItemGrant, ScaleValue) — лучший пример модели
> «особенность, которая растёт с уровнем».

---

## 3. Предыстории (Character Backgrounds)

Части предыстории: **Ability Scores** (3 характеристики), **Feat** (конкретная Origin feat), **Skill Proficiencies**
(2 навыка), **Tool Proficiency** (1 инструмент — конкретный или из Artisan's Tools), **Equipment** (пакет A или 50 GP).

| Background | Характеристики | Origin feat | Навыки | Инструмент | Снаряжение (A) / (B) |
|---|---|---|---|---|---|
| **Acolyte (служитель)** | Int, Wis, Cha | Magic Initiate (Cleric) | Insight, Religion | Calligrapher's Supplies | Calligrapher's Supplies, Book (prayers), Holy Symbol, Parchment ×10, Robe, 8 GP / 50 GP |
| **Criminal (преступник)** | Dex, Con, Int | Alert | Sleight of Hand, Stealth | Thieves' Tools | 2 Daggers, Thieves' Tools, Crowbar, 2 Pouches, Traveler's Clothes, 16 GP / 50 GP |
| **Sage (мудрец)** | Con, Int, Wis | Magic Initiate (Wizard) | Arcana, History | Calligrapher's Supplies | Quarterstaff, Calligrapher's Supplies, Book (history), Parchment ×8, Robe, 8 GP / 50 GP |
| **Soldier (солдат)** | Str, Dex, Con | Savage Attacker | Athletics, Intimidation | один Gaming Set | Spear, Shortbow, 20 Arrows, Gaming Set, Healer's Kit, Quiver, Traveler's Clothes, 14 GP / 50 GP |

### 3.1. Конструктор предысторий (Gameplay Toolbox → Creating a Background) — **ключевое для нашей кампании**

SRD 5.2.1 явно разрешает создавать **свои** предыстории по процедуре:
1. **Abilities:** выбрать 3 характеристики (Str/Dex — физический труд, Con — выносливость, Int/Wis — умственное или
   духовное, Cha — выступления и общение).
2. **Feat:** одна черта категории **Origin**.
3. **Skills:** два подходящих навыка (не обязаны быть связаны с характеристиками).
4. **Tool:** один инструмент.
5. **Equipment:** пакет на **50 GP** (включая неистраченное золото), **без Martial weapons и доспехов**.

Это легальный путь к собственным предысториям для сюжета «академии»: например «Fallen Noble (опальный аристократ)»,
«Academy Cadet (кадет академии)», «Duelist's Apprentice (ученик фехтовальщика)». Названия и тексты — свои,
механика — по процедуре SRD. Ограничение: в SRD всего **4 Origin feats**, поэтому разнообразие черт придётся
либо создавать своих (свой текст и баланс), либо переиспользовать 4 SRD-черты.

---

## 4. Черты (Feats)

### 4.1. Общие правила (Parts of a Feat)

- **Category (категория):** Origin, General, Fighting Style, Epic Boon. Если указано «выбрать черту категории X»,
  категория должна совпадать; если категория не указана — любая.
- **Prerequisite (предварительное условие):** нужно выполнять, если особенность не позволяет обойти. Если условие —
  класс, нужен хотя бы 1 уровень в этом классе.
- **Repeatable (повторяемая):** черту можно взять повторно, только если есть подраздел Repeatable.
- **Ability Score Increase внутри черт:** General — до максимума 20; **Epic Boon — до 30**.

**Откуда персонаж получает черты (по SRD 5.2.1):**
- предыстория → 1 Origin feat; Human (Versatile) → ещё 1 Origin feat;
- классовая особенность **Ability Score Improvement** на уровнях 4, 8, 12, 16 (у Fighter также 6 и 14, у Rogue
  также 10) → черта **Ability Score Improvement** (теперь это General feat) **или любая другая черта, условиям
  которой персонаж соответствует** — категория не ограничена, т.е. можно взять и Origin feat;
- особенность **Fighting Style** (Fighter 1, Paladin 2, Ranger 2) → **Fighting Style feat**; Paladin вместо этого
  может взять **Blessed Warrior** (2 cantrips Cleric, характеристика Cha), Ranger — **Druidic Warrior**
  (2 cantrips Druid, характеристика Wis);
- **Epic Boon** на 19 уровне у всех классов → черта Epic Boon **или любая другая подходящая черта**
  (у каждого класса указана рекомендуемая Epic Boon);
- опционально после 20 уровня: 1 бонусная черта за каждые 30 000 XP сверх 355 000.

### 4.2. Полный список черт SRD 5.2.1 (17)

#### Origin Feats (4)

| Feat | Условие | Механика |
|---|---|---|
| **Alert (бдительный)** | — | **Initiative Proficiency:** +PB к броскам Initiative. **Initiative Swap:** сразу после броска Initiative можно обменяться значением с согласным союзником в том же бою (нельзя, если кто-то из вас Incapacitated). |
| **Magic Initiate (неофит магии)** | — | 2 cantrips из списка **Cleric, Druid или Wizard**; характеристика — Int, Wis или Cha (выбор при взятии). 1 заклинание 1-го уровня из того же списка: всегда подготовлено, 1 раз без ячейки за Long Rest, можно через ячейки. **Spell Change:** при получении уровня можно заменить одно из заклинаний черты. **Repeatable** — каждый раз другой список. |
| **Savage Attacker (свирепый атакующий)** | — | Раз в ход при попадании **оружием** — бросить кости урона оружия дважды и выбрать любой результат. |
| **Skilled (умелый)** | — | Владение любой комбинацией из **3 навыков или инструментов**. **Repeatable.** |

#### General Feats (2)

| Feat | Условие | Механика |
|---|---|---|
| **Ability Score Improvement (увеличение характеристик)** | 4+ уровень | +2 к одной или +1 к двум характеристикам (макс 20). **Repeatable.** |
| **Grappler (борец)** | 4+ уровень, Str или Dex 13+ | +1 Str или Dex (макс 20). **Punch and Grab:** при попадании Unarmed Strike в рамках Attack action в свой ход можно применить и Damage, и Grapple (1 раз в ход). **Attack Advantage:** Advantage на атаки по существу, которое вы держите (Grappled by you). **Fast Wrestler:** не тратите доп. движение, перемещая схваченное существо вашего размера или меньше. |

#### Fighting Style Feats (4) — условие: особенность Fighting Style

| Feat | Механика |
|---|---|
| **Archery (стрельба)** | +2 к броскам атаки **Ranged weapons**. |
| **Defense (оборона)** | +1 AC в Light, Medium или Heavy доспехе. |
| **Great Weapon Fighting (бой двуручным оружием)** | При броске урона **Melee weapon в двух руках** (свойство Two-Handed или Versatile) любая 1 или 2 на кости урона считается 3. |
| **Two-Weapon Fighting (бой двумя оружиями)** | Доп. атака от свойства **Light** получает модификатор характеристики к урону. |

#### Epic Boon Feats (7) — условие: 19+ уровень

Каждая даёт **+1 к характеристике (макс 30)** (у Irresistible Offense — Str или Dex; у Spell Recall — Int, Wis или Cha).

| Feat | Механика |
|---|---|
| **Boon of Combat Prowess** | **Peerless Aim:** промах атакой можно превратить в попадание; 1 раз до начала вашего следующего хода. |
| **Boon of Dimensional Travel** | **Blink Steps:** сразу после Attack action или Magic action — телепорт до 30 фт в видимое свободное место. |
| **Boon of Fate** | **Improve Fate:** когда вы или существо в 60 фт успешно/неуспешно проходит D20 Test — бросить 2d4 и прибавить/вычесть; восстанавливается при броске Initiative или Short/Long Rest. |
| **Boon of Irresistible Offense** | **Overcome Defenses:** ваш Bludgeoning/Piercing/Slashing урон игнорирует Resistance. **Overwhelming Strike:** на натуральной 20 при атаке — доп. урон = значению повышенной этой чертой характеристики. |
| **Boon of Spell Recall** (условие: Spellcasting) | **Free Casting:** при касте из ячейки 1–4 уровня бросить 1d4; если выпал уровень ячейки — ячейка не тратится. |
| **Boon of the Night Spirit** | **Merge with Shadows:** в Dim Light/Darkness — Bonus Action стать Invisible (заканчивается после любого действия, Bonus Action или Reaction). **Shadowy Form:** в Dim Light/Darkness — Resistance ко всему урону, кроме Psychic и Radiant. |
| **Boon of Truesight** | Truesight 60 фт. |

---

## 5. Что есть в PHB 2024, но **отсутствует** в SRD 5.2.1

> Статус: **не использовать текст; механику можно переосмыслить своими словами только после юр. оценки**
> (см. `00_legal_and_sources.md`). Механика сама по себе не защищена авторским правом, но тексты, названия
> подклассов/черт, специфические формулировки и описания — защищены; безопасный путь — собственные черты со своими
> названиями и собственным балансом. Список составлен по содержанию PHB 2024 (по памяти и вторичным источникам) —
> перед использованием сверить с оглавлением книги. Наличие в SRD проверено по тексту SRD 5.2.1.

| Категория | В SRD 5.2.1 | Только в PHB 2024 (нет в SRD) |
|---|---|---|
| **Species** (10 в PHB) | Dragonborn, Dwarf, Elf, Gnome, Goliath, Halfling, Human, Orc, Tiefling | **Aasimar** |
| **Backgrounds** (16 в PHB) | Acolyte, Criminal, Sage, Soldier | Artisan, Charlatan, Entertainer, Farmer, Guard, Guide, Hermit, Merchant, Noble, Sailor, Scribe, Wayfarer |
| **Origin feats** (10 в PHB) | Alert, Magic Initiate, Savage Attacker, Skilled | Crafter, Healer, Lucky, Musician, Tavern Brawler, Tough |
| **General feats** (~42 в PHB) | Ability Score Improvement, Grappler | Actor, Athlete, Charger, Chef, Crossbow Expert, Crusher, Defensive Duelist, Dual Wielder, Durable, Elemental Adept, Fey Touched, Great Weapon Master, Heavily Armored, Heavy Armor Master, Inspiring Leader, Keen Mind, Lightly Armored, Mage Slayer, Martial Weapon Training, Medium Armor Master, Moderately Armored, Mounted Combatant, Observant, Piercer, Poisoner, Polearm Master, Resilient, Ritual Caster, Sentinel, Shadow Touched, Sharpshooter, Shield Master, Skill Expert, Skulker, Slasher, Speedy, Spell Sniper, Telekinetic, Telepathic, War Caster, Weapon Master |
| **Fighting Style feats** (10 в PHB) | Archery, Defense, Great Weapon Fighting, Two-Weapon Fighting | Blind Fighting, Dueling, Interception, Protection, Thrown Weapon Fighting, Unarmed Fighting |
| **Epic Boons** (12 в PHB) | Combat Prowess, Dimensional Travel, Fate, Irresistible Offense, Spell Recall, Night Spirit, Truesight | Energy Resistance, Fortitude, Recovery, Skill, Speed |

Практические последствия для дизайна:
- Популярные «билдовые» черты BG3/PHB (Great Weapon Master, Sharpshooter, Polearm Master, Sentinel, War Caster,
  Lucky, Tough, Resilient, Dual Wielder) **в SRD отсутствуют**. Для глубины билдостроения понадобится собственный
  пул черт (оригинальные названия/тексты, свой баланс). Рекомендуется заводить их в данных с флагом
  `source: "luprodo"`, отдельно от `source: "srd-5.2.1"`.
- Halfling **Luck** (особенность вида) есть в SRD; черта **Lucky** — нет. Не путать.
- Fighter в SRD рекомендует Defense; выбор Fighting Style ограничен 4 SRD-чертами (плюс альтернативы
  Blessed Warrior / Druidic Warrior у Paladin / Ranger).

---

## 6. Заметки по реализации

### 6.1. Модель данных (эскиз, TypeScript)

```ts
type Ability = "str" | "dex" | "con" | "int" | "wis" | "cha";
type Recharge = { uses: number | "PB"; per: "longRest" | "shortOrLongRest" | "dawn" | "turn" };

interface Species {
  id: string; source: "srd-5.2.1" | "luprodo";
  creatureType: "Humanoid";
  sizeOptions: ("Small" | "Medium")[];     // Human/Tiefling: оба
  speed: number;                            // 30 / 35
  traits: TraitRef[];                       // ссылки на эффекты (общий effect-движок)
  choices?: ChoiceGroup[];                  // Lineage / Ancestry / Legacy
}
interface ChoiceGroup { id: string; options: { id: string; grants: Grant[] }[] }
type Grant =
  | { kind: "spell"; spell: string; atLevel: number; alwaysPrepared: true; freeCast?: Recharge; abilityFrom: Ability[] }
  | { kind: "resistance"; damage: string }
  | { kind: "sense"; sense: "darkvision" | "tremorsense" | "truesight"; range: number }
  | { kind: "proficiency"; skillChoice?: string[]; count?: number }
  | { kind: "feat"; category: "origin" | "general" | "fightingStyle" | "epicBoon"; featId?: string }
  | { kind: "resource"; id: string; recharge: Recharge }
  | { kind: "speedBonus"; value: number };

interface Background {
  id: string; abilityOptions: [Ability, Ability, Ability];
  originFeat: string; skills: [string, string]; tool: string | { choiceFrom: string };
  equipmentA: ItemStack[]; equipmentAltGold: 50;
}
interface Feat {
  id: string; category: "origin" | "general" | "fightingStyle" | "epicBoon";
  prerequisite?: { minLevel?: number; abilityMin?: Partial<Record<Ability, number>>; feature?: string };
  repeatable: boolean | { distinctChoice: string };   // Magic Initiate: другой список каждый раз
  asi?: { options: Ability[] | "any"; amount: 1 | 2; max: 20 | 30 };
  effects: TraitRef[];
}
```

Валидация создания: сумма Point Cost ≤ 27, значения 8–15 до поправок; поправка фона: `{+2,+1}` на две разные или
`{+1,+1,+1}`, итог ≤ 20; набор языков = Common + 2 разных стандартных (или редкие только через особенности).

### 6.2. Тонкие места для кода

- **Breath Weapon** заменяет одну атаку внутри Attack action → движку нужно понятие «слот атаки» в рамках действия
  (это же требуется для Extra Attack, Acid/Alchemist's Fire/Net/Holy Water, см. `06_equipment.md`).
- **Dwarven Toughness** и рост Con: HP max пересчитывается от уровня (`+level`), а не копится.
- **Halfling Luck** срабатывает только на натуральную 1 на d20 в D20 Test (атака, проверка, спасбросок) — хук
  `onD20Rolled` до применения модификаторов; обязательный переброс.
- **Halfling Nimbleness** — правило пасфайндинга: проход через клетки существ на размер больше, без остановки.
- **Naturally Stealthy** — источник укрытия для Hide = существо на размер больше.
- **Goliath Large Form** — смена размера требует проверки свободного пространства (футпринт 2×2 клетки 5 фт).
- **Powerful Build** — множитель грузоподъёмности на размер больше (Str × 30 вместо × 15).
- **Trance** — Long Rest за 4 часа: влияет на сцены лагеря (эльф «дежурит» дольше).
- **Heroic Inspiration** — 1 заряд, не накапливается; при получении второго — передать другому PC (в UI — диалог
  передачи союзнику).
- **Magic Initiate / Lineage / Legacy** — отдельная «книга» заклинаний источника со своей характеристикой
  заклинаний; свободный каст 1/LR + возможность каста через обычные ячейки.
- **Rock Gnome devices** — низкий приоритет (флейвор), можно реализовать как одноразовые «гаджеты» с эффектами
  Prestidigitation.

### 6.3. Параллели с BG3

- BG3 (на базе 2014) ещё в релизе 2023 отвязал +2/+1 от расы и разрешил свободно распределять бонусы — это ровно то,
  что в 2024 стало правилом через Background. UI BG3 «выбрать +2 и +1» можно повторить, ограничив выбор тремя
  характеристиками предыстории.
- В BG3 предыстория даёт 2 навыка и систему вдохновения за отыгрыш; в 2024 вместо этого предыстория даёт Origin feat,
  инструмент и стартовый пакет. Механику «вдохновение за отыгрыш предыстории» можно взять как свою идею поверх
  Heroic Inspiration (у людей — бесплатно каждый Long Rest).
- Подрасы BG3 (Drow, High Elf, Wood Elf, Rock/Forest Gnome, Infernal Tiefling) почти один-в-один соответствуют
  линиям SRD 5.2 — их UX выбора (вид → подвид) хорошо подходит.
- Черты BG3 выдаются на 4/8/12 уровнях — совпадает с 2024 ASI; в 2024 добавляется Origin feat на 1 уровне и Epic Boon
  на 19 (в нашей игре, если кап уровней ниже 19, Epic Boons можно исключить).
