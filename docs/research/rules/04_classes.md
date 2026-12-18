# 04. Классы (Classes) — D&D 2024 / SRD 5.2.1

> **Источник:** System Reference Document 5.2.1, разделы *Character Creation → Level Advancement / Multiclassing* и *Classes*
> (официальный PDF: `sources/srd_5.2.1_official/SRD_CC_v5.2.1.pdf`, стр. ≈ 23–124; рабочий текст —
> `sources/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md`, строки 1103–1284 и 1392–5161).
> Числа сверены с `sources/5e-bits_5e-srd-api/packages/5e-database/src/2024/en/5e-SRD-Levels.json`.
>
> **Атрибуция (обязательна в продукте):** This work includes material from the System Reference Document 5.2.1
> ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed
> under the Creative Commons Attribution 4.0 International License, available at
> https://creativecommons.org/licenses/by/4.0/legalcode.
>
> **Термины:** английский термин — канонический (так называем сущности в коде и данных), русский в скобках — рабочий
> перевод в духе русского PHB 2024 / next.dnd.su. Окончательный выбор русских терминов — в `glossary_ru_en.md`.
> Это **конспект для разработчиков**, а не перепечатка: формулировки сокращены, механика сохранена.

## 0. Что есть и чего НЕТ в SRD 5.2.1

В SRD 5.2.1 есть **все 12 классов** с полным набором умений 1–20 уровней, но **ровно по одному подклассу** на класс.
В PHB 2024 у каждого класса по 4 подкласса; остальные 3 — **не в SRD, использовать нельзя** (ни текст, ни название).

| Класс (Class) | Подкласс в SRD 5.2.1 | Чего нет (только PHB 2024 — названия приведены лишь как «стоп-лист», не используем) |
|---|---|---|
| Barbarian (Варвар) | Path of the Berserker (Путь берсерка) | Wild Heart, World Tree, Zealot |
| Bard (Бард) | College of Lore (Коллегия знаний) | Dance, Glamour, Valor |
| Cleric (Жрец) | Life Domain (Домен жизни) | Light, Trickery, War |
| Druid (Друид) | Circle of the Land (Круг земли) | Moon, Sea, Stars |
| Fighter (Воин) | Champion (Чемпион) | Battle Master, Eldritch Knight, Psi Warrior |
| Monk (Монах) | Warrior of the Open Hand (Воин открытой ладони) | Mercy, Shadow, Elements |
| Paladin (Паладин) | Oath of Devotion (Клятва преданности) | Glory, Ancients, Vengeance |
| Ranger (Следопыт) | Hunter (Охотник) | Beast Master, Fey Wanderer, Gloom Stalker |
| Rogue (Плут) | Thief (Вор) | Arcane Trickster, Assassin, Soulknife |
| Sorcerer (Чародей) | Draconic Sorcery (Драконье чародейство) | Aberrant, Clockwork, Wild Magic |
| Warlock (Колдун) | Fiend Patron (Покровитель Исчадие) | Archfey, Celestial, Great Old One |
| Wizard (Волшебник) | Evoker (Воплотитель) | Abjurer, Diviner, Illusionist |

Также **нет в SRD**: манёвры Battle Master, Eldritch Knight/Arcane Trickster (третичные заклинатели), компаньон
Beast Master, улучшенные формы Circle of the Moon. Из фитов, на которые ссылаются классы, в SRD 5.2.1 есть только:
Fighting Style — **Archery, Defense, Great Weapon Fighting, Two-Weapon Fighting**; Epic Boon — **Combat Prowess,
Dimensional Travel, Fate, Irresistible Offense, Spell Recall, the Night Spirit, Truesight** (ровно 7 рекомендованных
классами); General — **Ability Score Improvement, Grappler**; Origin — **Alert, Magic Initiate, Savage Attacker,
Skilled** (подробно — `05_species_backgrounds_feats.md`). Собственные подклассы и фиты проекта пишем сами (механика
не защищена, но текст и названия PHB — не используем).

## 1. Общие правила классов

### 1.1 Опыт и бонус мастерства (Level Advancement)

| Уровень | XP | Бонус мастерства (Proficiency Bonus) | | Уровень | XP | Бонус мастерства |
|---|---|---|---|---|---|---|
| 1 | 0 | +2 | | 11 | 85 000 | +4 |
| 2 | 300 | +2 | | 12 | 100 000 | +4 |
| 3 | 900 | +2 | | 13 | 120 000 | +5 |
| 4 | 2 700 | +2 | | 14 | 140 000 | +5 |
| 5 | 6 500 | +3 | | 15 | 165 000 | +5 |
| 6 | 14 000 | +3 | | 16 | 195 000 | +5 |
| 7 | 23 000 | +3 | | 17 | 225 000 | +6 |
| 8 | 34 000 | +3 | | 18 | 265 000 | +6 |
| 9 | 48 000 | +4 | | 19 | 305 000 | +6 |
| 10 | 64 000 | +4 | | 20 | 355 000 | +6 |

Формула: `PB = 2 + floor((characterLevel - 1) / 4)`. Считается по **суммарному** уровню персонажа (не по уровню класса).

**Хиты (Hit Points) при повышении уровня** — бросок Кости хитов (Hit Point Die) + мод. Телосложения (минимум 1),
либо фиксированное значение:

| Классы | Hit Die | Хиты на 1 уровне | Хиты за уровень (фикс.) |
|---|---|---|---|
| Barbarian | d12 | 12 + Con | 7 + Con |
| Fighter, Paladin, Ranger | d10 | 10 + Con | 6 + Con |
| Bard, Cleric, Druid, Monk, Rogue, Warlock | d8 | 8 + Con | 5 + Con |
| Sorcerer, Wizard | d6 | 6 + Con | 4 + Con |

Если мод. Телосложения растёт на 1, максимум хитов растёт на 1 × уровень персонажа (ретроактивно).

**Ярусы игры (Tiers of Play):** T1 = 1–4, T2 = 5–10, T3 = 11–16, T4 = 17–20 (правил не несут, только ориентир).
**После 20 уровня** (опционально): +1 фит за каждые 30 000 XP сверх 355 000 (рекомендуются Epic Boon).

**Старт на высоком уровне** (рекомендация для бывалых — 3 уровень): уровни 2–4 — обычное снаряжение + 1 Common
магпредмет; 5–10 — +500 gp + 1d10×25 gp, 1 Common + 1 Uncommon; 11–16 — +5 000 gp + 1d10×250 gp, 2 Common, 3 Uncommon,
1 Rare; 17–20 — +20 000 gp + 1d10×250 gp, 2 Common, 4 Uncommon, 3 Rare, 1 Very Rare.

### 1.2 Шаблон класса в SRD 2024

Каждый класс описан одинаково — удобно для схемы данных:
1. **Core Traits (Базовые черты класса):** Primary Ability, Hit Point Die, Saving Throw Proficiencies, Skill Proficiencies
   (выбор N из списка), Weapon Proficiencies, Tool Proficiencies (если есть), Armor Training, Starting Equipment
   (вариант A — набор вещей + немного золота, вариант B — только золото).
2. **Becoming a … (Как стать …):** что даёт класс на 1 уровне персонажа и что — при мультиклассе (урезанный набор).
3. **Class Features table:** уровень, PB, умения, классовые счётчики, для заклинателей — cantrips/prepared/слоты.
4. **Умения по уровням** — заголовки «Level N: Feature».
5. **Subclass** — с 3 уровня у **всех** классов (в 2014 у Жреца/Колдуна/Чародея был 1, у Волшебника/Друида 2).
6. Для заклинателей — **Spell List** класса (сами списки заклинаний см. `07_spellcasting.md` / `spells_index.csv`).

### 1.3 Повышение характеристик, Epic Boon, Weapon Mastery — сводка по классам

**Ability Score Improvement (Увеличение характеристик)** в 2024 — это **фит**: на уровне ASI персонаж берёт фит
*Ability Score Improvement* (+2 к одной или +1 к двум характеристикам, максимум 20) **или любой другой фит**,
требованиям которого соответствует. **На 19 уровне все 12 классов** получают **Epic Boon (Эпический дар)** — фит
категории Epic Boon (или любой другой подходящий фит).

| Класс | Уровни ASI (фит) | Epic Boon | Рекомендованный Boon в SRD | Weapon Mastery (кол-во видов оружия) |
|---|---|---|---|---|
| Barbarian | 4, 8, 12, 16 | 19 | Irresistible Offense | 2 (ур. 1) → 3 (4) → 4 (10) |
| Bard | 4, 8, 12, 16 | 19 | Spell Recall | — |
| Cleric | 4, 8, 12, 16 | 19 | Fate | — |
| Druid | 4, 8, 12, 16 | 19 | Dimensional Travel | — |
| Fighter | 4, 6, 8, 12, 14, 16 | 19 | Combat Prowess | 3 (1) → 4 (4) → 5 (10) → 6 (16) |
| Monk | 4, 8, 12, 16 | 19 | Irresistible Offense | — |
| Paladin | 4, 8, 12, 16 | 19 | Truesight | 2 (1) |
| Ranger | 4, 8, 12, 16 | 19 | Dimensional Travel | 2 (1) |
| Rogue | 4, 8, 10, 12, 16 | 19 | Night Spirit | 2 (1) |
| Sorcerer | 4, 8, 12, 16 | 19 | Dimensional Travel | — |
| Warlock | 4, 8, 12, 16 | 19 | Fate | — |
| Wizard | 4, 8, 12, 16 | 19 | Spell Recall | — |

> Примечание: «рекомендованный» Boon — подсказка из текста класса; игрок вправе выбрать любой Epic Boon/фит.
> Какие Epic Boon реально есть в SRD 5.2.1 — см. `05_species_backgrounds_feats.md` (раздел Feats → Epic Boon).

### 1.4 Мультиклассирование (Multiclassing)

- **Требование:** значение **≥ 13** в основной характеристике (Primary Ability) **нового класса и всех текущих классов**.
  Основные характеристики по Core Traits: Fighter — Str **или** Dex (достаточно одной); Monk и Ranger — Dex **и** Wis;
  Paladin — Str **и** Cha (для «и» требуем обе — SRD явно этого не расписывает, это наша трактовка формулировки
  «score of at least 13 in the primary ability»).
- **XP** — по суммарному уровню персонажа. **PB** — по суммарному уровню.
- **Хиты:** хиты «1 уровня» (максимум кости) — только если суммарный уровень персонажа = 1. Кости хитов
  разных типов хранятся раздельно (d8 и d10 — два пула), одинаковые суммируются.
- **Владения при мультиклассе** — урезанный набор из блока *As a Multiclass Character* каждого класса:

| Класс | Что даёт при взятии вторым (третьим…) классом |
|---|---|
| Barbarian | Hit Die, Martial weapons, Shields |
| Bard | Hit Die, 1 навык на выбор, 1 музыкальный инструмент, Light armor |
| Cleric | Hit Die, Light и Medium armor, Shields |
| Druid | Hit Die, Light armor, Shields |
| Fighter | Hit Die, Martial weapons, Light и Medium armor, Shields |
| Monk | Hit Die (без доспехов/оружия) |
| Paladin | Hit Die, Martial weapons, Light и Medium armor, Shields |
| Ranger | Hit Die, 1 навык из списка класса, Martial weapons, Light и Medium armor, Shields |
| Rogue | Hit Die, 1 навык из списка класса, Thieves' Tools, Light armor |
| Sorcerer | Hit Die |
| Warlock | Hit Die, Light armor |
| Wizard | Hit Die |

- **Armor Class:** из нескольких альтернативных формул КД (Unarmored Defense варвара/монаха, Draconic Resilience)
  действует только одна на выбор.
- **Extra Attack** от нескольких классов **не складывается** (максимум 2 атаки, если умение явно не даёт больше —
  Fighter *Two/Three Extra Attacks*). Инвокация Колдуна *Thirsting Blade* тоже не суммируется с Extra Attack.
- **Spellcasting при мультиклассе:**
  - подготовленные заклинания считаются **по каждому классу отдельно** как у одноклассового персонажа; каждое
    заклинание привязано к классу и использует его заклинательную характеристику;
  - заговоры (cantrips) усиливаются по **суммарному уровню персонажа**;
  - **слоты** — по таблице Multiclass Spellcaster: `casterLevel = уровни(Bard+Cleric+Druid+Sorcerer+Wizard) +
    ceil(уровни(Paladin+Ranger) / 2)`. **Третичных кастеров (1/3) в SRD 5.2.1 нет** — Eldritch Knight и Arcane
    Trickster отсутствуют. Округление для полукастеров — **вверх** (в 2014 было вниз).
  - Слоты могут быть выше уровня подготовленных заклинаний — их можно тратить на усиленное (upcast) сотворение.
  - **Pact Magic** (Колдун) **не входит** в casterLevel, но слоты Pact Magic и слоты Spellcasting взаимозаменяемы:
    слоты договора можно тратить на заклинания других классов и наоборот.
  - Пример из SRD: Ranger 4 / Sorcerer 3 → casterLevel = 3 + 2 = 5 → слоты 4/3/2, но 3-го круга подготовить нечего.

Таблица слотов мультикласса **совпадает** с таблицей полного заклинателя (см. §2.1), строка = casterLevel.

## 2. Таблицы ячеек заклинаний (Spell Slots)

### 2.1 Полный заклинатель (Full caster): Bard, Cleric, Druid, Sorcerer, Wizard (и Multiclass Spellcaster)

| Ур. | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 2 | — | — | — | — | — | — | — | — |
| 2 | 3 | — | — | — | — | — | — | — | — |
| 3 | 4 | 2 | — | — | — | — | — | — | — |
| 4 | 4 | 3 | — | — | — | — | — | — | — |
| 5 | 4 | 3 | 2 | — | — | — | — | — | — |
| 6 | 4 | 3 | 3 | — | — | — | — | — | — |
| 7 | 4 | 3 | 3 | 1 | — | — | — | — | — |
| 8 | 4 | 3 | 3 | 2 | — | — | — | — | — |
| 9 | 4 | 3 | 3 | 3 | 1 | — | — | — | — |
| 10 | 4 | 3 | 3 | 3 | 2 | — | — | — | — |
| 11 | 4 | 3 | 3 | 3 | 2 | 1 | — | — | — |
| 12 | 4 | 3 | 3 | 3 | 2 | 1 | — | — | — |
| 13 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | — | — |
| 14 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | — | — |
| 15 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | 1 | — |
| 16 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | 1 | — |
| 17 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | 1 | 1 |
| 18 | 4 | 3 | 3 | 3 | 3 | 1 | 1 | 1 | 1 |
| 19 | 4 | 3 | 3 | 3 | 3 | 2 | 1 | 1 | 1 |
| 20 | 4 | 3 | 3 | 3 | 3 | 2 | 2 | 1 | 1 |

