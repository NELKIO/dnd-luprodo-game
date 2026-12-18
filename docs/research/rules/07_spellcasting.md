# 07. Заклинания и колдовство (Spellcasting) по SRD 5.2.1

> Источник правил: **System Reference Document 5.2.1** (Wizards of the Coast, CC-BY-4.0),
> `sources/srd_5.2.1_official/SRD_CC_v5.2.1.pdf`, глава «Spells» (стр. 104–175), «Rules Glossary»
> (стр. 176–191), «Character Creation → Multiclassing» (стр. 24–25), «Equipment → Spellcasting /
> Scribing Spell Scrolls» (стр. 102–103), магический предмет *Spell Scroll* (стр. 244), «Monsters →
> Spellcasting». Текст сверялся по Markdown-конвертации `sources/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md`.
> Машиночитаемый индекс: [`spells_index.csv`](spells_index.csv), 339 заклинаний (см. раздел 12).
> Русские термины предварительные; итог по терминологии в `glossary_ru_en.md`.

## 1. Получение заклинаний (Gaining Spells)

Чтобы сотворить заклинание, нужно, чтобы оно было **подготовлено** (prepared) или доступно через
магический предмет, например *Spell Scroll* (свиток заклинания). В 2024 году модель
«известных заклинаний» убрана: **все** заклинатели (включая Bard, Sorcerer, Warlock, Ranger)
ведут **список подготовленных заклинаний 1+ уровня**. Размер списка фиксирован колонкой
*Prepared Spells* в таблице класса и **не зависит от модификатора характеристики** (так было в 2014).

### 1.1. Когда можно менять список подготовленных (Preparing Spells, стр. 104)

| Class (класс) | Когда меняет | Сколько |
|---|---|---|
| Bard (бард) | при получении уровня | одно |
| Cleric (жрец) | после Long Rest (долгий отдых) | любое число |
| Druid (друид) | после Long Rest | любое число |
| Paladin (паладин) | после Long Rest | одно |
| Ranger (следопыт) | после Long Rest | одно |
| Sorcerer (чародей) | при получении уровня | одно |
| Warlock (колдун) | при получении уровня | одно |
| Wizard (волшебник) | после Long Rest | любое число (только из spellbook) |

Дополнительно: Wizard на 5 уровне (Memorize Spell) после Short Rest может заменить одно
подготовленное заклинание другим из книги.

**Always-Prepared Spells (всегда подготовленные).** Заклинания, которые фича даёт «всегда
подготовленными» (домены, клятвы, подклассы), **не занимают** место в списке подготовленных, но
считаются заклинаниями этого класса.

### 1.2. Заговоры (Cantrips)

Заговор = заклинание 0 уровня, творится без ячейки. Количество известных заговоров растёт на
уровнях 4 и 10 у всех классов с заговорами. Замена: Bard/Cleric/Druid/Sorcerer/Warlock могут
заменить один заговор при получении уровня класса; Wizard - один после каждого Long Rest.
Усиление заговоров (Cantrip Upgrade) идёт по **уровню персонажа** (5/11/17), а не по уровню класса
(важно для мультикласса).

### 1.3. Сводка по классам

| Class | Spellcasting ability (характеристика) | Spellcasting Focus (фокусировка) | Заговоры (ур. 1 → 4 → 10) | Prepared spells по уровням 1–20 |
|---|---|---|---|---|
| Bard | Charisma (Харизма) | Musical Instrument | 2 → 3 → 4 | 4 5 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22 |
| Cleric | Wisdom (Мудрость) | Holy Symbol | 3 → 4 → 5 | как у Bard |
| Druid | Wisdom | Druidic Focus | 2 → 3 → 4 | как у Bard |
| Sorcerer | Charisma | Arcane Focus | 4 → 5 → 6 | 2 4 6 7 9 10 11 12 14 15 16 16 17 17 18 18 19 20 21 22 |
| Wizard | Intelligence (Интеллект) | Arcane Focus или spellbook | 3 → 4 → 5 | 4 5 6 7 9 10 11 12 14 15 16 16 17 18 19 21 22 23 24 25 |
| Warlock | Charisma | Arcane Focus | 2 → 3 → 4 | 2 3 4 5 6 7 8 9 10 10 11 11 12 12 13 13 14 14 15 15 |
| Paladin | Charisma | Holy Symbol | — | 2 3 4 5 6 6 7 7 9 9 10 10 11 11 12 12 14 14 15 15 |
| Ranger | Wisdom | Druidic Focus | — | как у Paladin |

Выбираемые подготовленные заклинания должны быть уровня, для которого у персонажа **есть ячейки**
(у Warlock - не выше колонки *Slot Level*). Источник: раздел Spellcasting каждого класса (стр. 31–79).

### 1.4. Книга заклинаний волшебника (Spellbook, стр. 78)

- Старт: 6 заклинаний 1 уровня; +2 заклинания при каждом новом уровне Wizard (уровень, для которого есть ячейки).
- Копирование найденного заклинания: **2 часа и 50 GP за уровень**; копия своей книги: 1 час и 10 GP за уровень.
- Копирование со *Spell Scroll*: проверка Intelligence (Arcana) DC 10 + уровень заклинания; свиток уничтожается при любом исходе.
- **Ritual Adept**: Wizard может творить как ритуал любое заклинание с тегом Ritual из книги, даже не подготовленное (нужно читать книгу).
- Arcane Recovery (ур. 1): после Short Rest восстановить ячейки суммарным уровнем ≤ половины уровня Wizard (окр. вверх), без ячеек 6+, раз в Long Rest.

## 2. Ячейки заклинаний (Spell Slots)

Сотворение заклинания 1+ уровня тратит ячейку **того же или более высокого** уровня. Все ячейки
восстанавливаются после Long Rest (у Warlock - после Short или Long Rest).

### 2.1. Полные заклинатели (Bard, Cleric, Druid, Sorcerer, Wizard) = таблица мультикласса

| Ур. | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 2 | | | | | | | | |
| 2 | 3 | | | | | | | | |
| 3 | 4 | 2 | | | | | | | |
| 4 | 4 | 3 | | | | | | | |
| 5 | 4 | 3 | 2 | | | | | | |
| 6 | 4 | 3 | 3 | | | | | | |
| 7 | 4 | 3 | 3 | 1 | | | | | |
| 8 | 4 | 3 | 3 | 2 | | | | | |
| 9 | 4 | 3 | 3 | 3 | 1 | | | | |
| 10 | 4 | 3 | 3 | 3 | 2 | | | | |
| 11–12 | 4 | 3 | 3 | 3 | 2 | 1 | | | |
| 13–14 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | | |
| 15–16 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | 1 | |
| 17 | 4 | 3 | 3 | 3 | 2 | 1 | 1 | 1 | 1 |
| 18 | 4 | 3 | 3 | 3 | 3 | 1 | 1 | 1 | 1 |
| 19 | 4 | 3 | 3 | 3 | 3 | 2 | 1 | 1 | 1 |
| 20 | 4 | 3 | 3 | 3 | 3 | 2 | 2 | 1 | 1 |

