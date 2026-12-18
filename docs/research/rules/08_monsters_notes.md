# 08. Монстры: анатомия стат-блока 2024, индекс, построение столкновений

> Источник: SRD 5.2.1 → «Monsters» (стр. 254–257), «Monsters A–Z» (стр. 258–343, включая животных),
> «Rules Glossary → Stat Block», «Gameplay Toolbox → Combat Encounters» (стр. 203–204).
> Строки в `sources/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md`: 13354–13397, 14107–14196, 17352–конец.
> Индекс: `08_monsters_index.csv` (сгенерирован скриптом из SRD-Markdown, сверен с 5e-bits и Open5e — см. §6).
>
> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC,
> available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
> International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

---

## 1. Анатомия стат-блока 2024 (Stat Block)

Порядок блоков (2024 стандартизирован):

| Блок | Содержимое | Комментарий для данных |
|---|---|---|
| **Name** + строка-заголовок | Size, Creature Type (+ descriptive tags в скобках), Alignment | Size может быть вариантом: «Medium or Small» (36 стат-блоков). Tags: (Wizard), (Goblinoid), (Chromatic), (Demon), (Devil)… |
| **AC** | число (+ иногда пояснение у призывов: «11 + the spell's level») | натуральная броня больше не расписывается — одно число |
| **Initiative** | `+7 (17)` = модификатор и **Initiative score** (новое в 2024) | модификатор может включать PB (у «подготовленных» существ) |
| **HP** | `150 (20d10 + 40)` = среднее и формула | можно брать среднее или кидать; не оба |
| **Speed** | `10 ft., Swim 40 ft.`; Fly с (hover) | |
| **Ability table** | Score / Modifier / **Saving Throw** для всех 6 | 2024: все спасброски выписаны в таблице (не только «владеемые») |
| Skills | `History +12, Perception +10` | |
| Resistances / Vulnerabilities | типы урона | |
| **Immunities** | сначала типы урона, затем условия, через `;` | 2024: урон и условия в одной строке |
| **Gear** | снимаемое снаряжение (можно забрать после боя) | новое; всё, что упомянуто вне Gear, — несъёмное/сверхъестественное |
| Senses | особые чувства; **Passive Perception** | |
| Languages | языки; telepathy N ft. | «None» — не понимает языков |
| **CR** | `10 (XP 5,900, or 7,200 in lair; PB +4)` | XP в логове — отдельное значение |
| **Traits** | постоянные/ситуативные особенности | Legendary Resistance (N/Day, or N+1/Day in Lair), Amphibious, Magic Resistance, Pack Tactics… |
| **Actions** | Multiattack; атаки; эффекты со спасброском; **Spellcasting** | 2024: Spellcasting — это **action** (или bonus action/reaction), «Innate Spellcasting» больше нет |
| **Bonus Actions** | отдельный раздел (новое) | |
| **Reactions** | с триггером/ответом: «_Trigger:_ … _Response:_ …» | |
| **Legendary Actions** | «Legendary Action Uses: 3 (4 in Lair)» + варианты | |

### 1.1. Нотация атак и спасбросков (2024)

- Атака: `Melee Attack Roll: +9, reach 15 ft. Hit: 12 (2d6 + 5) Bludgeoning damage. …` (также `Ranged Attack Roll: +N, range X/Y ft.`, `Melee or Ranged Attack Roll`). Новые маркеры: **_Hit:_**, **_Miss:_**, **_Hit or Miss:_**.
- Спасбросок: `Intelligence Saving Throw: DC 16, one creature within 30 feet … Failure: … Success: Half damage. Failure or Success: …`.
- «**Half damage only**» при успехе = половина урона и никаких других эффектов.
- Урон: `12 (2d6 + 5)` — фиксированное среднее или кубы; выбор на уровне игры (BG3 всегда кидает кубы).
- Grapple у монстров: «has the Grappled condition (escape DC 14)» — без спасброска, только по попаданию (если не сказано иное).

### 1.2. Хиты по размеру

| Size | Hit Die | Среднее за кость |
|---|---|---|
| Tiny | d4 | 2,5 |
| Small | d6 | 3,5 |
| Medium | d8 | 4,5 |
| Large | d10 | 5,5 |
| Huge | d12 | 6,5 |
| Gargantuan | d20 | 10,5 |

HP = кости × среднее + Con mod × кол-во костей (округл. вниз).

### 1.3. CR → XP и PB

| CR | XP | | CR | XP | | CR | XP |
|---|---|---|---|---|---|---|---|
| 0 | 0 или 10 | | 8 | 3 900 | | 20 | 25 000 |
| 1/8 | 25 | | 9 | 5 000 | | 21 | 33 000 |
| 1/4 | 50 | | 10 | 5 900 | | 22 | 41 000 |
| 1/2 | 100 | | 11 | 7 200 | | 23 | 50 000 |
| 1 | 200 | | 12 | 8 400 | | 24 | 62 000 |
| 2 | 450 | | 13 | 10 000 | | 25 | 75 000 |
| 3 | 700 | | 14 | 11 500 | | 26 | 90 000 |
| 4 | 1 100 | | 15 | 13 000 | | 27 | 105 000 |
| 5 | 1 800 | | 16 | 15 000 | | 28 | 120 000 |
| 6 | 2 300 | | 17 | 18 000 | | 29 | 135 000 |
| 7 | 2 900 | | 18 | 20 000 | | 30 | 155 000 |
| | | | 19 | 22 000 | | | |

PB по CR: 0–4 → +2; 5–8 → +3; 9–12 → +4; 13–16 → +5; 17–20 → +6; 21–24 → +7; 25–28 → +8; 29–30 → +9.
Призванные существа (stat block в заклинании) — **CR None, XP 0, PB = PB заклинателя**; часть характеристик масштабируется от уровня ячейки.

### 1.4. Ограниченное использование (Limited Usage)

| Нотация | Механика |
|---|---|
| **X/Day** | X раз; восстановление — Long Rest |
| **Recharge X–Y** | одно использование; в **начале каждого хода монстра** d6, при X–Y — снова доступно; также восстанавливается Short/Long Rest |
| **Recharge after a Short or Long Rest** | одно использование до отдыха |

### 1.5. Легендарные действия и сопротивление

- **Legendary Actions:** N использований (обычно 3; «4 in Lair»), **сразу после хода другого существа**, по одному за раз; все использования восстанавливаются **в начале хода монстра**; нельзя при Incapacitated. 2024: у многих вариантов есть ограничения «can't take this action again until the start of its next turn».
- **Legendary Resistance (N/Day[, or N+1/Day in Lair]):** при провале спасброска — выбрать успех.
- «In Lair» (в логове): отдельные XP, +1 Legendary Resistance/Action. **Lair Actions** как отдельный раздел в SRD 5.2.1 стат-блоках отсутствуют (они в MM 2025 описаны в тексте логова; в SRD — только «in lair» модификаторы).
- В SRD 5.2.1 **30** легендарных существ: Aboleth, все Adult/Ancient драконы (20), Kraken, Lich, Mummy Lord, Solar, Sphinx of Lore, Sphinx of Valor, Tarrasque, Unicorn, Vampire.

### 1.6. «Running a Monster» (официальные указания для ИИ)

1. Мощные ограниченные способности (перезаряжаемое дыхание, заклинание 1/день) — использовать **как можно раньше и чаще**.
2. Иначе — **Multiattack** каждый ход.
3. Bonus Actions, Reactions, Legendary Actions — использовать **при каждой возможности**.

Это прямой спецификатор для базового боевого ИИ; поверх — тактика (фокус слабых, контроль, отступление).

### 1.7. Снаряжение и магические предметы у монстров

- Монстр владеет своим снаряжением; Gear — то, что выпадает. Предметы вне Gear — не выпадают/не работают у игрока.
- Выдача монстру боевых магических предметов меняет его CR. Монстр с классовым тегом (Wizard) считается членом класса для Attunement.

## 2. Индекс монстров (`08_monsters_index.csv`)

- **336 строк:** 330 стат-блоков в «Monsters A–Z» (включая животных — в SRD 5.2.1 Markdown они идут общим алфавитом) + 4 стат-блока внутри заклинаний (Animated Object, Otherworldly Steed, Giant Insect, Draconic Spirit) + 2 внутри магических предметов (Giant Fly — Figurine of Wondrous Power; Avatar of Death — Mysterious Deck).
- Колонки: `name, size, type, tags, alignment, cr, xp, xp_lair, pb, ac, ac_note, hp, hit_dice, initiative, speed, legendary, legendary_resistance, source_section, md_line`.
- Распределение по типам (330): Beast 90, Dragon 45, Monstrosity 37, Fiend 29, Humanoid 26, Undead 19, Elemental 17, Fey 15, Celestial 13, Construct 10, Giant 10, Aberration 9, Plant 6, Ooze 4.
- По CR: 0 → 29; 1/8 → 19; 1/4 → 32; 1/2 → 27; 1 → 27; 2 → 42; 3 → 25; 4 → 16; 5 → 25; 6 → 11; 7 → 6; 8 → 10; 9 → 8; 10 → 6; 11 → 7; 12 → 2; 13 → 6; 14 → 3; 15 → 4; 16 → 5; 17 → 4; 19 → 1; 20 → 3; 21 → 4; 22 → 2; 23 → 3; 24 → 2; 30 → 1.
  Вывод: контента для уровней 1–8 много (≈ 260 стат-блоков CR ≤ 5), для 13+ — в основном драконы.
- **Гуманоиды-NPC** (важно для сюжета «академия магии/фехтования»): Commoner 0, Bandit 1/8, Cultist 1/8, Guard 1/8, Noble 1/8, Warrior Infantry 1/8, Priest Acolyte 1/4, Scout 1/2, Tough 1/2, Pirate 1, Spy 1, Bandit Captain 2, Berserker 2, Cultist Fanatic 2, Druid 2, Priest 2, Knight 3, Vampire Familiar 3, Warrior Veteran 3, Guard Captain 4, Tough Boss 4, Gladiator 5, Mage 6, Pirate Captain 6, Assassin 8, Archmage 12.
  **Пробел:** нет низкоуровневых магов (Mage Apprentice и др. — только в MM 2025, не SRD) и «фехтовальщиков»-дуэлянтов — для академии нужны **собственные стат-блоки** (это нормально: CR-ориентиры см. §4).

## 3. Построение столкновений (Combat Encounter Difficulty, 2024)

Новая система 2024 (без множителей за количество монстров, как в 2014 DMG):

1. **Выбрать сложность:**
   - **Low** — 1–2 страшных момента, без потерь; возможно лечение. Ориентир: один монстр с CR = уровню партии из 4.
   - **Moderate** — без ресурсов может пойти плохо; слабые выбывают, малый шанс смерти.
   - **High** — может быть летальным для одного-нескольких; нужна тактика и удача.
2. **Бюджет XP = значение из таблицы × число персонажей.**
3. **Тратить бюджет** суммой XP монстров (без превышения).

| Уровень партии | Low | Moderate | High |
|---|---|---|---|
| 1 | 50 | 75 | 100 |
| 2 | 100 | 150 | 200 |
| 3 | 150 | 225 | 400 |
| 4 | 250 | 375 | 500 |
| 5 | 500 | 750 | 1 100 |
| 6 | 600 | 1 000 | 1 400 |
| 7 | 750 | 1 300 | 1 700 |
| 8 | 1 000 | 1 700 | 2 100 |
| 9 | 1 300 | 2 000 | 2 600 |
| 10 | 1 600 | 2 300 | 3 100 |
| 11 | 1 900 | 2 900 | 4 100 |
| 12 | 2 200 | 3 700 | 4 700 |
| 13 | 2 600 | 4 200 | 5 400 |
| 14 | 2 900 | 4 900 | 6 200 |
| 15 | 3 300 | 5 400 | 7 800 |
| 16 | 3 800 | 6 100 | 9 800 |
| 17 | 4 500 | 7 200 | 11 700 |
| 18 | 5 000 | 8 700 | 14 200 |
| 19 | 5 500 | 10 700 | 17 200 |
| 20 | 6 400 | 13 200 | 22 000 |

Примеры SRD: 4 персонажа 1-го уровня, Low = 200 XP → 1 Bugbear Warrior или 2 Giant Wasp или 6 Giant Rat; 5 персонажей 3-го уровня, Moderate = 1 125 XP → 2 Druid + 9 Stirge; 6 персонажей 15-го, High = 46 800 → 2 Adult Red Dragon + 2 Fire Giant.

**Troubleshooting (официальные советы):**
- Больше 2 существ на персонажа → включать хрупких (быстро убиваемых), особенно на уровнях 1–2.
- Регулировать на лету: бегство (легче) или подкрепления (сложнее).
- CR 0 (особенно 0 XP) — редко; много мелочи → используйте рои (swarms).
- 2–3 разных стат-блока на бой — предел удобства (для ГМ; для движка не критично, но для читаемости игроком — да).
- Монстр с CR выше уровня партии может убить персонажа одним действием (Ogre CR 2 убивает мага 1 ур.).
- Особенности, которые низкоуровневая партия не может преодолеть (полёт + дальние атаки, иммунитет к немагическому…) — избегать, если уровень < CR.
- Интересность боя: перепады высот, оборонительные позиции, смешанные группы монстров, «причины двигаться» (люстры, бочки с порохом/маслом, катящиеся камни) — совпадает с философией BG3.

**Для режима битвы (PvP/PvE, мультиплеер):** XP-бюджет — удобная «стоимость отряда». Предложение: в редакторе битвы показывать сумму XP отряда vs бюджет уровня; для PvP — фиксированный бюджет на сторону.

## 4. Ориентиры для собственных стат-блоков

SRD 5.2.1 **не содержит** таблицы «Monster Statistics by CR» и процедуры создания монстров (в 5.1 SRD её тоже не было; это материал DMG). Практика: брать ближайший SRD-аналог по CR и роли и модифицировать (рефлейвор). Полезные «эталоны» по ролям: Tough/Tough Boss (громила), Scout/Spy (ловкий), Mage/Archmage (маг), Priest (саппорт), Knight/Gladiator (боец), Assassin (ассасин), Berserker (берсерк), Cultist Fanatic (культист-кастер). Для проверки баланса — симуляции (см. `12_libraries_and_engines.md`).

## 5. Чего нет в SRD (Monster Manual 2025 only — не использовать)

- Брендовые/«product identity» существа, исторически исключённые из SRD: **Beholder** (и родственные), **Mind Flayer (Illithid)**, **Githyanki/Githzerai**, **Displacer Beast**, **Carrion Crawler**, **Umber Hulk**, **Yuan-ti**, **Kuo-toa**, **Slaadi**, **Hook Horror** и др.; персональные имена (Strahd, Orcus, Tiamat, Demogorgon…) — D&D Beyond FAQ прямо говорит, что их в SRD 5.2 не будет.
- Монстры MM 2025, не вошедшие в SRD (сотни): например, большинство новых гуманоидов-NPC (Mage Apprentice, Warrior Commander и т.п.), многие демоны/дьяволы, феи. Для нашей игры — **свои существа** с оригинальными именами и стат-блоками.
- Omitted в 5.2.1 относительно 5.1 (с рекомендованными заменами): Duergar → Spy, Drow → Priest Acolyte, Deep Gnome → Scout, Lizardfolk → Scout, Orc → Tough.

## 6. Сравнение датасетов монстров

| Источник | Кол-во | Особенности | Расхождения |
|---|---|---|---|
| **SRD 5.2.1 (Markdown your5e, наш парсинг)** | 330 + 6 встроенных | эталон | PDF не указывает Initiative у **Goblin Boss** (опечатка WotC; ожидаемо +2 (12)) |
| **5e-bits 2024** (`5e-SRD-Monsters.json`, v5e-database 7.12.0) | 341 | формы оборотней/вампира разнесены по отдельным записям (Werewolf, Wolf Form…: 6 существ → 18 записей); есть `xp_in_lair` | **нет `Octopus`** (есть только Giant Octopus); нет встроенных стат-блоков заклинаний/предметов (кроме Giant Fly — тоже нет); имя «Will-o’-Wisp» с типографским апострофом; CR/HP/AC совпали с SRD у всех 322 сопоставленных по имени |
| **Open5e v2 srd-2024** (`Creature.json`) | 331 | 330 + Giant Fly; разнесены traits/actions/attacks по таблицам (CreatureAction, CreatureActionAttack) — удобно для импорта | нет призывов из заклинаний (Animated Object, Draconic Spirit, Giant Insect, Otherworldly Steed) и Avatar of Death (issue #1017) |
| **Foundry dnd5e `actors24`** | 466 файлов: 380 NPC (бестиарий SRD 5.2 по типам существ + призывы/компаньоны/существа из магпредметов), 48 premade-персонажей, 8 vehicles | каждое действие/трейт — исполняемые Activities (attack/save/damage…) + Active Effects | **лучший источник уже формализованных эффектов** монстров; использовать как образец разметки, числа сверять с SRD |

Рекомендация: **Open5e srd-2024** как первичный структурированный импорт монстров (атаки уже разобраны на to_hit/damage), с дозаполнением 5 призывов из SRD-Markdown и сверкой чисел с 5e-bits. Финальный формат — наш JSON/YAML (см. `README.md`, пайплайн).

## 7. Заметки для реализации

1. **Схема монстра** (минимум): `id, name, size, type, tags[], alignment, ac, initiative{mod,score}, hp{avg,formula}, speeds{walk,fly,swim,climb,burrow,hover}, abilities{6×{score,mod,save}}, skills{}, resist[], vuln[], immune{damage[],condition[]}, senses{darkvision,…,passive}, languages[], cr, xp, xpLair, pb, gear[], traits[], actions[], bonusActions[], reactions[], legendary{uses, usesLair, actions[]}`. Каждое action/trait — в формате «ability» нашего движка (тот же, что у заклинаний и особенностей классов — см. Foundry Activities в `12_libraries_and_engines.md`).
2. **Парсинг текстовых действий** в структуры: атаки (to-hit, reach/range, damage parts, on-hit rider) регулярны и парсятся автоматически (Open5e уже сделал); эффекты со спасброском — полуавтоматически; уникальные трейты — вручную (~30–40% требуют ручной разметки).
3. **Формы (Shape-Shifting) у оборотней/вампиров** — один монстр с несколькими формами (как в SRD), а не разные записи (как у 5e-bits).
4. **Recharge** — событие «start of turn» с d6; **Legendary Actions** — окна после ходов других существ; это должно быть заложено в машину состояний боя с первого прототипа.
5. **Масштабирование для режима битвы:** можно автоматически генерировать «элитные» версии (+HP, +атака), но лучше вручную — CR неочевиден.