Ячейки восстанавливаются после **Long Rest (Долгий отдых)**. Исключения — Wizard *Arcane Recovery*,
Druid (Land) *Natural Recovery*, Sorcerer *Font of Magic* (конверсия), Warlock *Pact Magic* (Short Rest).

### 2.2 Полузаклинатель (Half caster): Paladin, Ranger — слоты **с 1 уровня** (в 2014 — со 2-го)

| Ур. класса | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 1 | 2 | — | — | — | — |
| 2 | 2 | — | — | — | — |
| 3 | 3 | — | — | — | — |
| 4 | 3 | — | — | — | — |
| 5 | 4 | 2 | — | — | — |
| 6 | 4 | 2 | — | — | — |
| 7 | 4 | 3 | — | — | — |
| 8 | 4 | 3 | — | — | — |
| 9 | 4 | 3 | 2 | — | — |
| 10 | 4 | 3 | 2 | — | — |
| 11 | 4 | 3 | 3 | — | — |
| 12 | 4 | 3 | 3 | — | — |
| 13 | 4 | 3 | 3 | 1 | — |
| 14 | 4 | 3 | 3 | 1 | — |
| 15 | 4 | 3 | 3 | 2 | — |
| 16 | 4 | 3 | 3 | 2 | — |
| 17 | 4 | 3 | 3 | 3 | 1 |
| 18 | 4 | 3 | 3 | 3 | 1 |
| 19 | 4 | 3 | 3 | 3 | 2 |
| 20 | 4 | 3 | 3 | 3 | 2 |

### 2.3 Колдун — Магия договора (Pact Magic)

Все ячейки договора — **одного круга**, восстанавливаются на **Short Rest (Короткий отдых)** и Long Rest.

| Ур. | Слоты | Круг слота | | Ур. | Слоты | Круг слота |
|---|---|---|---|---|---|---|
| 1 | 1 | 1 | | 11 | 3 | 5 |
| 2 | 2 | 1 | | 12 | 3 | 5 |
| 3 | 2 | 2 | | 13 | 3 | 5 |
| 4 | 2 | 2 | | 14 | 3 | 5 |
| 5 | 2 | 3 | | 15 | 3 | 5 |
| 6 | 2 | 3 | | 16 | 3 | 5 |
| 7 | 2 | 4 | | 17 | 4 | 5 |
| 8 | 2 | 4 | | 18 | 4 | 5 |
| 9 | 2 | 5 | | 19 | 4 | 5 |
| 10 | 2 | 5 | | 20 | 4 | 5 |

Заклинания 6–9 кругов Колдун получает через **Mystic Arcanum (Таинственный арканум)** — 1 раз в Long Rest каждое
(уровни 11/13/15/17).

### 2.4 Сводка заклинателей: заговоры и подготовленные заклинания

В 2024 **все классы готовят заклинания** (prepared spells) по фиксированной колонке таблицы; деление
«known/prepared» как механика ушло. Различается **когда можно менять список**:

| Класс | Хар-ка | Фокус | Заговоры (старт → 4 → 10) | Смена подготовленных | Замена заговора |
|---|---|---|---|---|---|
| Bard | Cha | Musical Instrument | 2 → 3 → 4 | 1 заклинание при повышении уровня | 1 при повышении уровня |
| Cleric | Wis | Holy Symbol | 3 → 4 → 5 | весь список после Long Rest | 1 при повышении уровня |
| Druid | Wis | Druidic Focus | 2 → 3 → 4 | весь список после Long Rest | 1 при повышении уровня |
| Paladin | Cha | Holy Symbol | — (Blessed Warrior: 2) | 1 заклинание после Long Rest | — |
| Ranger | Wis | Druidic Focus | — (Druidic Warrior: 2) | 1 заклинание после Long Rest | — |
| Sorcerer | Cha | Arcane Focus | 4 → 5 → 6 | 1 заклинание при повышении уровня | 1 при повышении уровня |
| Warlock | Cha | Arcane Focus | 2 → 3 → 4 | 1 заклинание при повышении уровня | 1 при повышении уровня |
| Wizard | Int | Arcane Focus / Spellbook | 3 → 4 → 5 | весь список (из книги) после Long Rest; +Memorize Spell (5 ур.) | 1 **после Long Rest** |

**Prepared Spells по уровням класса** (сводка, проверено по таблицам SRD):

| Ур. | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Bard, Cleric, Druid | 4 | 5 | 6 | 7 | 9 | 10 | 11 | 12 | 14 | 15 | 16 | 16 | 17 | 17 | 18 | 18 | 19 | 20 | 21 | 22 |
| Sorcerer | 2 | 4 | 6 | 7 | 9 | 10 | 11 | 12 | 14 | 15 | 16 | 16 | 17 | 17 | 18 | 18 | 19 | 20 | 21 | 22 |
| Wizard | 4 | 5 | 6 | 7 | 9 | 10 | 11 | 12 | 14 | 15 | 16 | 16 | 17 | 18 | 19 | 21 | 22 | 23 | 24 | 25 |
| Warlock | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 10 | 11 | 11 | 12 | 12 | 13 | 13 | 14 | 14 | 15 | 15 |
| Paladin, Ranger | 2 | 3 | 4 | 5 | 6 | 6 | 7 | 7 | 9 | 9 | 10 | 10 | 11 | 11 | 12 | 12 | 14 | 14 | 15 | 15 |

Заклинания «always prepared» от умений и подклассов (Life Domain Spells, Circle Spells и т.п.) **не входят** в лимит.

**Ритуалы (Ritual):** по общему правилу SRD 5.2.1 (*Spells → Casting Spells*) **любой** заклинатель может сотворить
**подготовленное** заклинание с тегом Ritual как ритуал: +10 минут ко времени сотворения, без траты ячейки.
Волшебник (*Ritual Adept*) — ритуалы из книги **без подготовки**; Колдун с *Pact of the Tome* получает 2 ритуала.

DC спасброска = `8 + мод. характеристики + PB`; бонус атаки заклинанием = `мод. характеристики + PB`.

## 3. Barbarian (Варвар)

*SRD 5.2.1, Classes → Barbarian.* Мастер ближнего боя на Силе с ресурсом Ярости.

### 3.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability (Основная характеристика) | Strength (Сила) |
| Hit Point Die | d12 |
| Saving Throws (Спасброски) | Strength, Constitution |
| Skills (Навыки) | 2 из: Animal Handling, Athletics, Intimidation, Nature, Perception, Survival |
| Weapons (Оружие) | Simple и Martial |
| Armor Training (Доспехи) | Light, Medium, Shields |
| Starting Equipment | (A) Greataxe, 4 Handaxes, Explorer's Pack, 15 gp; или (B) 75 gp |

### 3.2 Таблица уровней

| Ур. | PB | Умения | Rages (Ярость, исп.) | Rage Damage | Weapon Mastery |
|---|---|---|---|---|---|
| 1 | +2 | Rage, Unarmored Defense, Weapon Mastery | 2 | +2 | 2 |
| 2 | +2 | Danger Sense, Reckless Attack | 2 | +2 | 2 |
| 3 | +2 | Barbarian Subclass, Primal Knowledge | 3 | +2 | 2 |
| 4 | +2 | Ability Score Improvement | 3 | +2 | 3 |
| 5 | +3 | Extra Attack, Fast Movement | 3 | +2 | 3 |
| 6 | +3 | Subclass feature | 4 | +2 | 3 |
| 7 | +3 | Feral Instinct, Instinctive Pounce | 4 | +2 | 3 |
| 8 | +3 | Ability Score Improvement | 4 | +2 | 3 |
| 9 | +4 | Brutal Strike | 4 | +3 | 3 |
| 10 | +4 | Subclass feature | 4 | +3 | 4 |
| 11 | +4 | Relentless Rage | 4 | +3 | 4 |
| 12 | +4 | Ability Score Improvement | 5 | +3 | 4 |
| 13 | +5 | Improved Brutal Strike | 5 | +3 | 4 |
| 14 | +5 | Subclass feature | 5 | +3 | 4 |
| 15 | +5 | Persistent Rage | 5 | +3 | 4 |
| 16 | +5 | Ability Score Improvement | 5 | +4 | 4 |
| 17 | +6 | Improved Brutal Strike | 6 | +4 | 4 |
| 18 | +6 | Indomitable Might | 6 | +4 | 4 |
| 19 | +6 | Epic Boon | 6 | +4 | 4 |
| 20 | +6 | Primal Champion | 6 | +4 | 4 |

### 3.3 Умения

- **L1 Rage (Ярость)** — Bonus Action, нельзя в Heavy armor. Число использований = колонка Rages; **1 восстанавливается
  на Short Rest, все — на Long Rest**. Пока активна: Resistance к Bludgeoning/Piercing/Slashing; +Rage Damage к урону
  атак на Силе (оружие или Unarmed Strike); Advantage на проверки и спасброски Силы; нельзя концентрироваться и
  колдовать. Длится до конца следующего хода; продлевается на раунд, если в свой ход: атаковал врага, заставил врага
  делать спасбросок **или** потратил Bonus Action на продление. Максимум 10 минут. Заканчивается, если надеть Heavy
  armor или получить Incapacitated.
- **L1 Unarmored Defense (Защита без доспехов)** — без доспеха КД = 10 + Dex + Con; щит разрешён.
- **L1 Weapon Mastery (Мастерство оружия)** — свойства мастерства 2 видов Simple/Martial **рукопашного** оружия;
  после Long Rest можно сменить один вид. Количество растёт по таблице.
- **L2 Danger Sense (Чувство опасности)** — Advantage на спасброски Ловкости, если не Incapacitated.
- **L2 Reckless Attack (Безрассудная атака)** — при первом броске атаки в свой ход: Advantage на атаки Силой до начала
  следующего хода, но и атаки по вам с Advantage.
- **L3 Subclass** — Path of the Berserker (в SRD).
- **L3 Primal Knowledge (Первобытное знание)** — +1 навык из списка класса; в Ярости проверки Acrobatics,
  Intimidation, Perception, Stealth, Survival можно делать как проверку **Силы**.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рекомендован Boon of Irresistible Offense).
- **L5 Extra Attack (Дополнительная атака)** — 2 атаки за действие Attack.
- **L5 Fast Movement (Быстрое передвижение)** — +10 фт Speed без Heavy armor.
- **L7 Feral Instinct (Дикий инстинкт)** — Advantage на Initiative.
- **L7 Instinctive Pounce (Инстинктивный рывок)** — в составе Bonus Action входа в Ярость можно переместиться на
  половину Speed.
- **L9 Brutal Strike (Жестокий удар)** — при использовании Reckless Attack можно отказаться от Advantage на одной
  атаке Силой (она не должна иметь Disadvantage); при попадании +1d10 урона того же типа и один эффект:
  *Forceful Blow* — толчок на 15 фт от вас, затем вы можете пройти до ½ Speed к цели без провоцирования атак;
  *Hamstring Blow* — Speed цели −15 фт до начала вашего след. хода (не стакается, действует последний).
- **L11 Relentless Rage (Неумолимая ярость)** — в Ярости при падении до 0 хитов (не мгновенная смерть): спасбросок
  Con DC 10; успех → хиты = 2 × уровень варвара. Каждое повторное использование DC +5; сброс до 10 после Short/Long Rest.
- **L13 Improved Brutal Strike** — новые эффекты: *Staggering Blow* — Disadvantage на следующий спасбросок цели и
  нельзя делать Opportunity Attacks до начала вашего хода; *Sundering Blow* — следующая атака другого существа по
  цели до начала вашего хода получает +5 (не стакается).
- **L15 Persistent Rage (Упорная ярость)** — при броске Initiative можно восстановить все Ярости (1/Long Rest);
  Ярость длится 10 минут без продления, кончается только при Unconscious или надевании Heavy armor.
- **L17 Improved Brutal Strike** — урон Brutal Strike 2d10, можно применить **два разных** эффекта.
- **L18 Indomitable Might (Неукротимая мощь)** — если итог проверки/спасброска Силы меньше значения Силы, используйте
  значение Силы.
- **L20 Primal Champion (Первобытный чемпион)** — Strength и Constitution +4, максимум 25.

### 3.4 Подкласс SRD: Path of the Berserker (Путь берсерка)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Frenzy (Бешенство) | Если используете Reckless Attack в Ярости — первая цель, по которой вы попали атакой Силой в этот ход, получает доп. урон: N×d6, где N = текущий Rage Damage (2/3/4). Тип = тип оружия/удара. |
| 6 | Mindless Rage (Бездумная ярость) | В Ярости Immunity к Charmed и Frightened; при входе в Ярость эти состояния снимаются. |
| 10 | Retaliation (Ответный удар) | Reaction: получив урон от существа в 5 фт — одна рукопашная атака по нему (оружие или Unarmed Strike). |
| 14 | Intimidating Presence (Устрашающее присутствие) | Bonus Action: существа на выбор в Emanation 30 фт — спасбросок Wis (DC 8 + Str + PB), провал → Frightened 1 мин, повтор спасброска в конце каждого их хода. 1/Long Rest, либо восстановить, потратив использование Ярости (без действия). |

## 4. Bard (Бард)

*SRD 5.2.1, Classes → Bard.* Полный заклинатель на Харизме, поддержка через Bardic Inspiration.

### 4.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Charisma (Харизма) |
| Hit Point Die | d8 |
| Saving Throws | Dexterity, Charisma |
| Skills | **любые 3** навыка |
| Weapons | Simple |
| Tools (Инструменты) | 3 Musical Instruments на выбор |
| Armor Training | Light |
| Starting Equipment | (A) Leather Armor, 2 Daggers, Musical Instrument, Entertainer's Pack, 19 gp; или (B) 90 gp |

### 4.2 Таблица уровней