(Проверено скриптом: колонки ячеек Bard/Cleric/Druid/Sorcerer/Wizard в SRD идентичны таблице мультикласса.)

### 2.2. Полузаклинатели (Paladin, Ranger) - заклинания с 1 уровня (изменение 2024)

| Ур. класса | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 1–2 | 2 | | | | |
| 3–4 | 3 | | | | |
| 5–6 | 4 | 2 | | | |
| 7–8 | 4 | 3 | | | |
| 9–10 | 4 | 3 | 2 | | |
| 11–12 | 4 | 3 | 3 | | |
| 13–14 | 4 | 3 | 3 | 1 | |
| 15–16 | 4 | 3 | 3 | 2 | |
| 17–18 | 4 | 3 | 3 | 3 | 1 |
| 19–20 | 4 | 3 | 3 | 3 | 2 |

### 2.3. Магия договора (Pact Magic, Warlock, стр. 71)

| Ур. Warlock | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11–16 | 17–20 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ячеек | 1 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 2 | 3 | 4 |
| Уровень ячеек | 1 | 1 | 2 | 2 | 3 | 3 | 4 | 4 | 5 | 5 | 5 | 5 |

Все ячейки договора одного уровня; заклинание всегда творится на уровне ячейки (Charm Person у
Warlock 5 творится как 3-уровневое). Восстановление после Short **или** Long Rest; Magical Cunning
(ур. 2) - ритуал 1 минута, вернуть до половины максимума (окр. вверх), раз в Long Rest. Заклинания
6–9 уровня - через Mystic Arcanum (ур. 11/13/15/17, без ячеек; детали в `04_classes.md`).

### 2.4. Мультикласс (Multiclassing → Spellcasting, стр. 25)

- Подготовленные заклинания считаются **отдельно по каждому классу**, как у моноклассового; у каждого заклинания своя характеристика класса.
- Ячейки: сумма **всех** уровней Bard/Cleric/Druid/Sorcerer/Wizard + **половина (окр. вверх)** уровней Paladin/Ranger → смотреть таблицу 2.1.
- Ячейки выше подготавливаемых уровней можно тратить только на апкаст.
- Ячейки Pact Magic и Spellcasting взаимозаменяемы для подготовленных заклинаний любого из классов.

### 2.5. Сотворение без ячейки (Casting without Slots)

1. **Cantrips** - всегда без ячейки.
2. **Rituals** - заклинание с тегом Ritual можно сотворить ритуалом: +10 минут к времени накладывания, ячейка не тратится, **нельзя апкастить**; нужно, чтобы заклинание было подготовлено (Wizard - достаточно наличия в книге).
3. **Special Abilities** - черты/фичи/монстры с «X раз в день» и т.п.
4. **Magic Items** - свитки, посохи, жезлы.

### 2.6. Ячейка более высокого уровня (Using a Higher-Level Spell Slot)

Заклинание, сотворённое ячейкой выше своего уровня, **принимает уровень ячейки** на это сотворение
(важно для Dispel Magic / Counterspell / Globe of Invulnerability). Эффект усиливается только если в
описании есть абзац *Using a Higher-Level Spell Slot*. В CSV колонка `scaling`.

## 3. Сотворение заклинания (Casting Spells)

### 3.1. Уровень, школа, списки классов

- Уровень 0–9. Школа (School of Magic) правил не несёт, но на неё ссылаются другие правила (например, подклассы).

| School | Рус. | Типичный эффект | Кол-во в SRD |
|---|---|---|---|
| Abjuration | ограждение | предотвращает/отменяет вред | 49 |
| Conjuration | вызов | перемещает существа/предметы | 54 |
| Divination | прорицание | раскрывает информацию | 31 |
| Enchantment | очарование | влияет на разум | 34 |
| Evocation | воплощение | направленная энергия, часто разрушительная | 54 |
| Illusion | иллюзия | обманывает чувства | 29 |
| Necromancy | некромантия | жизнь и смерть | 27 |
| Transmutation | преобразование | изменяет существа/предметы | 61 |

- Классы, в чьих списках есть заклинание, перечислены в скобках после школы (`_Level 3 Evocation (Sorcerer, Wizard)_`). Некоторые фичи добавляют заклинание в список персонажа вне этих скобок.

### 3.2. Время накладывания (Casting Time)

- **Action → Magic action** (действие «Магия», стр. 185). Большинство заклинаний (256 из 339).
- **Bonus Action** (бонусное действие) - 23 заклинания; часть из них имеет триггер (смайты: Divine Smite, Searing Smite, Shining Smite, Ensnaring Strike - «сразу после попадания...»).
- **Reaction** (реакция) - 4 заклинания с триггером в строке Casting Time: Counterspell, Feather Fall, Hellish Rebuke, Shield. Триггер вынесен в CSV `reaction_trigger`.
- **1 минута и дольше** - 1 min (28), 10 min (13), 1 h (11), 8/12/24 h (по 1), Plant Growth - Action *или* 8 hours (два разных эффекта).

**One Spell with a Spell Slot per Turn (одно заклинание с ячейкой за ход, стр. 105) - ключевое
изменение 2024.** На одном ходу можно **потратить только одну ячейку** на сотворение заклинания.
Нельзя, например, Magic action Fireball + Bonus Action Healing Word ячейкой на одном ходу. Правило
2014 года «бонусное заклинание → только заговор действием» удалено. Заговоры, ритуалы, свитки и
«бесплатные» сотворения ячейку не тратят и ограничение не нарушают. Правило сформулировано как
«on a turn», то есть действует на любом ходу (своём или чужом).

**Longer Casting Times.** При времени ≥ 1 минуты нужно на каждом своём ходу брать Magic action и
держать **Concentration**; если концентрация сорвана, заклинание проваливается, **ячейка не
тратится** (начать заново). Ритуал всегда попадает в эту категорию.

**Ready (подготовка действия, стр. 187).** Readied spell: творится сразу (ресурсы тратятся), энергия
удерживается Concentration до начала следующего хода и высвобождается реакцией по триггеру; только
заклинания с временем «action».