| Ур. | PB | Умения | Bardic Die | Cantrips | Prepared | Слоты 1–9 |
|---|---|---|---|---|---|---|
| 1 | +2 | Bardic Inspiration, Spellcasting | d6 | 2 | 4 | 2 |
| 2 | +2 | Expertise, Jack of All Trades | d6 | 2 | 5 | 3 |
| 3 | +2 | Bard Subclass | d6 | 2 | 6 | 4/2 |
| 4 | +2 | Ability Score Improvement | d6 | 3 | 7 | 4/3 |
| 5 | +3 | Font of Inspiration | d8 | 3 | 9 | 4/3/2 |
| 6 | +3 | Subclass feature | d8 | 3 | 10 | 4/3/3 |
| 7 | +3 | Countercharm | d8 | 3 | 11 | 4/3/3/1 |
| 8 | +3 | Ability Score Improvement | d8 | 3 | 12 | 4/3/3/2 |
| 9 | +4 | Expertise | d8 | 3 | 14 | 4/3/3/3/1 |
| 10 | +4 | Magical Secrets | d10 | 4 | 15 | 4/3/3/3/2 |
| 11 | +4 | — | d10 | 4 | 16 | …/1 (6-й) |
| 12 | +4 | Ability Score Improvement | d10 | 4 | 16 | как 11 |
| 13 | +5 | — | d10 | 4 | 17 | …/1 (7-й) |
| 14 | +5 | Subclass feature | d10 | 4 | 17 | как 13 |
| 15 | +5 | — | d12 | 4 | 18 | …/1 (8-й) |
| 16 | +5 | Ability Score Improvement | d12 | 4 | 18 | как 15 |
| 17 | +6 | — | d12 | 4 | 19 | …/1 (9-й) |
| 18 | +6 | Superior Inspiration | d12 | 4 | 20 | 4/3/3/3/3/1/1/1/1 |
| 19 | +6 | Epic Boon | d12 | 4 | 21 | 4/3/3/3/3/2/1/1/1 |
| 20 | +6 | Words of Creation | d12 | 4 | 22 | 4/3/3/3/3/2/2/1/1 |

Слоты — по таблице полного заклинателя (§2.1).

### 4.3 Умения

- **L1 Bardic Inspiration (Бардовское вдохновение)** — Bonus Action: существо в 60 фт, которое вас видит или слышит,
  получает Bardic Die (у существа максимум 1 кость). В течение **1 часа**, когда оно **проваливает D20 Test**
  (проверка/атака/спасбросок), может бросить кость и прибавить к d20 (т.е. **после** провала — превращает провал
  в успех). Использований = мод. Cha (мин. 1), восстановление — **Long Rest** (с 5 ур. — Short или Long).
  Кость: d6 → d8 (5) → d10 (10) → d12 (15).
- **L1 Spellcasting (Использование заклинаний)** — Cha; фокус — Musical Instrument; 2 заговора (рек. Dancing Lights,
  Vicious Mockery), +1 на 4 и 10 ур.; при каждом уровне можно заменить 1 заговор и 1 подготовленное заклинание.
  Рекомендуемые стартовые: Charm Person, Color Spray, Dissonant Whispers, Healing Word.
- **L2 Expertise (Компетентность)** — Expertise в 2 навыках (рек. Performance, Persuasion); ещё 2 на 9 ур.
- **L2 Jack of All Trades (Мастер на все руки)** — +½ PB (вниз) к проверкам навыков без владения, если PB иначе не
  добавляется.
- **L3 Subclass** — College of Lore.
- **L5 Font of Inspiration (Источник вдохновения)** — вдохновение восстанавливается на Short/Long Rest; можно
  потратить ячейку заклинания (без действия), чтобы вернуть 1 использование.
- **L7 Countercharm (Контрочарование)** — Reaction: если вы или существо в 30 фт провалили спасбросок против эффекта,
  накладывающего Charmed или Frightened, — переброс с Advantage.
- **L10 Magical Secrets (Магические секреты)** — когда растёт число Prepared Spells (включая этот уровень), новые
  заклинания можно брать из списков **Bard, Cleric, Druid, Wizard**; они считаются бардовскими. При замене тоже.
- **L18 Superior Inspiration (Превосходное вдохновение)** — при броске Initiative восстанавливаете вдохновение до 2,
  если меньше.
- **L19 Epic Boon** (рек. Boon of Spell Recall).
- **L20 Words of Creation (Слова Творения)** — всегда подготовлены *Power Word Heal* и *Power Word Kill*; при
  сотворении можно добавить вторую цель в 10 фт от первой.

### 4.4 Подкласс SRD: College of Lore (Коллегия знаний)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Bonus Proficiencies | +3 навыка на выбор. |
| 3 | Cutting Words (Острое словцо) | Reaction: существо в 60 фт (видимое) делает бросок урона или **успешно** проходит проверку/атаку — тратите Bardic Inspiration, бросаете кость и **вычитаете** из его броска. |
| 6 | Magical Discoveries (Магические открытия) | 2 заклинания из списков Cleric/Druid/Wizard (заговор или круг, для которого есть ячейки); всегда подготовлены; при повышении уровня можно заменить одно. |
| 14 | Peerless Skill (Непревзойдённое мастерство) | При провале своей проверки или атаки — потратить Bardic Inspiration и прибавить кость; если всё равно провал, использование **не тратится**. |

## 5. Cleric (Жрец)

*SRD 5.2.1, Classes → Cleric.* Полный заклинатель на Мудрости; Channel Divinity.

### 5.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Wisdom (Мудрость) |
| Hit Point Die | d8 |
| Saving Throws | Wisdom, Charisma |
| Skills | 2 из: History, Insight, Medicine, Persuasion, Religion |
| Weapons | Simple |
| Armor Training | Light, Medium, Shields |
| Starting Equipment | (A) Chain Shirt, Shield, Mace, Holy Symbol, Priest's Pack, 7 gp; или (B) 110 gp |

### 5.2 Таблица уровней

| Ур. | PB | Умения | Channel Divinity | Cantrips | Prepared |
|---|---|---|---|---|---|
| 1 | +2 | Spellcasting, Divine Order | — | 3 | 4 |
| 2 | +2 | Channel Divinity | 2 | 3 | 5 |
| 3 | +2 | Cleric Subclass | 2 | 3 | 6 |
| 4 | +2 | Ability Score Improvement | 2 | 4 | 7 |
| 5 | +3 | Sear Undead | 2 | 4 | 9 |
| 6 | +3 | Subclass feature | 3 | 4 | 10 |
| 7 | +3 | Blessed Strikes | 3 | 4 | 11 |
| 8 | +3 | Ability Score Improvement | 3 | 4 | 12 |
| 9 | +4 | — | 3 | 4 | 14 |
| 10 | +4 | Divine Intervention | 3 | 5 | 15 |
| 11 | +4 | — | 3 | 5 | 16 |
| 12 | +4 | Ability Score Improvement | 3 | 5 | 16 |
| 13 | +5 | — | 3 | 5 | 17 |
| 14 | +5 | Improved Blessed Strikes | 3 | 5 | 17 |
| 15 | +5 | — | 3 | 5 | 18 |
| 16 | +5 | Ability Score Improvement | 3 | 5 | 18 |
| 17 | +6 | Subclass feature | 3 | 5 | 19 |
| 18 | +6 | — | 4 | 5 | 20 |
| 19 | +6 | Epic Boon | 4 | 5 | 21 |
| 20 | +6 | Greater Divine Intervention | 4 | 5 | 22 |

Слоты — таблица полного заклинателя (§2.1). Колонка Prepared **совпадает** с бардом/друидом (4,5,6,7,9,10,11,12,14,15,16,16,17,17,18,18,19,20,21,22).

### 5.3 Умения

- **L1 Spellcasting** — Wis; фокус — Holy Symbol; 3 заговора (рек. Guidance, Sacred Flame, Thaumaturgy), +1 на 4 и 10;
  каждый уровень — замена 1 заговора; **весь список подготовленных меняется после Long Rest**.
  Рекомендуемые стартовые: Bless, Cure Wounds, Guiding Bolt, Shield of Faith.
- **L1 Divine Order (Божественный орден)** — выбор:
  *Protector (Защитник)* — Martial weapons + Heavy armor;
  *Thaumaturge (Чудотворец)* — +1 заговор и бонус = мод. Wis (мин. +1) к Intelligence (Arcana/Religion).
- **L2 Channel Divinity (Божественный канал)** — 2 использования (3 с 6 ур., 4 с 18 ур.), **1 на Short Rest, все на
  Long Rest**. DC = DC заклинаний класса. Эффекты:
  *Divine Spark (Божественная искра)* — Magic action, существо в 30 фт: 1d8 + Wis — либо лечение, либо спасбросок Con,
  провал → столько урона Necrotic или Radiant (на выбор), успех → половина. Кости: 2d8 (7), 3d8 (13), 4d8 (18).
  *Turn Undead (Изгнание нежити)* — Magic action, вся Undead на выбор в 30 фт: спасбросок Wis, провал → Frightened +
  Incapacitated на 1 минуту, бежит от вас; конец при получении урона, при вашем Incapacitated или смерти.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Fate).
- **L5 Sear Undead (Опаление нежити)** — при Turn Undead бросьте (мод. Wis, мин. 1)d8: каждый провавший спасбросок
  Undead получает столько Radiant урона (эффект изгнания не прерывается).
- **L7 Blessed Strikes (Благословенные удары)** — выбор:
  *Divine Strike* — 1/ход при попадании атакой оружием +1d8 Necrotic или Radiant;
  *Potent Spellcasting* — +мод. Wis к урону жреческих заговоров.
- **L10 Divine Intervention (Божественное вмешательство)** — Magic action: сотворить любое жреческое заклинание
  ≤ 5 круга (не реакцию) без ячейки и материальных компонентов. 1/Long Rest.
- **L14 Improved Blessed Strikes** — Divine Strike 2d8; либо Potent Spellcasting: при уроне заговором — Temp HP =
  2 × мод. Wis себе или существу в 60 фт.
- **L20 Greater Divine Intervention (Великое божественное вмешательство)** — через Divine Intervention можно выбрать
  *Wish*; после этого Divine Intervention недоступно **2d4 Long Rest**.

### 5.4 Подкласс SRD: Life Domain (Домен жизни)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Disciple of Life (Последователь жизни) | Лечащее заклинание из ячейки восстанавливает дополнительно 2 + круг ячейки (в тот же ход). |
| 3 | Life Domain Spells | Всегда подготовлены: 3 — Aid, Bless, Cure Wounds, Lesser Restoration; 5 — Mass Healing Word, Revivify; 7 — Aura of Life, Death Ward; 9 — Greater Restoration, Mass Cure Wounds. |
| 3 | Preserve Life (Сохранение жизни) | Magic action + 1 Channel Divinity: распределить 5 × уровень жреца хитов между **Bloodied** существами в 30 фт (включая себя); не выше половины их максимума хитов. |
| 6 | Blessed Healer (Благословенный целитель) | После заклинания из ячейки, лечащего **других**, вы восстанавливаете 2 + круг ячейки. |
| 17 | Supreme Healing (Высшее исцеление) | Кости лечения заклинаний и Channel Divinity не бросаются — берётся максимум. |

## 6. Druid (Друид)

*SRD 5.2.1, Classes → Druid.* Полный заклинатель на Мудрости; Wild Shape.

### 6.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Wisdom |
| Hit Point Die | d8 |
| Saving Throws | Intelligence, Wisdom |
| Skills | 2 из: Animal Handling, Arcana, Insight, Medicine, Nature, Perception, Religion, Survival |
| Weapons | Simple |
| Tools | Herbalism Kit (Набор травника) |
| Armor Training | Light, Shields |
| Starting Equipment | (A) Leather Armor, Shield, Sickle, Druidic Focus (Quarterstaff), Explorer's Pack, Herbalism Kit, 9 gp; или (B) 50 gp |

> В 2024 **запрет на металлические доспехи снят** из правил (в SRD 5.2.1 его нет).

### 6.2 Таблица уровней

| Ур. | PB | Умения | Wild Shape | Cantrips | Prepared |
|---|---|---|---|---|---|
| 1 | +2 | Spellcasting, Druidic, Primal Order | — | 2 | 4 |
| 2 | +2 | Wild Shape, Wild Companion | 2 | 2 | 5 |
| 3 | +2 | Druid Subclass | 2 | 2 | 6 |
| 4 | +2 | Ability Score Improvement | 2 | 3 | 7 |
| 5 | +3 | Wild Resurgence | 2 | 3 | 9 |
| 6 | +3 | Subclass feature | 3 | 3 | 10 |
| 7 | +3 | Elemental Fury | 3 | 3 | 11 |
| 8 | +3 | Ability Score Improvement | 3 | 3 | 12 |
| 9 | +4 | — | 3 | 3 | 14 |
| 10 | +4 | Subclass feature | 3 | 4 | 15 |
| 11 | +4 | — | 3 | 4 | 16 |
| 12 | +4 | Ability Score Improvement | 3 | 4 | 16 |
| 13 | +5 | — | 3 | 4 | 17 |
| 14 | +5 | Subclass feature | 3 | 4 | 17 |
| 15 | +5 | Improved Elemental Fury | 3 | 4 | 18 |
| 16 | +5 | Ability Score Improvement | 3 | 4 | 18 |
| 17 | +6 | — | 4 | 4 | 19 |
| 18 | +6 | Beast Spells | 4 | 4 | 20 |
| 19 | +6 | Epic Boon | 4 | 4 | 21 |
| 20 | +6 | Archdruid | 4 | 4 | 22 |

Слоты — таблица полного заклинателя (§2.1).

### 6.3 Умения

- **L1 Spellcasting** — Wis; фокус — Druidic Focus; 2 заговора (рек. Druidcraft, Produce Flame), +1 на 4 и 10;
  весь список подготовленных меняется после Long Rest. Стартовые рек.: Animal Friendship, Cure Wounds, Faerie Fire,
  Thunderwave.
- **L1 Druidic (Друидический язык)** — тайный язык; *Speak with Animals* всегда подготовлено; скрытые послания
  (чужие замечают DC 15 Intelligence (Investigation), но не прочтут без магии).
- **L1 Primal Order (Первородный орден)** — выбор: *Magician (Чародей природы)* — +1 заговор и бонус мод. Wis (мин. +1)
  к Intelligence (Arcana/Nature); *Warden (Страж)* — Martial weapons + Medium armor.
- **L2 Wild Shape (Дикий облик)** — **Bonus Action**: превращение в известную форму Beast. Длительность —
  **½ уровня друида в часах**, либо до повторного Wild Shape, Incapacitated, смерти; выйти досрочно — Bonus Action.
  Использования: 2 (3 с 6, 4 с 17), **1 на Short Rest, все на Long Rest**.
  Известные формы:

  | Ур. друида | Известных форм | Max CR | Fly Speed |
  |---|---|---|---|
  | 2 | 4 | 1/4 | нет |
  | 4 | 6 | 1/2 | нет |
  | 8 | 8 | 1 | да |

  Рекомендуемые формы: Rat, Riding Horse, Spider, Wolf. После Long Rest можно заменить 1 форму.
  **Правила в облике:** Temp HP = уровень друида при превращении; статистика заменяется блоком зверя, но
  **сохраняются**: тип существа, **хиты и кости хитов** (в 2024 нет отдельного пула хитов зверя!), Int/Wis/Cha,
  классовые умения, языки, фиты, владения навыками и спасбросками (со своим PB; если в блоке модификатор выше —
  берётся он). **Нельзя колдовать** (до 18 ур.), но концентрация не прерывается. Снаряжение: падает, сливается
  (не работает) или носится (если форма позволяет).
- **L2 Wild Companion (Дикий спутник)** — Magic action: потратив ячейку или использование Wild Shape, сотворить
  *Find Familiar* без материальных компонентов; фамильяр — Fey, исчезает после Long Rest.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Dimensional Travel).
- **L5 Wild Resurgence (Дикое возрождение)** — 1/ход: если нет Wild Shape — потратить ячейку (без действия) и получить
  1 использование; и наоборот: потратить Wild Shape → ячейка 1 круга (1/Long Rest).
- **L7 Elemental Fury (Ярость стихий)** — выбор: *Potent Spellcasting* — +мод. Wis к урону друидских заговоров;
  *Primal Strike (Первобытный удар)* — 1/ход при попадании оружием или атакой зверя в Wild Shape +1d8 Cold, Fire,
  Lightning или Thunder (выбор при попадании).
- **L15 Improved Elemental Fury** — Potent Spellcasting: дальность друидских заговоров с range ≥ 10 фт +300 фт;
  Primal Strike: 2d8.
- **L18 Beast Spells (Заклинания зверя)** — в Wild Shape можно колдовать, кроме заклинаний с ценным или расходуемым
  материальным компонентом.
- **L20 Archdruid (Архидруид)** — *Evergreen Wild Shape*: при броске Initiative без использований Wild Shape —
  +1 использование; *Nature Magician*: 1/Long Rest конвертировать N использований Wild Shape в одну ячейку круга 2N
  (без действия); *Longevity*: стареете в 10 раз медленнее.

### 6.4 Подкласс SRD: Circle of the Land (Круг земли)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Circle of the Land Spells | После каждого Long Rest выбор типа земли; заклинания своего уровня и ниже всегда подготовлены (таблица ниже). |
| 3 | Land's Aid (Помощь земли) | Magic action + 1 Wild Shape: Sphere радиусом 10 фт в точке в 60 фт; существа на выбор — спасбросок Con против DC заклинаний, 2d6 Necrotic (успех — половина); одно существо на выбор в зоне лечит 2d6. 3d6 на 10 ур., 4d6 на 14. |
| 6 | Natural Recovery (Естественное восстановление) | 1/Long Rest: сотворить одно заклинание 1+ круга из Circle Spells без ячейки. И 1/Long Rest после Short Rest: восстановить ячейки суммарным кругом ≤ ½ уровня друида (вверх), ни одной 6+ круга. |
| 10 | Nature's Ward (Защита природы) | Immunity к Poisoned; Resistance по текущей земле: Arid — Fire, Polar — Cold, Temperate — Lightning, Tropical — Poison. |
| 14 | Nature's Sanctuary (Святилище природы) | Magic action + 1 Wild Shape: Cube 15 фт на земле в 120 фт на 1 минуту; вы и союзники в нём — Half Cover, союзники получают вашу Resistance от Nature's Ward. Bonus Action — передвинуть куб до 60 фт. |

**Circle Spells:**

| Ур. друида | Arid (Засушливая) | Polar (Полярная) | Temperate (Умеренная) | Tropical (Тропическая) |
|---|---|---|---|---|
| 3 | Blur, Burning Hands, Fire Bolt | Fog Cloud, Hold Person, Ray of Frost | Misty Step, Shocking Grasp, Sleep | Acid Splash, Ray of Sickness, Web |
| 5 | Fireball | Sleet Storm | Lightning Bolt | Stinking Cloud |
| 7 | Blight | Ice Storm | Freedom of Movement | Polymorph |
| 9 | Wall of Stone | Cone of Cold | Tree Stride | Insect Plague |

## 7. Fighter (Воин)

*SRD 5.2.1, Classes → Fighter.* Чистый боец: больше всех фитов, атак и мастерства оружия.

### 7.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Strength **или** Dexterity |
| Hit Point Die | d10 |
| Saving Throws | Strength, Constitution |
| Skills | 2 из: Acrobatics, Animal Handling, Athletics, History, Insight, Intimidation, Persuasion, Perception, Survival |
| Weapons | Simple и Martial |
| Armor Training | Light, Medium, Heavy, Shields |
| Starting Equipment | (A) Chain Mail, Greatsword, Flail, 8 Javelins, Dungeoneer's Pack, 4 gp; (B) Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Dungeoneer's Pack, 11 gp; или (C) 155 gp |

### 7.2 Таблица уровней

| Ур. | PB | Умения | Second Wind | Weapon Mastery |
|---|---|---|---|---|
| 1 | +2 | Fighting Style, Second Wind, Weapon Mastery | 2 | 3 |
| 2 | +2 | Action Surge (1 исп.), Tactical Mind | 2 | 3 |
| 3 | +2 | Fighter Subclass | 2 | 3 |
| 4 | +2 | Ability Score Improvement | 3 | 4 |
| 5 | +3 | Extra Attack, Tactical Shift | 3 | 4 |
| 6 | +3 | Ability Score Improvement | 3 | 4 |
| 7 | +3 | Subclass feature | 3 | 4 |
| 8 | +3 | Ability Score Improvement | 3 | 4 |
| 9 | +4 | Indomitable (1 исп.), Tactical Master | 3 | 4 |
| 10 | +4 | Subclass feature | 4 | 5 |
| 11 | +4 | Two Extra Attacks | 4 | 5 |
| 12 | +4 | Ability Score Improvement | 4 | 5 |
| 13 | +5 | Indomitable (2 исп.), Studied Attacks | 4 | 5 |
| 14 | +5 | Ability Score Improvement | 4 | 5 |
| 15 | +5 | Subclass feature | 4 | 5 |
| 16 | +5 | Ability Score Improvement | 4 | 6 |
| 17 | +6 | Action Surge (2 исп.), Indomitable (3 исп.) | 4 | 6 |
| 18 | +6 | Subclass feature | 4 | 6 |
| 19 | +6 | Epic Boon | 4 | 6 |
| 20 | +6 | Three Extra Attacks | 4 | 6 |

### 7.3 Умения

- **L1 Fighting Style (Боевой стиль)** — фит категории Fighting Style (рек. Defense); при каждом новом уровне воина
  можно заменить его другим Fighting Style-фитом.
- **L1 Second Wind (Второе дыхание)** — Bonus Action: лечение 1d10 + уровень воина. Использования по таблице
  (2/3/4), **1 на Short Rest, все на Long Rest**.
- **L1 Weapon Mastery** — 3 вида Simple/Martial оружия (включая дальнобойное); замена 1 вида после Long Rest.
- **L2 Action Surge (Всплеск действий)** — в свой ход +1 действие (**кроме Magic action**). 1/Short или Long Rest;
  с 17 ур. — 2 раза между отдыхами, но не более 1 раза за ход.
- **L2 Tactical Mind (Тактический ум)** — при **проваленной проверке характеристики** потратить Second Wind:
  +1d10 к проверке; если всё равно провал — использование не тратится.
- **L4/6/8/12/14/16 ASI**, **L19 Epic Boon** (рек. Boon of Combat Prowess).
- **L5 Extra Attack** — 2 атаки за действие Attack.
- **L5 Tactical Shift (Тактический сдвиг)** — при Second Wind (Bonus Action) можно пройти ½ Speed без провоцирования
  Opportunity Attacks.
- **L9 Indomitable (Несгибаемость)** — переброс проваленного спасброска с бонусом = уровень воина (обязаны принять).
  1 / 2 (13 ур.) / 3 (17 ур.) раза за Long Rest.
- **L9 Tactical Master (Тактический мастер)** — атакуя оружием, чьё мастерство вам доступно, можно заменить его
  свойство на **Push, Sap или Slow** для этой атаки.
- **L11 Two Extra Attacks** — 3 атаки за действие Attack.
- **L13 Studied Attacks (Изученные атаки)** — после промаха по существу — Advantage на следующую атаку по нему до
  конца вашего следующего хода.
- **L20 Three Extra Attacks** — 4 атаки за действие Attack.

### 7.4 Подкласс SRD: Champion (Чемпион)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Improved Critical (Улучшенный критический удар) | Крит на 19–20 для атак оружием и Unarmed Strike. |
| 3 | Remarkable Athlete (Выдающийся атлет) | Advantage на Initiative и Strength (Athletics); сразу после крита — ½ Speed без провоцирования. |
| 7 | Additional Fighting Style | Ещё один Fighting Style-фит. |
| 10 | Heroic Warrior (Героический воин) | В бою: если начинаете ход без Heroic Inspiration — получаете её. |
| 15 | Superior Critical (Превосходный критический удар) | Крит на 18–20. |
| 18 | Survivor (Выживший) | *Defy Death*: Advantage на Death Saving Throws, 18–20 на спасброске от смерти = эффект «20». *Heroic Rally*: в начале хода, если Bloodied и ≥ 1 хит — лечение 5 + Con. |

## 8. Monk (Монах)

*SRD 5.2.1, Classes → Monk.* Безоружный боец на Ловкости и Мудрости; ресурс — Focus Points (в 2014 — Ki).

### 8.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Dexterity **и** Wisdom |
| Hit Point Die | d8 |
| Saving Throws | Strength, Dexterity |
| Skills | 2 из: Acrobatics, Athletics, History, Insight, Religion, Stealth |
| Weapons | Simple и Martial с свойством **Light** |
| Tools | 1 вид Artisan's Tools или Musical Instrument |
| Armor Training | нет |
| Starting Equipment | (A) Spear, 5 Daggers, выбранный инструмент, Explorer's Pack, 11 gp; или (B) 50 gp |

### 8.2 Таблица уровней

| Ур. | PB | Умения | Martial Arts | Focus Points | Unarmored Movement |
|---|---|---|---|---|---|
| 1 | +2 | Martial Arts, Unarmored Defense | 1d6 | — | — |
| 2 | +2 | Monk's Focus, Unarmored Movement, Uncanny Metabolism | 1d6 | 2 | +10 фт |
| 3 | +2 | Deflect Attacks, Monk Subclass | 1d6 | 3 | +10 фт |
| 4 | +2 | Ability Score Improvement, Slow Fall | 1d6 | 4 | +10 фт |
| 5 | +3 | Extra Attack, Stunning Strike | 1d8 | 5 | +10 фт |
| 6 | +3 | Empowered Strikes, Subclass feature | 1d8 | 6 | +15 фт |
| 7 | +3 | Evasion | 1d8 | 7 | +15 фт |
| 8 | +3 | Ability Score Improvement | 1d8 | 8 | +15 фт |
| 9 | +4 | Acrobatic Movement | 1d8 | 9 | +15 фт |
| 10 | +4 | Heightened Focus, Self-Restoration | 1d8 | 10 | +20 фт |
| 11 | +4 | Subclass feature | 1d10 | 11 | +20 фт |
| 12 | +4 | Ability Score Improvement | 1d10 | 12 | +20 фт |
| 13 | +5 | Deflect Energy | 1d10 | 13 | +20 фт |
| 14 | +5 | Disciplined Survivor | 1d10 | 14 | +25 фт |
| 15 | +5 | Perfect Focus | 1d10 | 15 | +25 фт |
| 16 | +5 | Ability Score Improvement | 1d10 | 16 | +25 фт |
| 17 | +6 | Subclass feature | 1d12 | 17 | +25 фт |
| 18 | +6 | Superior Defense | 1d12 | 18 | +30 фт |
| 19 | +6 | Epic Boon | 1d12 | 19 | +30 фт |
| 20 | +6 | Body and Mind | 1d12 | 20 | +30 фт |

Focus Points = уровень монаха (с 2 ур.).

### 8.3 Умения

- **L1 Martial Arts (Боевые искусства)** — **Monk weapons** = Simple Melee + Martial Melee со свойством Light. Пока вы
  без доспехов и щита, безоружны или только с Monk weapons: *Bonus Unarmed Strike* (Bonus Action — Unarmed Strike);
  *Martial Arts Die* вместо обычного урона Unarmed Strike/Monk weapons (1d6 → 1d8 (5) → 1d10 (11) → 1d12 (17));
  *Dexterous Attacks* — Dex вместо Str для атаки и урона, а также для DC Grapple/Shove от Unarmed Strike.
- **L1 Unarmored Defense** — без доспеха и щита КД = 10 + Dex + Wis.
- **L2 Monk's Focus (Сосредоточенность монаха)** — Focus Points, **все восстанавливаются на Short/Long Rest**.
  DC умений = 8 + Wis + PB. Базовые опции:
  *Flurry of Blows (Шквал ударов)* — 1 FP: два Unarmed Strike бонусным действием;
  *Patient Defense (Терпеливая оборона)* — бесплатно: Disengage бонусным действием; за 1 FP — Disengage **и** Dodge
  бонусным действием;
  *Step of the Wind (Поступь ветра)* — бесплатно: Dash бонусным действием; за 1 FP — Disengage **и** Dash
  бонусным действием, дальность прыжка ×2 на ход.
- **L2 Unarmored Movement (Движение без доспехов)** — +Speed по таблице без доспеха и щита.
- **L2 Uncanny Metabolism (Необычайный метаболизм)** — при броске Initiative: восстановить все FP и лечение
  = уровень монаха + бросок Martial Arts die. 1/Long Rest.
- **L3 Deflect Attacks (Отражение атак)** — Reaction при попадании атакой с уроном Bludgeoning/Piercing/Slashing:
  снизить урон на 1d10 + Dex + уровень монаха. Если урон снижен до 0 — за 1 FP перенаправить: существо в 5 фт
  (для рукопашной) или в 60 фт без полного укрытия (для дальней) — спасбросок Dex, провал → 2 × Martial Arts die
  + Dex урона того же типа.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Irresistible Offense).
- **L4 Slow Fall (Медленное падение)** — Reaction: снизить урон от падения на 5 × уровень монаха.
- **L5 Extra Attack**.
- **L5 Stunning Strike (Ошеломляющий удар)** — 1/ход при попадании Monk weapon или Unarmed Strike, 1 FP: спасбросок
  Con; провал → **Stunned до начала вашего следующего хода**; успех → Speed цели вдвое меньше и следующая атака по
  ней с Advantage (до начала вашего хода). (В 2014 — без эффекта при успехе и ограничения 1/ход.)