### 3.3. Дистанция (Range)

Distance в футах (5 ft … 500 miles), **Touch** (касание в пределах досягаемости), **Self**
(на себя или исходит от заклинателя, часто с областью), также Sight, Unlimited, Special. Движимые
эффекты после сотворения не ограничены дистанцией, если не сказано иное.

Распределение в SRD: Self 72, Touch 66, 60 ft 65, 30 ft 47, 120 ft 34, 90 ft 12, 150 ft 12,
10 ft 11, прочие единичные.

### 3.4. Компоненты (Components)

| Компонент | Требование | Что блокирует |
|---|---|---|
| **Verbal (V)**, вербальный | произнести слова нормальным голосом | кляп, зона магической тишины (Silence) |
| **Somatic (S)**, соматический | минимум одна свободная рука для жестов | обе руки заняты |
| **Material (M)**, материальный | указанный предмет; свободная рука (может быть та же, что для S) | отсутствие предмета/руки |

- Если материалы **не расходуются и не имеют цены**, их можно заменить **Component Pouch** (мешочек с компонентами, нужна свободная рука) или **Spellcasting Focus** (фокусировка, если класс позволяет; её надо держать в руке).
- Компоненты с ценой (56 заклинаний, «worth N+ GP») заменить нельзя; 31 заклинание свой материал **расходует** («which the spell consumes»). Колонка `material` в CSV.
- Без хотя бы одного компонента заклинание сотворить нельзя.

### 3.5. Длительность (Duration)

- **Instantaneous** (мгновенная) - 101 заклинание.
- **Concentration, up to X** - 133 заклинания (39%).
- **Time span** (1 round, 1 minute, 8 hours, 10 days, Until dispelled…) - заклинатель может **досрочно прекратить** такое заклинание (без действия), если не Incapacitated.

### 3.6. Концентрация (Concentration, Rules Glossary, стр. 179)

Эффект заканчивается при потере концентрации. Заклинатель может прекратить её в любой момент без действия. Концентрацию прерывают:

1. **Another Concentration Effect** - в момент **начала** сотворения другого заклинания с концентрацией (или активации другого такого эффекта).
2. **Damage** - при получении урона спасбросок **Constitution**, **DC = max(10, ⌊урон/2⌋), но не выше 30**. Отдельный спасбросок на каждый источник урона.
3. **Incapacitated or Dead** - состояние Incapacitated (недееспособный) или смерть.

Других общих причин в SRD 5.2.1 нет; отдельные эффекты срывают концентрацию явно (Sleet Storm, Earthquake: провал спасброска Dexterity → Prone и потеря Concentration).

## 4. Эффекты (Effects)

### 4.1. Цели (Targets)

- **A Clear Path to the Target** - цель не должна быть за **Total Cover** (полное укрытие).
- **Targeting Yourself** - «creature of your choice» включает себя, если не требуется Hostile или «другое существо».
- **Awareness** - цель не знает, что её выбрали, если эффект незаметен (важно для AI и стелса).
- **Invalid Targets** - если цель не может быть затронута, ничего не происходит, **ячейка всё равно тратится**. Если при успехе спасброска эффекта нет, невалидная цель «выглядит» как прошедшая спасбросок.

### 4.2. Области действия (Areas of Effect, Rules Glossary стр. 176–191)

Общее правило: у области есть **point of origin** (точка происхождения). Точка области входит в
область, только если **любая** прямая от точки происхождения до неё не заблокирована препятствием,
дающим **Total Cover**. Если точку выбрали «вслепую» за препятствием, она возникает на ближней к
заклинателю стороне препятствия.

| Shape | Рус. | Геометрия (SRD 5.2.1) | Origin включён? |
|---|---|---|---|
| **Cone** | конус | Прямые от точки в выбранном направлении; **ширина в любой точке = расстоянию от origin** (на 15 ft длины ширина 15 ft). Задана максимальная длина. | нет (если создатель не решит иначе) |
| **Cube** | куб | Origin лежит **где угодно на грани** куба; размер = длина ребра. | нет (по выбору) |
| **Cylinder** | цилиндр | Origin в центре верхнего или нижнего круга; задан радиус основания и высота. | **да** |
| **Emanation** | эманация (излучение) | Прямые от **существа или предмета** во все стороны на заданное расстояние; **движется вместе с источником**, если эффект не мгновенный и не стационарный. | источник - нет (по выбору) |
| **Line** | линия | Прямой путь от origin; задана длина и ширина. | нет (по выбору) |
| **Sphere** | сфера | Во все стороны от origin; задан радиус. | **да** |

Математика для реализации: полуугол конуса = atan(0.5) ≈ **26.57°** (полный угол ≈ 53.13°);
у Emanation расстояние считать от края пространства, занимаемого источником (у Medium - квадрат
5×5 ft), а не от его центра (это рекомендация для движка; SRD говорит «extends from a creature»).
Emanation - новая форма 2024 (раньше «радиус вокруг вас»): Spirit Guardians 15 ft, Aura of Life 30 ft,
Antimagic Field 10 ft, Pass without Trace 30 ft и т.д.

Встречающиеся размеры в SRD: Sphere 5–60 ft радиус (Fireball 20), Cone 15/30/60 ft, Cube 5–40 ft
(Thunderwave 15 ft куб **от** заклинателя), Line 60×5 (Sunbeam), 60×10 (Gust of Wind), 100×5
(Lightning Bolt), Cylinder (Moonbeam 5×40, Flame Strike 10×40, Sleet Storm 20×40, Ice Storm 20×40,
Reverse Gravity 50×100). Стены (Wall of Fire/Stone/Ice/Force/Thorns, Wind Wall, Blade Barrier,
Prismatic Wall) формально не AoE-форма, а фигуры с длиной/высотой/толщиной или панелями 10×10 ft.

### 4.3. Спасброски и атаки (Saving Throws, Attack Rolls)

- **Spell save DC** (Сл спасброска) = 8 + модификатор заклинательной характеристики + Proficiency Bonus (бонус мастерства).
- **Spell attack modifier** (бонус атаки заклинанием) = модификатор заклинательной характеристики + Proficiency Bonus.
- Melee/ranged spell attack подчиняется общим правилам атак (преимущество, укрытие, дальняя атака рядом с врагом и т.п. - см. `02_combat.md`).
- Цель может добровольно провалить спасбросок; если у цели нет нужной характеристики, автоматический провал.
- Типично: «half as much damage on a successful save» (половина урона при успехе). В CSV `attack_or_save` содержит `; half on success`.