- **L6 Empowered Strikes (Усиленные удары)** — урон Unarmed Strike может быть Force вместо обычного.
- **L7 Evasion (Увёртливость)** — спасбросок Dex «на половину урона»: успех → 0, провал → половина. Не работает при
  Incapacitated.
- **L9 Acrobatic Movement (Акробатическое движение)** — без доспеха/щита: движение по вертикальным поверхностям и
  жидкостям в свой ход.
- **L10 Heightened Focus (Обострённая сосредоточенность)** — Flurry of Blows: 3 удара вместо 2; Patient Defense за
  FP: + Temp HP = 2 броска Martial Arts die; Step of the Wind за FP: взять с собой согласное существо Large или
  меньше в 5 фт (его движение не провоцирует).
- **L10 Self-Restoration (Самовосстановление)** — в конце каждого своего хода снять с себя одно: Charmed,
  Frightened или Poisoned; голод/жажда не дают Exhaustion.
- **L13 Deflect Energy (Отражение энергии)** — Deflect Attacks работает против любого типа урона.
- **L14 Disciplined Survivor (Дисциплинированный выживший)** — владение **всеми** спасбросками; при провале
  спасброска 1 FP — переброс (обязаны принять).
- **L15 Perfect Focus (Совершенная сосредоточенность)** — при броске Initiative без Uncanny Metabolism
  восстанавливаете FP до 4, если ≤ 3.
- **L18 Superior Defense (Превосходная защита)** — в начале хода 3 FP: на 1 минуту (или до Incapacitated)
  Resistance ко всему урону, кроме Force.
- **L20 Body and Mind (Тело и разум)** — Dexterity и Wisdom +4, максимум 25.

### 8.4 Подкласс SRD: Warrior of the Open Hand (Воин открытой ладони)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Open Hand Technique (Техника открытой ладони) | При попадании атакой из Flurry of Blows — один эффект: *Addle* — цель не может делать Opportunity Attacks до начала своего хода; *Push* — спасбросок Str или толчок до 15 фт; *Topple* — спасбросок Dex или Prone. |
| 6 | Wholeness of Body (Целостность тела) | Bonus Action: лечение = бросок Martial Arts die + Wis (мин. 1). Использований = мод. Wis (мин. 1), восстановление на Long Rest. |
| 11 | Fleet Step (Быстрый шаг) | После любого Bonus Action (кроме Step of the Wind) можно сразу использовать Step of the Wind. |
| 17 | Quivering Palm (Дрожащая ладонь) | При попадании Unarmed Strike, 4 FP: вибрации на (уровень монаха) дней. Закончить — действием или заменив одну атаку действия Attack; цель — спасбросок Con, 10d12 Force (успех — половина). Только одна цель одновременно; можно прекратить безвредно. |

## 9. Paladin (Паладин)

*SRD 5.2.1, Classes → Paladin.* Полузаклинатель-воин на Силе и Харизме; ауры, Lay on Hands, Divine Smite.

### 9.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Strength **и** Charisma |
| Hit Point Die | d10 |
| Saving Throws | Wisdom, Charisma |
| Skills | 2 из: Athletics, Insight, Intimidation, Medicine, Persuasion, Religion |
| Weapons | Simple и Martial |
| Armor Training | Light, Medium, Heavy, Shields |
| Starting Equipment | (A) Chain Mail, Shield, Longsword, 6 Javelins, Holy Symbol, Priest's Pack, 9 gp; или (B) 150 gp |

### 9.2 Таблица уровней

| Ур. | PB | Умения | Channel Divinity | Prepared | Слоты 1–5 |
|---|---|---|---|---|---|
| 1 | +2 | Lay On Hands, Spellcasting, Weapon Mastery | — | 2 | 2 |
| 2 | +2 | Fighting Style, Paladin's Smite | — | 3 | 2 |
| 3 | +2 | Channel Divinity, Paladin Subclass | 2 | 4 | 3 |
| 4 | +2 | Ability Score Improvement | 2 | 5 | 3 |
| 5 | +3 | Extra Attack, Faithful Steed | 2 | 6 | 4/2 |
| 6 | +3 | Aura of Protection | 2 | 6 | 4/2 |
| 7 | +3 | Subclass feature | 2 | 7 | 4/3 |
| 8 | +3 | Ability Score Improvement | 2 | 7 | 4/3 |
| 9 | +4 | Abjure Foes | 2 | 9 | 4/3/2 |
| 10 | +4 | Aura of Courage | 2 | 9 | 4/3/2 |
| 11 | +4 | Radiant Strikes | 3 | 10 | 4/3/3 |
| 12 | +4 | Ability Score Improvement | 3 | 10 | 4/3/3 |
| 13 | +5 | — | 3 | 11 | 4/3/3/1 |
| 14 | +5 | Restoring Touch | 3 | 11 | 4/3/3/1 |
| 15 | +5 | Subclass feature | 3 | 12 | 4/3/3/2 |
| 16 | +5 | Ability Score Improvement | 3 | 12 | 4/3/3/2 |
| 17 | +6 | — | 3 | 14 | 4/3/3/3/1 |
| 18 | +6 | Aura Expansion | 3 | 14 | 4/3/3/3/1 |
| 19 | +6 | Epic Boon | 3 | 15 | 4/3/3/3/2 |
| 20 | +6 | Subclass feature | 3 | 15 | 4/3/3/3/2 |

У паладина **нет заговоров** (кроме опции Blessed Warrior). Слоты — таблица полузаклинателя (§2.2).

### 9.3 Умения

- **L1 Lay On Hands (Наложение рук)** — пул лечения = 5 × уровень паладина, восстанавливается на **Long Rest**.
  **Bonus Action**, касание (можно себя): восстановить любое количество хитов из пула; 5 очков пула — снять Poisoned
  (без лечения).
- **L1 Spellcasting** — Cha; фокус — Holy Symbol; старт 2 заклинания 1 круга (рек. Heroism, Searing Smite);
  после Long Rest можно заменить **одно** подготовленное заклинание.
- **L1 Weapon Mastery** — 2 вида оружия, которым владеете; после Long Rest можно сменить **оба**.
- **L2 Fighting Style** — Fighting Style-фит **или** опция *Blessed Warrior (Благословенный воин)*: 2 заговора
  жреца (рек. Guidance, Sacred Flame), считаются паладинскими, характеристика Cha; заменить 1 при повышении уровня.
- **L2 Paladin's Smite (Кара паладина)** — *Divine Smite* всегда подготовлено; 1 раз за Long Rest можно сотворить его
  без ячейки. (В 2024 Divine Smite — **заклинание** 1 круга, Bonus Action после попадания, а не умение класса.)
- **L3 Channel Divinity** — 2 использования (3 с 11 ур.), 1 на Short Rest, все на Long Rest; DC = DC заклинаний.
  Базовый эффект *Divine Sense (Божественное чувство)* — Bonus Action: 10 минут (или до Incapacitated) знаете
  местоположение и тип Celestial, Fiend, Undead в 60 фт, а также освящённые/осквернённые места (как *Hallow*).
- **L3 Subclass** — Oath of Devotion.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Truesight).
- **L5 Extra Attack**.
- **L5 Faithful Steed (Верный скакун)** — *Find Steed* всегда подготовлено; 1/Long Rest без ячейки.
- **L6 Aura of Protection (Аура защиты)** — Emanation 10 фт (30 фт с 18 ур.); вы и союзники в ней +мод. Cha
  (мин. +1) к спасброскам. Неактивна при Incapacitated. Несколько аур паладинов не складываются — существо выбирает одну.
- **L9 Abjure Foes (Отречение врагов)** — Magic action + 1 Channel Divinity: (мод. Cha, мин. 1) существ в 60 фт —
  спасбросок Wis, провал → Frightened на 1 минуту или до получения урона; в свой ход цель может **только одно** из:
  переместиться, действие, бонусное действие.
- **L10 Aura of Courage (Аура отваги)** — в ауре вы и союзники имеют Immunity к Frightened.
- **L11 Radiant Strikes (Сияющие удары)** — каждое попадание рукопашным оружием или Unarmed Strike: +1d8 Radiant.
- **L14 Restoring Touch (Восстанавливающее касание)** — при Lay On Hands за 5 очков пула за каждое состояние снять
  Blinded, Charmed, Deafened, Frightened, Paralyzed или Stunned.
- **L18 Aura Expansion (Расширение ауры)** — аура 30 фт.
- **Breaking Your Oath** — нарушение клятвы решается с ведущим (смена подкласса/класса); механики нет.

### 9.4 Подкласс SRD: Oath of Devotion (Клятва преданности)

Догматы: держать слово; защищать слабых и не бояться действовать; подавать пример честными поступками.

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Oath of Devotion Spells | Всегда подготовлены: 3 — Protection from Evil and Good, Shield of Faith; 5 — Aid, Zone of Truth; 9 — Beacon of Hope, Dispel Magic; 13 — Freedom of Movement, Guardian of Faith; 17 — Commune, Flame Strike. |
| 3 | Sacred Weapon (Священное оружие) | При действии Attack, 1 Channel Divinity: рукопашное оружие в руке на 10 минут получает +мод. Cha (мин. +1) к атаке, урон обычного типа или Radiant; свет Bright 20 фт + Dim 20 фт. Заканчивается, если не несёте оружие. |
| 7 | Aura of Devotion (Аура преданности) | В Aura of Protection вы и союзники имеют Immunity к Charmed. |
| 15 | Smite of Protection (Кара защиты) | Когда сотворяете Divine Smite — вы и союзники в ауре получают Half Cover до начала вашего следующего хода. |
| 20 | Holy Nimbus (Святой нимб) | Bonus Action, 10 минут: *Holy Ward* — Advantage на спасброски, вызванные Fiend или Undead; *Radiant Damage* — враг, начинающий ход в ауре, получает Radiant = Cha + PB; *Sunlight* — аура заполнена Bright Light (солнечный свет). 1/Long Rest или восстановить за ячейку 5 круга. |

## 10. Ranger (Следопыт)

*SRD 5.2.1, Classes → Ranger.* Полузаклинатель на Ловкости и Мудрости; ядро класса — *Hunter's Mark*.

### 10.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Dexterity **и** Wisdom |
| Hit Point Die | d10 |
| Saving Throws | Strength, Dexterity |
| Skills | **3** из: Animal Handling, Athletics, Insight, Investigation, Nature, Perception, Stealth, Survival |
| Weapons | Simple и Martial |
| Armor Training | Light, Medium, Shields |
| Starting Equipment | (A) Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Druidic Focus (sprig of mistletoe), Explorer's Pack, 7 gp; или (B) 150 gp |

### 10.2 Таблица уровней

| Ур. | PB | Умения | Favored Enemy | Prepared | Слоты 1–5 |
|---|---|---|---|---|---|
| 1 | +2 | Spellcasting, Favored Enemy, Weapon Mastery | 2 | 2 | 2 |
| 2 | +2 | Deft Explorer, Fighting Style | 2 | 3 | 2 |
| 3 | +2 | Ranger Subclass | 2 | 4 | 3 |
| 4 | +2 | Ability Score Improvement | 2 | 5 | 3 |
| 5 | +3 | Extra Attack | 3 | 6 | 4/2 |
| 6 | +3 | Roving | 3 | 6 | 4/2 |
| 7 | +3 | Subclass feature | 3 | 7 | 4/3 |
| 8 | +3 | Ability Score Improvement | 3 | 7 | 4/3 |
| 9 | +4 | Expertise | 4 | 9 | 4/3/2 |
| 10 | +4 | Tireless | 4 | 9 | 4/3/2 |
| 11 | +4 | Subclass feature | 4 | 10 | 4/3/3 |
| 12 | +4 | Ability Score Improvement | 4 | 10 | 4/3/3 |
| 13 | +5 | Relentless Hunter | 5 | 11 | 4/3/3/1 |
| 14 | +5 | Nature's Veil | 5 | 11 | 4/3/3/1 |
| 15 | +5 | Subclass feature | 5 | 12 | 4/3/3/2 |
| 16 | +5 | Ability Score Improvement | 5 | 12 | 4/3/3/2 |
| 17 | +6 | Precise Hunter | 6 | 14 | 4/3/3/3/1 |
| 18 | +6 | Feral Senses | 6 | 14 | 4/3/3/3/1 |
| 19 | +6 | Epic Boon | 6 | 15 | 4/3/3/3/2 |
| 20 | +6 | Foe Slayer | 6 | 15 | 4/3/3/3/2 |

Заговоров нет (кроме опции Druidic Warrior). Слоты — таблица полузаклинателя (§2.2), Prepared — как у паладина.

### 10.3 Умения

- **L1 Spellcasting** — Wis; фокус — Druidic Focus; старт 2 заклинания (рек. Cure Wounds, Ensnaring Strike); после
  Long Rest можно заменить **одно** подготовленное.
- **L1 Favored Enemy (Избранный враг)** — *Hunter's Mark* всегда подготовлено; N раз без ячейки (колонка Favored Enemy:
  2/3/4/5/6), все использования восстанавливаются на **Long Rest**. (2014-версия с выбором типа врага удалена.)
- **L1 Weapon Mastery** — 2 вида оружия; после Long Rest можно сменить оба.
- **L2 Deft Explorer (Ловкий исследователь)** — Expertise в 1 навыке; +2 языка.
- **L2 Fighting Style** — Fighting Style-фит **или** *Druidic Warrior (Друидический воин)*: 2 заговора друида
  (рек. Guidance, Starry Wisp), характеристика Wis; заменить 1 при повышении уровня.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Dimensional Travel).
- **L5 Extra Attack**.
- **L6 Roving (Странствие)** — +10 фт Speed без Heavy armor; Climb Speed и Swim Speed = Speed.
- **L9 Expertise** — Expertise ещё в 2 навыках.
- **L10 Tireless (Неутомимость)** — Magic action: Temp HP = 1d8 + Wis (мин. 1), использований = мод. Wis (мин. 1),
  восстановление на Long Rest; после каждого Short Rest Exhaustion −1.
- **L13 Relentless Hunter (Неумолимый охотник)** — урон не прерывает концентрацию на *Hunter's Mark*.
- **L14 Nature's Veil (Покров природы)** — Bonus Action: Invisible до конца следующего хода; использований = мод. Wis
  (мин. 1), восстановление на Long Rest.
- **L17 Precise Hunter (Точный охотник)** — Advantage на атаки по цели вашего *Hunter's Mark*.
- **L18 Feral Senses (Дикие чувства)** — Blindsight 30 фт.
- **L20 Foe Slayer (Убийца врагов)** — кость урона *Hunter's Mark* — d10 вместо d6.

### 10.4 Подкласс SRD: Hunter (Охотник)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Hunter's Lore (Знания охотника) | Пока цель помечена *Hunter's Mark* — знаете её Immunities, Resistances, Vulnerabilities. |
| 3 | Hunter's Prey (Добыча охотника) | Выбор (менять после Short/Long Rest): *Colossus Slayer* — 1/ход +1d8 урона оружием по цели, у которой не полные хиты; *Horde Breaker* — 1/ход дополнительная атака тем же оружием по другому существу в 5 фт от исходной цели (в досягаемости, ещё не атакованному в этот ход). |
| 7 | Defensive Tactics (Защитная тактика) | Выбор (менять после Short/Long Rest): *Escape the Horde* — Opportunity Attacks по вам с Disadvantage; *Multiattack Defense* — существо, попавшее по вам, имеет Disadvantage на остальные атаки по вам в этот ход. |
| 11 | Superior Hunter's Prey (Улучшенная добыча охотника) | 1/ход, нанося урон цели *Hunter's Mark*, можно нанести доп. урон метки другому видимому существу в 30 фт от первой. |
| 15 | Superior Hunter's Defense (Улучшенная защита охотника) | Reaction при получении урона: Resistance к этому урону и урону того же типа до конца текущего хода. |

## 11. Rogue (Плут)

*SRD 5.2.1, Classes → Rogue.* Ловкий специалист: Sneak Attack, Expertise, Cunning Strike.

### 11.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Dexterity |
| Hit Point Die | d8 |
| Saving Throws | Dexterity, Intelligence |
| Skills | **4** из: Acrobatics, Athletics, Deception, Insight, Intimidation, Investigation, Perception, Persuasion, Sleight of Hand, Stealth |
| Weapons | Simple и Martial со свойством **Finesse или Light** |
| Tools | Thieves' Tools (Воровские инструменты) |
| Armor Training | Light |
| Starting Equipment | (A) Leather Armor, 2 Daggers, Shortsword, Shortbow, 20 Arrows, Quiver, Thieves' Tools, Burglar's Pack, 8 gp; или (B) 100 gp |

### 11.2 Таблица уровней

| Ур. | PB | Умения | Sneak Attack |
|---|---|---|---|
| 1 | +2 | Expertise, Sneak Attack, Thieves' Cant, Weapon Mastery | 1d6 |
| 2 | +2 | Cunning Action | 1d6 |
| 3 | +2 | Rogue Subclass, Steady Aim | 2d6 |
| 4 | +2 | Ability Score Improvement | 2d6 |
| 5 | +3 | Cunning Strike, Uncanny Dodge | 3d6 |
| 6 | +3 | Expertise | 3d6 |
| 7 | +3 | Evasion, Reliable Talent | 4d6 |
| 8 | +3 | Ability Score Improvement | 4d6 |
| 9 | +4 | Subclass feature | 5d6 |
| 10 | +4 | Ability Score Improvement | 5d6 |
| 11 | +4 | Improved Cunning Strike | 6d6 |
| 12 | +4 | Ability Score Improvement | 6d6 |
| 13 | +5 | Subclass feature | 7d6 |
| 14 | +5 | Devious Strikes | 7d6 |
| 15 | +5 | Slippery Mind | 8d6 |
| 16 | +5 | Ability Score Improvement | 8d6 |
| 17 | +6 | Subclass feature | 9d6 |
| 18 | +6 | Elusive | 9d6 |
| 19 | +6 | Epic Boon | 10d6 |
| 20 | +6 | Stroke of Luck | 10d6 |

Формула: `sneakDice = ceil(rogueLevel / 2)` d6.

### 11.3 Умения

- **L1 Expertise** — Expertise в 2 навыках (рек. Sleight of Hand, Stealth); ещё 2 на 6 ур.
- **L1 Sneak Attack (Скрытая атака)** — **1/ход**, при попадании атакой оружием **Finesse или Ranged**: +Sneak Attack
  урона того же типа, если у вас Advantage, **или** если в 5 фт от цели есть союзник без Incapacitated и у вас нет
  Disadvantage.
- **L1 Thieves' Cant (Воровской жаргон)** — язык Thieves' Cant + 1 язык на выбор.
- **L1 Weapon Mastery** — 2 вида оружия; после Long Rest можно сменить оба.
- **L2 Cunning Action (Хитрое действие)** — Bonus Action: Dash, Disengage или Hide.
- **L3 Steady Aim (Твёрдый прицел)** — Bonus Action: Advantage на следующую атаку в этот ход; только если вы не
  двигались в этот ход; после — Speed 0 до конца хода.
- **L4/8/10/12/16 ASI**, **L19 Epic Boon** (рек. Boon of the Night Spirit).
- **L5 Cunning Strike (Хитрый удар)** — нанося Sneak Attack, можно «оплатить» эффект, **убрав кости Sneak Attack до
  броска**. DC = 8 + Dex + PB. Эффекты:
  *Poison* (1d6) — спасбросок Con, провал → Poisoned 1 мин, повтор в конце хода; нужен Poisoner's Kit при себе;
  *Trip* (1d6) — цель Large или меньше: спасбросок Dex или Prone;
  *Withdraw* (1d6) — сразу после атаки ½ Speed без провоцирования.
- **L5 Uncanny Dodge (Невероятное уклонение)** — Reaction: урон от попадания видимого атакующего уменьшается вдвое
  (вниз).
- **L7 Evasion** — как у монаха (успех Dex-спасброска → 0 урона, провал → половина; не при Incapacitated).
- **L7 Reliable Talent (Надёжный талант)** — в проверках с владением навыком или инструментом d20 ≤ 9 считается 10.
- **L11 Improved Cunning Strike** — до **2** эффектов Cunning Strike за Sneak Attack (оплачивая каждый).
- **L14 Devious Strikes (Коварные удары)** — новые эффекты: *Daze* (2d6) — спасбросок Con, иначе в следующий ход
  только одно из: движение, действие, бонусное действие; *Knock Out* (6d6) — спасбросок Con, иначе Unconscious на
  1 мин или до урона, повтор в конце хода; *Obscure* (3d6) — спасбросок Dex, иначе Blinded до конца её следующего хода.
- **L15 Slippery Mind (Скользкий разум)** — владение спасбросками Wis и Cha.
- **L18 Elusive (Неуловимость)** — атаки по вам не могут иметь Advantage, пока вы не Incapacitated.
- **L20 Stroke of Luck (Удача)** — проваленный D20 Test превратить в 20. 1/Short или Long Rest.

### 11.4 Подкласс SRD: Thief (Вор)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Fast Hands (Быстрые руки) | Bonus Action: проверка Dex (Sleight of Hand) — вскрыть замок/обезвредить ловушку Thieves' Tools или обчистить карман; **или** действие Utilize; **или** Magic action для использования магпредмета. |
| 3 | Second-Story Work (Работа на втором этаже) | Climb Speed = Speed; дальность прыжка по Dex вместо Str. |
| 9 | Supreme Sneak (Превосходная скрытность) | Опция Cunning Strike *Stealth Attack* (1d6): если вы Invisible от действия Hide, эта атака не снимает состояние, если вы заканчиваете ход за Three-Quarters или Total Cover. |
| 13 | Use Magic Device (Использование магических устройств) | Настройка (attunement) до **4** предметов; при трате зарядов 1d6: на 6 заряды не тратятся; любые *Spell Scroll* (характеристика Int): заговор/1 круг — надёжно, выше — проверка Int (Arcana) DC 10 + круг, провал → свиток рассыпается. |
| 17 | Thief's Reflexes (Рефлексы вора) | В первом раунде любого боя — **два хода**: на своей инициативе и на инициативе −10. |

## 12. Sorcerer (Чародей)

*SRD 5.2.1, Classes → Sorcerer.* Полный заклинатель на Харизме; Sorcery Points и Metamagic.

### 12.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Charisma |
| Hit Point Die | d6 |
| Saving Throws | Constitution, Charisma |
| Skills | 2 из: Arcana, Deception, Insight, Intimidation, Persuasion, Religion |
| Weapons | Simple |
| Armor Training | нет |
| Starting Equipment | (A) Spear, 2 Daggers, Arcane Focus (crystal), Dungeoneer's Pack, 28 gp; или (B) 50 gp |

### 12.2 Таблица уровней

| Ур. | PB | Умения | Sorcery Points | Cantrips | Prepared |
|---|---|---|---|---|---|
| 1 | +2 | Spellcasting, Innate Sorcery | — | 4 | 2 |
| 2 | +2 | Font of Magic, Metamagic | 2 | 4 | 4 |
| 3 | +2 | Sorcerer Subclass | 3 | 4 | 6 |
| 4 | +2 | Ability Score Improvement | 4 | 5 | 7 |
| 5 | +3 | Sorcerous Restoration | 5 | 5 | 9 |
| 6 | +3 | Subclass feature | 6 | 5 | 10 |
| 7 | +3 | Sorcery Incarnate | 7 | 5 | 11 |
| 8 | +3 | Ability Score Improvement | 8 | 5 | 12 |
| 9 | +4 | — | 9 | 5 | 14 |
| 10 | +4 | Metamagic | 10 | 6 | 15 |
| 11 | +4 | — | 11 | 6 | 16 |
| 12 | +4 | Ability Score Improvement | 12 | 6 | 16 |
| 13 | +5 | — | 13 | 6 | 17 |
| 14 | +5 | Subclass feature | 14 | 6 | 17 |
| 15 | +5 | — | 15 | 6 | 18 |
| 16 | +5 | Ability Score Improvement | 16 | 6 | 18 |
| 17 | +6 | Metamagic | 17 | 6 | 19 |
| 18 | +6 | Subclass feature | 18 | 6 | 20 |
| 19 | +6 | Epic Boon | 19 | 6 | 21 |
| 20 | +6 | Arcane Apotheosis | 20 | 6 | 22 |

Слоты — таблица полного заклинателя (§2.1). Sorcery Points = уровень чародея (с 2 ур.).

### 12.3 Умения

- **L1 Spellcasting** — Cha; фокус — Arcane Focus; 4 заговора (рек. Light, Prestidigitation, Shocking Grasp,
  Sorcerous Burst), +1 на 4 и 10; старт 2 заклинания (рек. Burning Hands, Detect Magic); при повышении уровня
  заменить 1 заговор и 1 заклинание.
- **L1 Innate Sorcery (Врождённое чародейство)** — Bonus Action, 1 минута: DC заклинаний чародея +1 и Advantage на
  атаки заклинаниями чародея. 2 раза за Long Rest.
- **L2 Font of Magic (Источник магии)** — Sorcery Points (максимум = колонка таблицы), все восстанавливаются на
  **Long Rest**. Конверсия: ячейка → очки, равные кругу ячейки (без действия); очки → ячейка (**Bonus Action**),
  созданные ячейки исчезают после Long Rest:

  | Круг ячейки | Стоимость (SP) | Мин. уровень чародея |
  |---|---|---|
  | 1 | 2 | 2 |
  | 2 | 3 | 3 |
  | 3 | 5 | 5 |
  | 4 | 6 | 7 |
  | 5 | 7 | 9 |

- **L2 Metamagic (Метамагия)** — 2 опции (ещё +2 на 10 и +2 на 17 ур. — итого 6); на одно заклинание — одна опция,
  если не сказано иначе; при каждом уровне можно заменить одну опцию.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Dimensional Travel).
- **L5 Sorcerous Restoration (Чародейское восстановление)** — после Short Rest восстановить SP до ½ уровня чародея
  (вниз). 1/Long Rest.
- **L7 Sorcery Incarnate (Воплощённое чародейство)** — если Innate Sorcery кончилось — активировать за 2 SP;
  пока Innate Sorcery активно — до **2** опций Metamagic на заклинание.
- **L20 Arcane Apotheosis (Тайный апофеоз)** — пока активно Innate Sorcery — одна опция Metamagic за ход бесплатно.

### 12.4 Опции Metamagic (Метамагия)

| Опция | SP | Эффект |
|---|---|---|
| Careful Spell (Осторожное заклинание) | 1 | Заклинание со спасброском: до (мод. Cha, мин. 1) существ автоматически преуспевают и не получают урона, если при успехе было бы «половина». |
| Distant Spell (Отдалённое) | 1 | Дальность ≥ 5 фт удваивается; Touch → 30 фт. |
| Empowered Spell (Усиленное) | 1 | Перебросить до (мод. Cha, мин. 1) костей урона; совместимо с другой опцией. |
| Extended Spell (Продлённое) | 1 | Длительность ≥ 1 минуты удваивается (макс. 24 ч); при концентрации — Advantage на спасброски концентрации. |
| Heightened Spell (Повышенное) | 2 | Одна цель получает Disadvantage на спасброски против заклинания. |
| Quickened Spell (Ускоренное) | 2 | Casting time Action → Bonus Action; нельзя, если в этот ход уже сотворено заклинание 1+ круга, и после — нельзя сотворить заклинание 1+ круга в этот ход. |
| Seeking Spell (Ищущее) | 1 | Промах атакой заклинанием → переброс d20; совместимо с другой опцией. |
| Subtle Spell (Неуловимое) | 1 | Без V, S, M компонентов (кроме ценных/расходуемых M). |
| Transmuted Spell (Преобразованное) | 1 | Сменить тип урона между Acid, Cold, Fire, Lightning, Poison, Thunder. |
| Twinned Spell (Сдвоенное) | 1 | Для заклинаний, которые на высшем круге берут доп. цель: эффективный круг +1. (В 2024 — фикс. 1 SP, а не «по кругу».) |

### 12.5 Подкласс SRD: Draconic Sorcery (Драконье чародейство)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Draconic Resilience (Драконья устойчивость) | Максимум хитов +3, затем +1 за каждый уровень чародея; без доспеха КД = 10 + Dex + Cha. |
| 3 | Draconic Spells | Всегда подготовлены: 3 — Alter Self, Chromatic Orb, Command, Dragon's Breath; 5 — Fear, Fly; 7 — Arcane Eye, Charm Monster; 9 — Legend Lore, Summon Dragon. |
| 6 | Elemental Affinity (Стихийное родство) | Выбор: Acid, Cold, Fire, Lightning или Poison — Resistance к нему и +мод. Cha к одному броску урона заклинания этого типа. |
| 14 | Dragon Wings (Драконьи крылья) | Bonus Action: Fly Speed 60 фт на 1 час. 1/Long Rest или восстановить за 3 SP. |
| 18 | Dragon Companion (Драконий спутник) | *Summon Dragon* без M; 1/Long Rest без ячейки; можно сделать без концентрации — тогда длительность 1 минута. |