В SRD: 149 заклинаний требуют атаку или спасбросок; самые частые спасброски - WIS, DEX, CON.

### 4.4. Сочетание эффектов (Combining Spell Effects)

Эффекты **разных** заклинаний складываются при пересечении длительностей. Эффекты **одного и того
же** заклинания, наложенного несколько раз, **не складываются**: действует самый сильный (например,
наибольший бонус), при равенстве - самый поздний. Два Bless на одну цель дают один d4, но эффект
длится до конца второго Bless. В SRD 5.2.1 правило сформулировано только для заклинаний; для
одноимённых фич движку разумно применять ту же логику (дизайн-решение, не правило SRD). Порядок
одновременных эффектов решает тот, чей сейчас ход (Rules Glossary, Simultaneous Effects).

### 4.5. Прочее

- **Casting in Armor** - для сотворения заклинаний в доспехе нужна **тренировка** (Armor Training) с этим доспехом.
- **Identifying an Ongoing Spell** - Study action + Intelligence (Arcana) DC 15, только для неинстантных действующих эффектов.
- **Teleportation** (глоссарий): не тратит перемещение, **никогда не провоцирует** Opportunity Attack; если пункт занят, появляетесь в ближайшем свободном пространстве по выбору.
- **Shape-Shifting** (глоссарий): текущие эффекты (состояния, заклинания, проклятия) переносятся между формами; смерть возвращает в истинную форму.
- **Illusions** (глоссарий): иллюзия в пространстве невесома и неосязаема, но ведёт себя как реальная по отношению к окружению (тени, отражения, ветер), если не сказано иное.
- **Summons** (из текстов заклинаний): призванное существо - союзник, **делит ваш Initiative count и ходит сразу после вас**; у «духов» (Summon Dragon, Giant Insect, Find Steed) команды голосом без действия, без команды - Dodge; у Animate Dead / Animate Objects / Create Undead команда стоит **Bonus Action**, без команды - Dodge и движение только чтобы избежать вреда. Simulacrum «действует в ваш ход».

## 5. Свитки и услуги

### 5.1. Spell Scroll (свиток заклинания, стр. 244)

- Читать может тот, у кого заклинание **в списке заклинаний класса**; иначе свиток неразборчив. Материальные компоненты не нужны, время накладывания обычное. После сотворения свиток рассыпается; прерванное сотворение свиток не тратит.
- Если уровень заклинания выше доступного читателю: проверка заклинательной характеристики DC 10 + уровень; при провале заклинание пропадает.
- Фиксированные DC и бонус атаки по уровню свитка:

| Уровень | 0–1 | 2 | 3 | 4 | 5 | 6 | 7–8 | 9 |
|---|---|---|---|---|---|---|---|---|
| Rarity | Common (0–1) | Uncommon | Uncommon | Rare | Rare | Very Rare | Very Rare | Legendary |
| Save DC | 13 | 13 | 15 | 15 | 17 | 17 | 18 | 19 |
| Attack | +5 | +5 | +7 | +7 | +9 | +9 | +10 | +11 |

### 5.2. Scribing Spell Scrolls (создание свитков, стр. 103)

Время/цена: Cantrip 1 день/15 GP; 1 - 1 день/25 GP; 2 - 3 дня/100; 3 - 5 дней/150; 4 - 10 дней/1 000;
5 - 25 дней/1 500; 6 - 40 дней/10 000; 7 - 50 дней/12 500; 8 - 60 дней/15 000; 9 - 120 дней/50 000.
Требуется владение Arcana или Calligrapher's Supplies, заклинание подготовлено каждый день работы,
материальные компоненты под рукой (расходуемые тратятся по завершении). Свиток использует **DC и
бонус атаки создателя**; заговор работает как у создателя его уровня.

### 5.3. Услуги заклинателей (Equipment → Spellcasting, стр. 102)

Cantrip 30 GP, 1 - 50 GP, 2 - 200 GP (деревня/город); 3 - 300 GP, 4–5 - 2 000 GP (город); 6–8 -
20 000 GP, 9 - 100 000 GP (только крупный город). Стоимость дорогих компонентов добавляется.

## 6. Колдовство монстров (Monsters → Spellcasting)

Монстры колдуют через действие **Spellcasting** (список «At Will», «N/Day Each»), без ячеек и
подготовки. Заклинания 1+ уровня творятся на **минимальном уровне**, если не указано «(level N
version)». Трейт указывает, игнорирует ли монстр компоненты; с временем ≥ 1 минуты монстр, как и
персонажи, тратит Magic action каждый ход с концентрацией. Многие монстры 2024 имеют отдельные
действия-«обёртки» (например, у драконов Spellcasting вместо слотов и замена одной атаки
Multiattack на заклинание).

## 7. Статистика по SRD 5.2.1 (из `spells_index.csv`)

Количество заклинаний по уровням и классам (по заголовкам описаний заклинаний; см. оговорку в 9.1):

| Class | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | Всего |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Bard | 10 | 23 | 23 | 17 | 10 | 17 | 8 | 11 | 6 | 5 | 130 |
| Cleric | 7 | 15 | 17 | 19 | 9 | 13 | 11 | 8 | 5 | 5 | 109 |
| Druid | 11 | 18 | 21 | 13 | 18 | 15 | 10 | 6 | 8 | 4 | 124 |
| Paladin | — | 13 | 11 | 6 | 4 | 4 | — | — | — | — | 38 |
| Ranger | — | 13 | 15 | 12 | 5 | 3 | — | — | — | — | 48 |
| Sorcerer | 16 | 21 | 27 | 21 | 13 | 12 | 11 | 8 | 6 | 5 | 140 |
| Warlock | 7 | 12 | 10 | 11 | 5 | 7 | 4 | 4 | 5 | 7 | 72 |
| Wizard | 15 | 30 | 36 | 29 | 26 | 24 | 19 | 15 | 12 | 12 | 218 |
| **Всего уникальных** | 27 | 57 | 57 | 42 | 34 | 38 | 31 | 20 | 17 | 16 | **339** |

Прочее: Ritual - 29; Concentration - 133; Reaction - 4; Bonus Action - 23; дорогие материалы - 56
(из них расходуемые - 31).

## 8. Что изменилось относительно SRD 5.1 (кратко; подробно в `09_changes_2014_to_2024.md`)

Сравнение `spells_index.csv` с 2014-данными 5e-bits (`src/2014/en/5e-SRD-Spells.json`, 319 заклинаний):