## 13. Warlock (Колдун)

*SRD 5.2.1, Classes → Warlock.* Заклинатель на Харизме с Pact Magic (короткий отдых) и Eldritch Invocations.

### 13.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Charisma |
| Hit Point Die | d8 |
| Saving Throws | Wisdom, Charisma |
| Skills | 2 из: Arcana, Deception, History, Intimidation, Investigation, Nature, Religion |
| Weapons | Simple |
| Armor Training | Light |
| Starting Equipment | (A) Leather Armor, Sickle, 2 Daggers, Arcane Focus (orb), Book (occult lore), Scholar's Pack, 15 gp; или (B) 100 gp |

### 13.2 Таблица уровней

| Ур. | PB | Умения | Invocations | Cantrips | Prepared | Слоты | Круг слота |
|---|---|---|---|---|---|---|---|
| 1 | +2 | Eldritch Invocations, Pact Magic | 1 | 2 | 2 | 1 | 1 |
| 2 | +2 | Magical Cunning | 3 | 2 | 3 | 2 | 1 |
| 3 | +2 | Warlock Subclass | 3 | 2 | 4 | 2 | 2 |
| 4 | +2 | Ability Score Improvement | 3 | 3 | 5 | 2 | 2 |
| 5 | +3 | — | 5 | 3 | 6 | 2 | 3 |
| 6 | +3 | Subclass feature | 5 | 3 | 7 | 2 | 3 |
| 7 | +3 | — | 6 | 3 | 8 | 2 | 4 |
| 8 | +3 | Ability Score Improvement | 6 | 3 | 9 | 2 | 4 |
| 9 | +4 | Contact Patron | 7 | 3 | 10 | 2 | 5 |
| 10 | +4 | Subclass feature | 7 | 4 | 10 | 2 | 5 |
| 11 | +4 | Mystic Arcanum (6 круг) | 7 | 4 | 11 | 3 | 5 |
| 12 | +4 | Ability Score Improvement | 8 | 4 | 11 | 3 | 5 |
| 13 | +5 | Mystic Arcanum (7 круг) | 8 | 4 | 12 | 3 | 5 |
| 14 | +5 | Subclass feature | 8 | 4 | 12 | 3 | 5 |
| 15 | +5 | Mystic Arcanum (8 круг) | 9 | 4 | 13 | 3 | 5 |
| 16 | +5 | Ability Score Improvement | 9 | 4 | 13 | 3 | 5 |
| 17 | +6 | Mystic Arcanum (9 круг) | 9 | 4 | 14 | 4 | 5 |
| 18 | +6 | — | 10 | 4 | 14 | 4 | 5 |
| 19 | +6 | Epic Boon | 10 | 4 | 15 | 4 | 5 |
| 20 | +6 | Eldritch Master | 10 | 4 | 15 | 4 | 5 |

### 13.3 Умения

- **L1 Eldritch Invocations (Таинственные воззвания)** — число по колонке (1 → 10). Требования (уровень колдуна,
  другие воззвания, наличие подходящего заговора) проверяются при выборе. При каждом уровне можно заменить одно
  воззвание, если оно не является требованием для другого. Одно воззвание нельзя взять дважды, если не помечено
  *Repeatable*. **Pact of the Blade/Chain/Tome** в 2024 — это **воззвания** (не отдельное умение 3 уровня).
- **L1 Pact Magic (Магия договора)** — Cha; фокус — Arcane Focus; 2 заговора (рек. Eldritch Blast,
  Prestidigitation), +1 на 4 и 10; старт 2 заклинания (рек. Charm Person, Hex). Все ячейки одного круга (колонка
  «Круг слота»), **восстанавливаются на Short или Long Rest**; заклинание низкого круга всегда сотворяется кругом
  ячейки. Подготавливать можно заклинания круга ≤ круга ячейки. При повышении уровня — замена 1 заговора и
  1 заклинания.
- **L2 Magical Cunning (Магическая хитрость)** — ритуал 1 минута: восстановить ячейки Pact Magic до ½ максимума
  (вверх). 1/Long Rest.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Fate).
- **L9 Contact Patron (Связь с покровителем)** — *Contact Other Plane* всегда подготовлено; 1/Long Rest без ячейки,
  с автоуспехом спасброска.
- **L11/13/15/17 Mystic Arcanum (Таинственный арканум)** — по одному заклинанию колдуна 6/7/8/9 круга; каждое
  1 раз без ячейки, восстановление на Long Rest; при повышении уровня можно заменить один арканум тем же кругом.
- **L20 Eldritch Master (Мастер таинств)** — Magical Cunning восстанавливает **все** ячейки Pact Magic.

### 13.4 Eldritch Invocations (все варианты SRD 5.2.1)

| Воззвание | Требование | Эффект (кратко) |
|---|---|---|
| Agonizing Blast (Мучительный взрыв) | 2+, урон. заговор | +мод. Cha к урону выбранного заговора. *Repeatable* (разные заговоры). |
| Armor of Shadows (Доспех теней) | — | *Mage Armor* на себя без ячейки. |
| Ascendant Step (Восходящий шаг) | 5+ | *Levitate* на себя без ячейки. |
| Devil's Sight (Дьявольское зрение) | 2+ | Видите нормально в Dim Light и Darkness (вкл. магическую) на 120 фт. |
| Devouring Blade (Пожирающий клинок) | 12+, Thirsting Blade | Extra Attack Thirsting Blade даёт **2** доп. атаки (итого 3). |
| Eldritch Mind (Таинственный разум) | — | Advantage на спасброски Con для концентрации. |
| Eldritch Smite (Таинственная кара) | 5+, Pact of the Blade | 1/ход при попадании оружием договора: потратить ячейку Pact Magic → +1d8 Force + 1d8 за круг ячейки; цель Huge или меньше можно сделать Prone. |
| Eldritch Spear (Таинственное копьё) | 2+, урон. заговор с range ≥ 10 фт | Дальность заговора + 30 × уровень колдуна фт. *Repeatable*. |
| Fiendish Vigor (Дьявольская живучесть) | 2+ | *False Life* на себя без ячейки, Temp HP — максимум кости. |
| Gaze of Two Minds (Взгляд двух разумов) | 5+ | Bonus Action, касание согласного существа: воспринимаете его чувствами до конца след. хода (продление Bonus Action), можно колдовать из его клетки, если в 60 фт. |
| Gift of the Depths (Дар глубин) | 5+ | Дыхание под водой, Swim Speed = Speed; *Water Breathing* 1/Long Rest без ячейки. |
| Gift of the Protectors (Дар защитников) | 9+, Pact of the Tome | Страница в Book of Shadows на (Cha, мин. 1) имён; записанный, упав до 0 хитов (не мгновенная смерть), остаётся с 1 хитом. 1 раз на всех за Long Rest. |
| Investment of the Chain Master (Вложение мастера цепи) | 5+, Pact of the Chain | Фамильяр: Fly или Swim 40 фт; Bonus Action — приказать ему Attack; B/P/S урон → Necrotic или Radiant; использует ваш DC; Reaction — дать ему Resistance к урону. |
| Lessons of the First Ones (Уроки Первых) | 2+ | Один Origin-фит. *Repeatable* (разные фиты). |
| Lifedrinker (Пьющий жизнь) | 9+, Pact of the Blade | 1/ход при попадании оружием договора +1d6 Necrotic/Psychic/Radiant и можно потратить Hit Die на лечение (бросок + Con, мин. 1). |
| Mask of Many Faces (Маска многих лиц) | 2+ | *Disguise Self* без ячейки. |
| Master of Myriad Forms (Мастер бесчисленных форм) | 5+ | *Alter Self* без ячейки. |
| Misty Visions (Туманные видения) | 2+ | *Silent Image* без ячейки. |
| One with Shadows (Единство с тенями) | 5+ | В Dim Light/Darkness — *Invisibility* на себя без ячейки. |
| Otherworldly Leap (Потусторонний прыжок) | 2+ | *Jump* на себя без ячейки. |
| Pact of the Blade (Договор клинка) | — | Bonus Action: призвать оружие договора (Simple/Martial Melee) или связаться с магическим оружием. Владение, используется как фокус; атака и урон по Cha; урон Necrotic/Psychic/Radiant или обычный. Связь рвётся при повторном использовании, если оружие > 5 фт от вас ≥ 1 минуты, или при смерти. |
| Pact of the Chain (Договор цепи) | — | *Find Familiar* как Magic action без ячейки; особые формы: Imp, Pseudodragon, Quasit, Skeleton, Sphinx of Wonder, Sprite, Venomous Snake. При Attack можно отказаться от одной своей атаки, чтобы фамильяр атаковал Reaction. |
| Pact of the Tome (Договор гримуара) | — | После Short/Long Rest — *Book of Shadows*: 3 заговора + 2 ритуала 1 круга из **любых** списков, подготовлены, пока книга при вас; книга — фокус. |
| Repelling Blast (Отталкивающий взрыв) | 2+, заговор с атакой | При попадании выбранным заговором по Large или меньше — толчок до 10 фт. *Repeatable*. |
| Thirsting Blade (Жаждущий клинок) | 5+, Pact of the Blade | Extra Attack для оружия договора (не суммируется с другими Extra Attack). |
| Visions of Distant Realms (Видения далёких миров) | 9+ | *Arcane Eye* без ячейки. |
| Whispers of the Grave (Шёпот могилы) | 7+ | *Speak with Dead* без ячейки. |
| Witch Sight (Ведьмовское зрение) | 15+ | Truesight 30 фт. |

«Без ячейки» в воззваниях = **неограниченно** (at will), если не указано «1/Long Rest».

### 13.5 Подкласс SRD: Fiend Patron (Покровитель Исчадие)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Dark One's Blessing (Благословение Тёмного) | Когда вы опускаете врага до 0 хитов (или кто-то другой — врага в 10 фт от вас): Temp HP = Cha + уровень колдуна (мин. 1). |
| 3 | Fiend Spells | Всегда подготовлены: 3 — Burning Hands, Command, Scorching Ray, Suggestion; 5 — Fireball, Stinking Cloud; 7 — Fire Shield, Wall of Fire; 9 — Geas, Insect Plague. |
| 6 | Dark One's Own Luck (Удача Тёмного) | +1d10 к своей проверке характеристики или спасброску (после броска, до эффекта). Использований = Cha (мин. 1), не более 1 на бросок; восстановление на Long Rest. |
| 10 | Fiendish Resilience (Дьявольская стойкость) | После Short/Long Rest выбрать тип урона (не Force) — Resistance к нему. |
| 14 | Hurl Through Hell (Бросок сквозь ад) | 1/ход при попадании атакой: спасбросок Cha против DC заклинаний; провал → цель исчезает, получает 8d10 Psychic (если не Fiend), Incapacitated до конца вашего следующего хода, затем возвращается. 1/Long Rest или восстановить за ячейку Pact Magic. |

## 14. Wizard (Волшебник)

*SRD 5.2.1, Classes → Wizard.* Полный заклинатель на Интеллекте, книга заклинаний, самый большой список.

### 14.1 Базовые черты

| Черта | Значение |
|---|---|
| Primary Ability | Intelligence (Интеллект) |
| Hit Point Die | d6 |
| Saving Throws | Intelligence, Wisdom |
| Skills | 2 из: Arcana, History, Insight, Investigation, Medicine, Nature, Religion |
| Weapons | Simple |
| Armor Training | нет |
| Starting Equipment | (A) 2 Daggers, Arcane Focus (Quarterstaff), Robe, Spellbook, Scholar's Pack, 5 gp; или (B) 55 gp |

### 14.2 Таблица уровней

| Ур. | PB | Умения | Cantrips | Prepared |
|---|---|---|---|---|
| 1 | +2 | Spellcasting, Ritual Adept, Arcane Recovery | 3 | 4 |
| 2 | +2 | Scholar | 3 | 5 |
| 3 | +2 | Wizard Subclass | 3 | 6 |
| 4 | +2 | Ability Score Improvement | 4 | 7 |
| 5 | +3 | Memorize Spell | 4 | 9 |
| 6 | +3 | Subclass feature | 4 | 10 |
| 7 | +3 | — | 4 | 11 |
| 8 | +3 | Ability Score Improvement | 4 | 12 |
| 9 | +4 | — | 4 | 14 |
| 10 | +4 | Subclass feature | 5 | 15 |
| 11 | +4 | — | 5 | 16 |
| 12 | +4 | Ability Score Improvement | 5 | 16 |
| 13 | +5 | — | 5 | 17 |
| 14 | +5 | Subclass feature | 5 | **18** |
| 15 | +5 | — | 5 | **19** |
| 16 | +5 | Ability Score Improvement | 5 | **21** |
| 17 | +6 | — | 5 | **22** |
| 18 | +6 | Spell Mastery | 5 | **23** |
| 19 | +6 | Epic Boon | 5 | **24** |
| 20 | +6 | Signature Spells | 5 | **25** |

Слоты — таблица полного заклинателя (§2.1). **Внимание:** колонка Prepared у волшебника с 14 уровня **больше**, чем у
барда/жреца/друида/чародея (18…25 против 17…22).

### 14.3 Умения

- **L1 Spellcasting** — Int; фокус — Arcane Focus или книга; 3 заговора (рек. Light, Mage Hand, Ray of Frost), +1 на
  4 и 10; **заговор можно заменить после каждого Long Rest** (а не при повышении уровня).
  **Spellbook (Книга заклинаний):** Tiny, 3 фунта, 100 страниц; старт — 6 заклинаний 1 круга (рек. Detect Magic,
  Feather Fall, Mage Armor, Magic Missile, Sleep, Thunderwave); **+2 заклинания за каждый уровень** после 1-го
  (круга, для которого есть ячейки). Подготовка — из книги, **весь список меняется после Long Rest**.
  Копирование найденного заклинания: 2 часа и 50 gp за круг; копия своей книги: 1 час и 10 gp за круг.
- **L1 Ritual Adept (Адепт ритуалов)** — любое заклинание с тегом Ritual из книги можно сотворить ритуалом
  **без подготовки** (читая из книги).
- **L1 Arcane Recovery (Магическое восстановление)** — после Short Rest восстановить ячейки суммарным кругом
  ≤ ½ уровня волшебника (вверх), без ячеек 6+ круга. 1/Long Rest.