- **Новые в SRD 5.2.1 (22):** Elementalism, Sorcerous Burst, Starry Wisp, Chromatic Orb, Dissonant Whispers, Divine Smite (теперь заклинание), Ensnaring Strike, Hex, Ice Knife, Ray of Sickness, Searing Smite, Dragon's Breath, Mind Spike, Phantasmal Force, Shining Smite, Aura of Life, Charm Monster, Vitriolic Sphere, Summon Dragon, Befuddlement, Tsunami, Power Word Heal.
- **Убраны (2):** Branding Smite, Feeblemind (по сути заменён Befuddlement).
- **Сменили концентрацию:** теперь с концентрацией - Sleep, Enthrall, Spiritual Weapon, Forcecage; теперь без - True Strike, Divine Favor, Barkskin, Magic Weapon, Animal Shapes.
- **Сменили время:** в Bonus Action - Produce Flame, Jump, Barkskin, Lesser Restoration; в Action - Find Steed, Conjure Minor Elementals, Conjure Elemental, Conjure Fey, Conjure Celestial; Guards and Wards 10 min → 1 h.
- **Сменили школу:** лечение (Cure Wounds, Healing Word, Prayer of Healing, Mass Healing Word, Mass Cure Wounds, Heal, Mass Heal) → Abjuration; Revivify, Reincarnate → Necromancy; Acid Splash → Evocation; Dancing Lights → Illusion; и др.
- Механика переписана у многих (Sleep без пула HP, Color Spray → Blinded, Counterspell → CON save без проверки уровня, Hex/Hunter's Mark → Bonus Action, Conjure-заклинания → «духи» без отдельных стат-блоков, Polymorph/Shapechange дают Temporary HP).

## 9. Качество данных и расхождения

### 9.1. Внутренние несоответствия официального SRD 5.2.1 (проверено по PDF)

| Заклинание | Описание заклинания | Таблица Spell List класса |
|---|---|---|
| Flaming Sphere | Level 2 **Conjuration** | **Evocation** (списки Druid, Sorcerer, Wizard) |
| Mind Spike | классы Sorcerer, Warlock, Wizard | в списке **Sorcerer отсутствует** |
| Phantasmal Force | классы Bard, Sorcerer, Wizard | **нет ни в одном** списке классов |

В CSV использованы данные из **описания заклинания** (заголовок `_Level N School (Classes)_`); в
статистике раздела 7 Phantasmal Force и Mind Spike учтены по заголовку. Для игры стоит выбрать одно
решение и задокументировать.

### 9.2. 5e-bits vs Open5e vs SRD

- **Набор имён**: 339 = 339 = 339, полное совпадение (5e-bits `packages/5e-database/src/2024/en`, коммит `eb25d7e5`; Open5e `data/v2/wizards-of-the-coast/srd-2024`, коммит `50dbe598`).
- **level, school, concentration, ritual, classes, components, range** - расхождений с SRD нет ни в одном датасете (оба повторяют заголовки описаний, в т.ч. Flaming Sphere = Conjuration).
- **5e-bits**: структурированные поля `dc`, `damage.damage_at_slot_level`, `heal_at_slot_level`, `area_of_effect`, `attack_type` в целом корректны; `area_of_effect` упрощает стены до `line`, квадраты до `cube`, Call Lightning до сферы 5 ft (только удар молнии), Detect-заклинания до сферы 30 ft.
- **Open5e**: флаг `attack_roll` **ненадёжен** (true у Bless, Hex, Bane, Faerie Fire, Invisibility и др. - видимо, «влияет на броски атаки»); `damage_roll` включает не-урон (Bless 1d4, Cure Wounds 2d8, Time Stop 1d4+1, Teleport 1d100); `shape_type/shape_size` иногда отражает ограничение размера объекта (Creation, Fabricate, Magnificent Mansion), а не AoE; у Freedom of Movement ложная сфера 60 ft.
- **Foundry VTT dnd5e** (`packs/_source/spells24`, ветка 6.2.x, коммит `be6699bc`): 340 заклинаний = все 339 SRD + **Arcane Vigor**, которого **нет в SRD 5.2.1**, хотя файл помечен `license: CC-BY-4.0`. Не импортировать без проверки (это заклинание из PHB 2024). Активности: utility 185, save 164, summon 34, damage 26, heal 21, attack 21, check 10, teleport 8, transform 6, enchant 4.

Полный лог сравнения: генерируется скриптами (см. раздел 12); ключевые выводы выше.

## 10. Заметки для реализации

### 10.1. Модель данных заклинания (предложение, TypeScript)

```ts
type Ability = 'STR'|'DEX'|'CON'|'INT'|'WIS'|'CHA';
type AreaShape = 'cone'|'cube'|'cylinder'|'emanation'|'line'|'sphere'|'wall'|'square';

interface SpellDef {
  id: string;                    // 'fireball'
  srd: { version: '5.2.1'; page: number };
  name: { en: string; ru: string };
  level: 0|1|2|3|4|5|6|7|8|9;
  school: 'abjuration'|'conjuration'|'divination'|'enchantment'|'evocation'|'illusion'|'necromancy'|'transmutation';
  classes: ClassId[];
  ritual: boolean;
  castingTime:
    | { kind: 'action'|'bonus' }
    | { kind: 'reaction'|'bonusTriggered'; trigger: TriggerSpec }   // Shield, Counterspell, смайты
    | { kind: 'time'; minutes: number };                             // 1 min, 10 min, 60, 480...
  range: { kind: 'self'|'touch'|'distance'|'sight'|'unlimited'|'special'; feet?: number };
  components: { v: boolean; s: boolean; m?: { text: string; costGp?: number; consumed: boolean } };
  duration: { kind: 'instant'|'rounds'|'minutes'|'hours'|'days'|'untilDispelled'|'special';
              amount?: number; concentration: boolean };
  targeting: {
    mode: 'creature'|'object'|'creatureOrObject'|'point'|'self';
    count?: number | Formula;         // 'up to three'
    filter?: CreatureFilter;          // Humanoid, Beast, willing, not Undead...
    requiresSight?: boolean;
    area?: { shape: AreaShape; size: number; height?: number; width?: number;
             origin: 'self'|'point'|'target'; movable?: boolean };
  };
  activities: Activity[];           // по образцу Foundry dnd5e: attack | save | damage | heal |
                                    // applyEffect | summon | transform | teleport | check | utility
  scaling?: { mode: 'slot'|'cantrip'; patch: ScalingPatch };   // +1d6/слот, +1 цель/слот, 5/11/17
  tags: ('narrative'|'hardToComputerize'|'summon'|'wall'|'illusion'|'teleport')[];
}

interface ActiveEffect {            // результат сотворения, живёт в мире
  sourceSpellId: string; casterId: string; castLevel: number;
  concentration: boolean; expiresAtRound?: number;
  repeatSave?: { ability: Ability; when: 'endOfTurn'|'startOfTurn'; dc: number };
  hooks: EffectHook[];              // onEnterArea, onStartTurnInArea, onHitByAttack, onDamageTaken...
}
```

Ключевые принципы: длительность хранить в **раундах** (1 минута = 10 раундов по 6 с); «same spell
doesn't stack» реализовать ключом `sourceSpellId` на цели; апкаст хранить как `castLevel`;
триггеры реакций - отдельной шиной событий (см. ниже).

### 10.2. Чек-лист движка по правилам SRD 5.2.1

1. Флаг на ход `slotSpellCastThisTurn` - блокирует второе сотворение с тратой ячейки на этом ходу (любом, включая чужой). Не блокирует заговоры, ритуалы, свитки, бесплатные сотворения.
2. Концентрация: одна на существо; новое заклинание с концентрацией снимает старое **в начале** сотворения; урон → CON save DC max(10, ⌊d/2⌋) ≤ 30 за каждый экземпляр урона; Incapacitated/смерть → снять.
3. Долгие сотворения (≥ 1 мин) и ритуалы: многоходовое действие с концентрацией; при срыве ячейка не тратится. В бою практически не нужны; вне боя - сжать время (как BG3, где ритуалы вне боя бесплатны и мгновенны).
4. Ready spell: ресурс тратится сразу, удержание = концентрация до начала следующего хода.
5. Компоненты: V - проверка Silence/кляпа; S - свободная рука; M - свободная рука или фокус в руке, если материал без цены; дорогие и расходуемые - из инвентаря.
6. Доспехи: без тренировки - запрет сотворения.
7. Линия эффекта: целевое заклинание требует отсутствия Total Cover; AoE - лучи от origin до каждой цели (raycast), блокирует только Total Cover.
8. Невалидная цель: ячейка тратится, ответ UI «спасбросок успешен» (если эффект при успехе нулевой).
9. Спасброски с повтором в конце хода (Hold Person, Blindness/Deafness...) - стандартный hook.
10. Досрочное прекращение time-span-заклинаний - бесплатная команда, если не Incapacitated.
11. Призывы делят инициативу хозяина и ходят сразу после него; без приказа - Dodge.
12. Монстры: без ячеек, минимальный уровень заклинания, «N/Day».

**Конвертация расстояний.** BG3 использует метры с соответствием 5 ft ≈ 1.5 m (30 ft ≈ 9 m).
Рекомендуется тот же коэффициент (1 ft = 0.3 m), а в данных хранить футы (канон SRD).

**Реакции и окно прерывания.** Конвейер сотворения: `declare(spell, targets, slot)` →
`reactionWindow` (Counterspell и т.п., с очередью по инициативе) → `payCosts` → `resolve`
(броски атаки/спасброски) → `reactionWindow` (Shield после попадания, Hellish Rebuke после урона) →
`applyEffects`. Counterspell 2024: при провале CON save цели заклинание рассеивается, действие/бонус/
реакция потрачены, **ячейка не тратится**; поскольку у Counterspell компонент S, его самого можно
контрзаклинать. UI: как в BG3, настройки реакций «спрашивать / всегда / никогда» на персонажа
(по памяти о BG3; уточнить в UI-ресерче).

### 10.3. Заклинания, трудные для компьютеризации, и упрощения

| Группа / заклинания | Проблема | Предлагаемое упрощение (BG3-подход, где известен) |
|---|---|---|
| **Wish** | «Изменить реальность», открытый текст | Меню: (a) дублировать любое заклинание ≤ 8 ур. без требований; (b) 6 фиксированных опций SRD: Object Creation, Instant Health, Resistance, Spell Immunity, Sudden Learning, Roll Redo; Reshape Reality - не реализовывать или только сюжетно. Реализовать стресс: 1d10 Necrotic за уровень каждого заклинания до Long Rest, STR = 3 на 2d4 дня, 33% навсегда потерять Wish. BG3 не имеет заклинаний 7–9 уровня. |
| **Polymorph, True Polymorph, Animal Shapes, Shapechange** | нужна библиотека стат-блоков и правила выбора формы | Кураторский список форм (3–6 на заклинание) из 08_monsters; формы дают Temporary HP = HP формы (2024); сохраняются тип, HP, Hit Dice; для Shapechange - Int/Wis/Cha и Spellcasting. BG3: Polymorph превращает только в овцу (фиксированная форма). True Polymorph - после MVP. |
| **Simulacrum** | копия существа, долгоживущая, ремонт за золото | После MVP. Реализовать как компаньона: копия листа на момент сотворения, HP max/2, тип Construct, ходит в ход заклинателя, не отдыхает, лечится только ремонтом 100 GP/HP. |
| **Иллюзии**: Minor Illusion, Silent Image, Major Image, Phantasmal Force, Programmed Illusion, Hallucinatory Terrain, Mirage Arcane, Seeming, Disguise Self | «верит ли» существо; свободная форма образа | Сущность `illusion` с набором пресетов (ящик/стена/существо-приманка/звук); AI-флаг «поверил»; разоблачение - Study + Investigation против DC или физический контакт. BG3: Minor Illusion = звуковая приманка, отвлекающая врагов. Phantasmal Force - урон психикой по таймеру. |
| **Command** | — | 2024 уже даёт фиксированные приказы Approach, Drop, Flee, Grovel, Halt - реализуется напрямую (в BG3 те же 5 опций). |
| **Suggestion, Mass Suggestion, Geas, Modify Memory** | свободный текст приказа, внебоевые последствия | В бою - пресеты («покинь бой», «брось оружие и стой», «охраняй точку»); вне боя - диалоговые хуки, авторские исходы у конкретных NPC. Geas/Modify Memory - только сюжетные скрипты. |
| **Dominate Beast/Person/Monster** | — | Реализуемо: игрок управляет ходом цели; повторный спасбросок при получении урона по правилу заклинания. |
| **Прорицания**: Augury, Divination, Commune, Contact Other Plane, Legend Lore, Speak with Dead, Commune with Nature, Find the Path | ответы мастера | Авторские таблицы подсказок по квестам/локациям; Augury - weal/woe по флагам «точек решения»; Speak with Dead - авторский диалог трупа (BG3 так и делает); Locate Object/Creature - маркер-компас, если цель в радиусе. |
| **Перемещение между мирами**: Teleport, Plane Shift, Teleportation Circle, Word of Recall, Gate, Etherealness, Astral Projection | мировая карта, планы | Быстрое перемещение к открытым точкам (вейпоинты/круги); таблица промаха Teleport - опционально. BG3 вместо Teleport использует вейпоинты; в бою есть Misty Step / Dimension Door (реализуемы напрямую). |
| **Внепространственные убежища**: Rope Trick, Tiny Hut, Magnificent Mansion, Demiplane | отдельное пространство | Инстанс «лагеря/убежища» (аналог лагеря BG3) с правилами отдыха. |
| **Стены**: Wall of Fire/Stone/Ice/Force/Thorns, Wind Wall, Blade Barrier, Prismatic Wall | произвольная форма, панели, сторона урона | Отрезок/ломаная фиксированной длины + пресет «кольцо»; панели 10×10 ft как сегменты; обновление navmesh и линий видимости; урон по стороне. BG3 делает стены прямыми отрезками (по памяти, уточнить). |
| **Призывы**: Find Familiar, Find Steed, Animate Dead, Create Undead, Animate Objects, Conjure Animals/Elemental/Fey/Celestial/Woodland Beings/Minor Elementals, Summon Dragon, Giant Insect, Planar Ally/Binding | экономия действий, много юнитов | По правилу 2024: общий Initiative count, ход сразу после хозяина; команды бесплатные (духи) или Bonus Action (Animate *). Ограничить число активных юнитов на игрока для темпа (BG3 тоже ограничивает число призывов). Conjure-заклинания 2024 - это **области/ауры или один «дух»** без отдельного стат-блока, а не отряды монстров 2014: реализуются как AoE-эффекты, что сильно проще. |
| **Counterspell, Dispel Magic, Globe of Invulnerability, Antimagic Field** | прерывания и взаимодействия эффектов | См. конвейер 10.2. Dispel: авто-снятие ≤ 3 ур. (или ≤ уровня ячейки), выше - проверка заклинательной характеристики DC 10 + уровень. Antimagic - подавление, а не снятие (эффекты возобновляются). |
| **Find Familiar** | независимый союзник, общие чувства, доставка касаний | Summon + спец-способности: переключение камеры на фамильяра, доставка Touch-заклинания его реакцией. |
| **Time Stop** | серия ходов подряд | Реализуемо: 1d4+1 ходов подряд, прерывание при воздействии на других. |
| **Contingency, Glyph of Warding, Symbol, Programmed Illusion, Magic Mouth, Alarm** | текстовые триггеры | Список пресетов триггеров (вход в область, падение HP ≤ X, получение урона, начало боя). |
| **Ремесло/ландшафт**: Fabricate, Creation, Stone Shape, Move Earth, Control Water, Control Weather, Earthquake | свободное изменение мира | Только скриптовые точки взаимодействия в уровнях; Earthquake - AoE с Prone/срывом концентрации. |
| **Magic Jar, Clone, Imprisonment, Maze, Reincarnate, Awaken** | одержимость, долгие последствия | Сюжетные/после MVP; Reincarnate - таблица видов из своих рас. |

### 10.4. Топ-50 заклинаний для MVP (боевая польза, покрытие всех 8 классов-заклинателей)

Сокращения классов: Brd, Clr, Drd, Pal, Rgr, Sor, Wlk, Wiz. C = концентрация. Механика - из `spells_index.csv`.

| # | Spell | Ур. | Время | C | Классы | Механика |
|---|---|---|---|---|---|---|
| 1 | Fire Bolt | 0 | Action |  | Sor, Wiz | ranged spell attack; 1d10 Fire |
| 2 | Eldritch Blast | 0 | Action |  | Wlk | ranged spell attack; 1d10 Force; 2/3/4 луча |
| 3 | Sacred Flame | 0 | Action |  | Clr | DEX save; 1d8 Radiant; игнор Half/Three-Quarters Cover |
| 4 | Ray of Frost | 0 | Action |  | Sor, Wiz | ranged spell attack; 1d8 Cold; −10 ft Speed |
| 5 | Shocking Grasp | 0 | Action |  | Sor, Wiz | melee spell attack; 1d8 Lightning; нет Opportunity Attacks |
| 6 | Vicious Mockery | 0 | Action |  | Brd | WIS save; 1d6 Psychic; Disadvantage на атаку |
| 7 | Chill Touch | 0 | Action |  | Sor, Wlk, Wiz | melee spell attack; 1d10 Necrotic; без лечения |
| 8 | Shillelagh | 0 | Bonus Action |  | Drd | оружие d8 + мод. заклинателя, Force |
| 9 | True Strike | 0 | Action |  | Brd, Sor, Wlk, Wiz | атака оружием через мод. заклинателя |
| 10 | Guidance | 0 | Action | C | Clr, Drd | +1d4 к проверкам навыка (диалоги) |
| 11 | Magic Missile | 1 | Action |  | Sor, Wiz | 3×(1d4 + 1) Force, автопопадание |
| 12 | Shield | 1 | Reaction |  | Sor, Wiz | +5 AC до своего хода |
| 13 | Mage Armor | 1 | Action |  | Sor, Wiz | AC 13 + DEX |
| 14 | Healing Word | 1 | Bonus Action |  | Brd, Clr, Drd | 2d4 + mod |
| 15 | Cure Wounds | 1 | Action |  | Brd, Clr, Drd, Pal, Rgr | 2d8 + mod |
| 16 | Bless | 1 | Action | C | Clr, Pal | +1d4 к атакам и спасброскам, 3 цели |
| 17 | Guiding Bolt | 1 | Action |  | Clr | ranged spell attack; 4d6 Radiant; Advantage следующей атаке |
| 18 | Burning Hands | 1 | Action |  | Sor, Wiz | DEX save, half; 3d6 Fire; Cone 15 ft |
| 19 | Thunderwave | 1 | Action |  | Brd, Drd, Sor, Wiz | CON save, half; 2d8 Thunder; Cube 15 ft; толчок 10 ft |
| 20 | Sleep | 1 | Action | C | Brd, Sor, Wiz | WIS save; Incapacitated → Unconscious; Sphere 5 ft |
| 21 | Command | 1 | Action |  | Brd, Clr, Pal | WIS save; 5 фиксированных приказов |
| 22 | Hex | 1 | Bonus Action | C | Wlk | +1d6 Necrotic на попадание |
| 23 | Hunter's Mark | 1 | Bonus Action | C | Rgr | +1d6 Force на попадание |
| 24 | Divine Smite | 1 | Bonus Action (триггер) |  | Pal | +2d8 Radiant после попадания |
| 25 | Entangle | 1 | Action | C | Drd, Rgr | STR save; Restrained; квадрат 20 ft |
| 26 | Misty Step | 2 | Bonus Action |  | Sor, Wlk, Wiz | телепорт 30 ft |
| 27 | Hold Person | 2 | Action | C | Brd, Clr, Drd, Sor, Wlk, Wiz | WIS save; Paralyzed |
| 28 | Scorching Ray | 2 | Action |  | Sor, Wiz | 3 × ranged spell attack; 2d6 Fire |
| 29 | Shatter | 2 | Action |  | Brd, Sor, Wiz | CON save, half; 3d8 Thunder; Sphere 10 ft |
| 30 | Spiritual Weapon | 2 | Bonus Action | C | Clr | melee spell attack; 1d8 + mod Force |
| 31 | Moonbeam | 2 | Action | C | Drd | CON save, half; 2d10 Radiant; Cylinder 5×40 ft |
| 32 | Web | 2 | Action | C | Sor, Wiz | DEX save; Restrained; Cube 20 ft |
| 33 | Invisibility | 2 | Action | C | Brd, Sor, Wlk, Wiz | Invisible до атаки/урона/заклинания |
| 34 | Aid | 2 | Action |  | Brd, Clr, Drd, Pal, Rgr | +5 HP max и текущих, 3 цели |
| 35 | Fireball | 3 | Action |  | Sor, Wiz | DEX save, half; 8d6 Fire; Sphere 20 ft |
| 36 | Lightning Bolt | 3 | Action |  | Sor, Wiz | DEX save, half; 8d6 Lightning; Line 100×5 ft |
| 37 | Counterspell | 3 | Reaction |  | Sor, Wlk, Wiz | CON save цели; срыв заклинания |
| 38 | Dispel Magic | 3 | Action |  | все 8 | снятие заклинаний ≤ 3 ур. |
| 39 | Spirit Guardians | 3 | Action | C | Clr | WIS save, half; 3d8 Radiant/Necrotic; Emanation 15 ft |
| 40 | Haste | 3 | Action | C | Sor, Wiz | ×2 Speed, +2 AC, доп. действие |
| 41 | Hypnotic Pattern | 3 | Action | C | Brd, Sor, Wlk, Wiz | WIS save; Charmed + Incapacitated; Cube 30 ft |
| 42 | Revivify | 3 | Action |  | Clr, Drd, Pal, Rgr | воскрешение (≤ 1 мин), 300 GP алмаз |
| 43 | Banishment | 4 | Action | C | Clr, Pal, Sor, Wlk, Wiz | CHA save; изгнание |
| 44 | Greater Invisibility | 4 | Action | C | Brd, Sor, Wiz | Invisible без срыва при атаке |
| 45 | Wall of Fire | 4 | Action | C | Drd, Sor, Wiz | DEX save, half; 5d8 Fire; стена 60 ft |
| 46 | Dimension Door | 4 | Action |  | Brd, Sor, Wlk, Wiz | телепорт 500 ft + 1 союзник |
| 47 | Cone of Cold | 5 | Action |  | Drd, Sor, Wiz | CON save, half; 8d8 Cold; Cone 60 ft |
| 48 | Hold Monster | 5 | Action | C | Brd, Sor, Wlk, Wiz | WIS save; Paralyzed |
| 49 | Mass Cure Wounds | 5 | Action |  | Brd, Clr, Drd | 5d8 + mod, до 6 целей |
| 50 | Flame Strike | 5 | Action |  | Clr | DEX save, half; 5d6 Fire + 5d6 Radiant; Cylinder 10×40 ft |

Плюс для исследования вне боя (не боевые, но дешёвые в реализации): Light, Mage Hand, Minor
Illusion (приманка), Detect Magic, Speak with Animals, Knock, Feather Fall, Jump.

## 11. Как использовать CSV в пайплайне

1. `spells_index.csv` - индекс и сводка для дизайна/баланса, **не** источник полной механики.
2. Полную механику брать из Foundry dnd5e `spells24` (Activities - ближайший аналог нашей модели `activities[]`, CC-BY-4.0 контент + MIT код) с проверкой по SRD-тексту и исключением не-SRD записей (Arcane Vigor).
3. Описания для UI - из SRD-текста (CC-BY-4.0, с атрибуцией) или собственные пересказы; русские описания - собственный перевод (не копировать тексты dnd.su / русского PHB).

## 12. Описание `spells_index.csv`

Генерация: парсинг Markdown SRD 5.2.1 (your5e, коммит `f1f5060f`) + перекрёстная проверка с 5e-bits и
Open5e; скрипты в `/tmp/luprodo_rules_scripts/` (`spells_parse.py`, `spells_build.py`, не сохранены в
проекте). Регулярные выражения по тексту SRD; при сомнении ячейка пустая; около 40 ручных
переопределений для нестандартных формулировок (Wish, Call Lightning, стены, детект-заклинания).

| Колонка | Содержимое |
|---|---|
| name | английское имя SRD |
| level | 0 = заговор |
| school | школа из описания (см. 9.1) |
| casting_time | Action / Bonus Action / Reaction / 1 minute / 10 minutes / 1 hour / 8 hours / ... (Ritual вынесен) |
| reaction_trigger | текст триггера для Reaction и триггерных Bonus Action |
| ritual | Y/N |
| range | как в SRD |
| components | V,S,M |
| material | текст материала (цена «N+ GP», «which the spell consumes») |
| duration | `Conc. up to X` при концентрации |
| concentration | Y/N |
| classes | через `;`, по заголовку описания |
| attack_or_save | `ranged/melee spell attack`, `XXX save`, `; half on success`; несколько спасбросков через `/` |
| damage | кости + тип (до 3 вариантов); `+ mod` = модификатор заклинателя |
| heal | лечение / временные HP |
| scaling | апкаст или 5/11/17 для заговоров |
| conditions_applied | состояния, которые заклинание накладывает (не снимает и не даёт иммунитет) |
| aoe | форма и размер; стены как `Wall ...` |
| summary_en | собственный пересказ ≤ 20 слов (не текст SRD) |

Известные ограничения: условные/сложные эффекты (Prismatic Spray/Wall, Symbol, Storm of Vengeance)
в колонках представлены частично; `conditions_applied` может включать состояния, наложенные на
самого заклинателя (Mislead, Contact Other Plane). Для механики всегда сверяться с текстом SRD.