- **L2 Scholar (Учёный)** — Expertise в одном из навыков с владением: Arcana, History, Investigation, Medicine,
  Nature или Religion.
- **L4/8/12/16 ASI**, **L19 Epic Boon** (рек. Boon of Spell Recall).
- **L5 Memorize Spell (Запоминание заклинания)** — после Short Rest заменить одно подготовленное заклинание 1+ круга
  другим из книги.
- **L18 Spell Mastery (Мастерство заклинаний)** — по одному заклинанию 1 и 2 круга из книги с casting time Action:
  всегда подготовлены, **at will** на минимальном круге; выше — за ячейку. Замена после Long Rest.
- **L20 Signature Spells (Коронные заклинания)** — два заклинания 3 круга: всегда подготовлены, каждое 1 раз на
  3 круге без ячейки, восстановление на **Short или Long Rest**.

### 14.4 Подкласс SRD: Evoker (Воплотитель)

| Ур. | Умение | Механика |
|---|---|---|
| 3 | Evocation Savant (Знаток воплощения) | +2 заклинания школы Evocation (≤ 2 круга) в книгу бесплатно; при каждом новом круге ячеек — +1 Evocation-заклинание бесплатно. |
| 3 | Potent Cantrip (Мощный заговор) | Если заговор промахивается или цель преуспевает в спасброске — она получает половину урона заговора (без доп. эффектов). |
| 6 | Sculpt Spells (Формирование заклинаний) | Evocation-заклинание: выбрать 1 + круг заклинания видимых существ — они автоматически преуспевают в спасброске и не получают урона там, где было бы «половина». |
| 10 | Empowered Evocation (Усиленное воплощение) | +мод. Int к одному броску урона Evocation-заклинания волшебника. |
| 14 | Overchannel (Перегрузка) | Заклинание волшебника 1–5 круга с уроном наносит **максимальный** урон в ход сотворения. Первый раз за Long Rest — без последствий; далее 2d12 Necrotic за круг ячейки (игнорирует Resistance/Immunity), и каждый следующий раз +1d12 за круг. |

## 15. Заметки для реализации (Notes for implementation)

### 15.1 Ресурсы (счётчики) для модели персонажа

Тип восстановления: **SR** — Short Rest (восстанавливает), **SR1** — на Short Rest восстанавливается 1 использование,
**LR** — Long Rest, **Init** — триггер при броске инициативы, **Level** — при повышении уровня.

| Класс | Ресурс | Максимум | Восстановление |
|---|---|---|---|
| Barbarian | Rage uses | таблица (2→6) | SR1, LR (все); L15 Persistent Rage: все при Init (1/LR) |
| Barbarian | Relentless Rage DC | 10, +5 за использование | сброс на SR/LR |
| Barbarian (Berserker) | Intimidating Presence | 1 | LR; или потратить Rage |
| Bard | Bardic Inspiration uses | мод. Cha (мин. 1) | LR; с L5 — SR/LR; + ячейка → 1 исп.; L18 — до 2 при Init |
| Bard | Spell slots | full caster | LR |
| Cleric | Channel Divinity | 2/3/4 | SR1, LR |
| Cleric | Divine Intervention | 1 | LR (после Wish — 2d4 LR) |
| Druid | Wild Shape uses | 2/3/4 | SR1, LR; L5 — ячейка ↔ использование; L20 — +1 при Init, если 0 |
| Druid | Wild Shape known forms | 4/6/8 | замена 1 формы на LR |
| Druid (Land) | Natural Recovery (свободное заклинание; восстановление ячеек) | 1 + 1 | LR |
| Fighter | Second Wind | 2/3/4 | SR1, LR |
| Fighter | Action Surge | 1 (2 с L17) | SR/LR |
| Fighter | Indomitable | 1/2/3 | LR |
| Monk | Focus Points | = уровень | SR/LR; Uncanny Metabolism при Init (1/LR); L15 Perfect Focus — до 4 при Init |
| Monk (Open Hand) | Wholeness of Body | мод. Wis (мин. 1) | LR |
| Monk (Open Hand) | Quivering Palm target | 1 цель | — |
| Paladin | Lay on Hands pool | 5 × уровень | LR |
| Paladin | Channel Divinity | 2/3 | SR1, LR |
| Paladin | Free Divine Smite / Find Steed | 1 / 1 | LR |
| Paladin (Devotion) | Sacred Weapon (через CD), Holy Nimbus | 1 | LR; Nimbus — или ячейка 5 круга |
| Ranger | Favored Enemy (free Hunter's Mark) | 2→6 | LR |
| Ranger | Tireless Temp HP, Nature's Veil | мод. Wis каждое | LR |
| Rogue | Stroke of Luck | 1 | SR/LR |
| Sorcerer | Sorcery Points | = уровень | LR; L5 Sorcerous Restoration — ½ уровня на SR (1/LR) |
| Sorcerer | Innate Sorcery | 2 | LR; L7 — за 2 SP |
| Sorcerer (Draconic) | Dragon Wings, free Summon Dragon | 1 / 1 | LR; крылья — или 3 SP |
| Warlock | Pact slots | 1→4, круг 1→5 | **SR/LR**; Magical Cunning (½, 1/LR; L20 — все) |
| Warlock | Mystic Arcanum 6/7/8/9 | по 1 | LR |
| Warlock | Contact Patron | 1 | LR |
| Warlock (Fiend) | Dark One's Own Luck | мод. Cha | LR |
| Warlock (Fiend) | Hurl Through Hell | 1 | LR; или ячейка Pact |
| Warlock | Invocations с «1/LR» (Gift of the Depths, Gift of the Protectors) | 1 | LR |
| Wizard | Arcane Recovery | 1 | LR (используется после SR) |
| Wizard | Signature Spells | по 1 на каждое из 2 | SR/LR |
| Wizard (Evoker) | Overchannel | счётчик использований → растущий урон | LR сброс |

**Классовые «скаляры», зависящие от уровня** (удобно хранить как таблицы в данных, а не в коде): Rage Damage,
Weapon Mastery count, Bardic Die, Channel Divinity count, Wild Shape count/forms/maxCR, Second Wind count,
Martial Arts die, Focus Points, Unarmored Movement, Lay on Hands pool, Favored Enemy count, Sneak Attack dice,
Sorcery Points, Invocations count, Pact slots/slot level, Cantrips, Prepared Spells, Spell Slots. Все эти колонки
уже есть в машинном виде в `5e-SRD-Levels.json` (поле `class_specific`) и в Foundry `classes24` (ScaleValue advancement).

### 15.2 Общие паттерны механик (для движка эффектов)

- **Триггеры:** `onTurnStart`, `onTurnEnd`, `onRollInitiative` (Persistent Rage, Superior Inspiration, Uncanny
  Metabolism, Perfect Focus, Archdruid), `onHit` (Sneak Attack, Divine Strike, Primal Strike, Radiant Strikes,
  Hurl Through Hell, Stunning Strike, Cunning Strike), `onFailedD20Test` (Bardic Inspiration, Tactical Mind,
  Indomitable, Stroke of Luck, Disciplined Survivor), `onDamaged` (Retaliation, Uncanny Dodge, Deflect Attacks,
  Superior Hunter's Defense), `onDropTo0HP` (Relentless Rage, Gift of the Protectors), `onReduceEnemyTo0`
  (Dark One's Blessing), `onShortRest`/`onLongRest`.
- **«1 раз за ход» (once per turn)** — Sneak Attack, Divine/Primal Strike, Colossus Slayer, Horde Breaker, Stunning
  Strike, Eldritch Smite, Lifedrinker, Hurl Through Hell, Superior Hunter's Prey, Wild Resurgence. Нужен счётчик
  «использовано в этот ход» (ход = любой ход, включая чужой, для реакций/атак вне своего хода).
- **Модификация броска после результата** — нужен этап «пост-ролл реакций» в пайплайне D20 Test:
  Bardic Inspiration (союзник после провала), Cutting Words (враг после броска/успеха), Peerless Skill,
  Tactical Mind, Dark One's Own Luck, Countercharm (переброс), Indomitable, Stroke of Luck, Reliable Talent
  (замена d20 ≤ 9 на 10), Indomitable Might (замена итога на значение Str).
- **Расход костей до броска** — Cunning Strike (убрать кости Sneak Attack до броска урона), Brutal Strike (отказ от
  Advantage ради эффекта).
- **Альтернативные формулы КД** — Unarmored Defense (Barbarian Dex+Con, Monk Dex+Wis), Draconic Resilience (Dex+Cha),
  Mage Armor; при нескольких — берётся одна (выбор игрока или максимальная).
- **Extra Attack** — не суммируется между классами; Fighter 2/3/4 атаки; Thirsting Blade (+Devouring Blade) только
  для оружия договора.
- **Ауры/Emanation** — Aura of Protection (10 → 30 фт), Aura of Courage/Devotion, Holy Nimbus, Intimidating Presence
  (30 фт). Нужна пространственная выборка существ каждый раз при проверке.
- **Состояния с повтором спасброска в конце хода** — Intimidating Presence, Cunning Strike Poison/Knock Out.

### 15.3 Сложные для компьютеризации умения (и предложения)

| Умение | Проблема | Предложение (как в BG3/Solasta или своё) |
|---|---|---|
| **Wild Shape** (Druid) | Замена стат-блока при сохранении хитов, Int/Wis/Cha, владений, умений; выбор «лучшего» модификатора навыка; снаряжение (упасть/слиться/носить); Temp HP = уровень; нельзя колдовать до 18. | Курируемый список форм (4/6/8 по уровням) со своими стат-блоками из SRD Animals; оверлей-модель: `form.statBlock` поверх `character`, merge-правила явно в коде; снаряжение — всегда «слито» (упрощение). BG3 давал отдельный пул хитов (2014) — в 2024 этого **нет**, хиты общие + Temp HP. |
| **Bardic Inspiration** | Применяется **после** провала D20 Test союзником, в течение часа — нужен интерактивный запрос или авто-политика. | Флаг «авто-использовать при провале, если кость может спасти» + ручной режим. В мультиплеере — таймаут на ответ. |
| **Cutting Words / Countercharm / Uncanny Dodge / Deflect Attacks / Shield-подобные реакции** | Реакции на чужой ход: прерывание потока боя. | Единая очередь реакций с окнами (`beforeRoll`, `afterRoll`, `afterHit`, `onDamage`), настройки «спрашивать/авто/никогда» (как в BG3). |
| **Cunning Strike / Brutal Strike / Open Hand Technique** | Выбор опции при каждом попадании. | Предвыбор «активной опции» в UI (toggle как в BG3 «реакции/пассивки»), либо попап при попадании. |
| **Metamagic** | Модифицирует сотворение (цели, дальность, время, компоненты, броски) — пересекается со всей системой заклинаний. | Реализовать заклинания как данные с явными полями (range, targets, castingTime, components, save, attack, damage dice), Metamagic — трансформеры над этим описанием. Twinned — через `upcastTargets`. |
| **Eldritch Invocations** | Требования (уровень, другие воззвания, тип заговора), repeatable, at-will заклинания. | Граф требований в данных; at-will-заклинания как `spell` с `uses: unlimited`. |
| **Magical Secrets / Magical Discoveries / Pact of the Tome / Lessons of the First Ones / Magic Initiate** | Доступ к спискам других классов; «заклинание считается заклинанием класса X» (влияет на характеристику). | Каждое подготовленное заклинание хранит `sourceClass` и `ability` (так требует и мультикласс). |
| **Divine Intervention / Greater DI (Wish)** | Любое заклинание жреца ≤ 5; Wish — открытый эффект. | DI — меню всех жреческих заклинаний ≤ 5 круга; Wish — только «дублировать заклинание ≤ 8 круга» (как в Solasta/BG3-стиле: открытые эффекты не реализуем). |
| **Find Familiar / Find Steed / Summon Dragon / Pact of the Chain / Wild Companion** | Призванные существа — отдельные юниты со своими ходами и связью с владельцем. | Общая подсистема «призыв» (summon) с владельцем, длительностью, концентрацией; ход призыва — сразу после владельца (как в 2024 для summon-заклинаний) или общий. |
| **Hunter's Mark + Favored Enemy + Precise Hunter + Superior Hunter's Prey** | Метка, перенос метки при смерти цели (Bonus Action), концентрация. | Метка как статус на цели с ссылкой на источник; урон-хук на источнике. |
| **Thief's Reflexes** | Два хода в первом раунде (второй на init −10). | Вставка второго «фантомного» элемента в порядок инициативы на 1-й раунд. |
| **Quivering Palm** | Эффект длится дни, срабатывает по выбору игрока. | Статус-маркер на цели с действием «активировать»; в кампании — сохранять в сейве. |
| **Gaze of Two Minds / Druidic / Contact Patron / Speak with Animals / Divine Sense** | Внебоевые/нарративные. | Реализовать как диалоговые/исследовательские флаги (подсветка существ, доп. реплики), без общей симуляции. |
| **Natural Recovery / Arcane Recovery / Magical Cunning / Font of Magic** | Выбор набора ячеек под лимит. | UI «рюкзака» ячеек с суммой кругов ≤ лимита; авто-подбор «максимальные ячейки». |
| **Overchannel** | Растущий самоурон, игнорирует Resistance/Immunity. | Счётчик использований с LR-сбросом. |
| **Relentless Rage DC** | Растущий DC, сбрасывается на отдыхе. | Счётчик на персонаже. |
| **Rage-продление** | Ярость кончается, если в ход не было атаки/спасброска врага/Bonus Action. | Флаг «продлена в этот ход» с проверкой в `onTurnEnd`; авто-продление бонусным действием, если иначе кончится (опция). |
| **Sneak Attack «союзник в 5 фт»** | Проверка позиции союзника без Incapacitated. | Пространственный запрос в момент атаки. |
| **Steady Aim** | Условие «не двигался в этот ход» и Speed = 0 после. | Трекинг пройденного расстояния за ход. |
| **Longevity, Breaking Your Oath, Thieves' Cant** | Чистый флейвор. | Не моделировать механически. |

### 15.4 Источники данных для этого раздела

- Текст правил: SRD 5.2.1 PDF (официальный) и Markdown-конверсия `your5e/5e-srd-markdown` (строки 1392–5161).
- Машиночитаемые таблицы уровней: `5e-bits` `5e-SRD-Levels.json` (2024), `5e-SRD-Classes.json`,
  `5e-SRD-Features.json`, `5e-SRD-Subclasses.json`; Foundry `packs/_source/classes24` (advancement + activities).
- Термины на русском — рабочие; согласовать с `glossary_ru_en.md`.
