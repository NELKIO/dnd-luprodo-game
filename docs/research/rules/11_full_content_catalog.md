# 11. Полный каталог контента D&D 2024 (PHB 2024 + официальные дополнения, ориентир — BG3)

> Дата сборки: **2026-12-18**. Основные источники: https://next.dnd.su/ (метаданные списков и страниц), SRD 5.2.1 (5e-bits JSON),
> https://bg3.wiki/ (что есть в BG3). Машиночитаемые данные лежат рядом:
> `spells_full_index.csv`, `feats_index.csv`, `subclasses_index.csv`, `species_index.csv`, `backgrounds_index.csv`.
> Связанные документы: `00_legal_and_sources.md` (право, паки), `04_classes.md`, `05_species_backgrounds_feats.md`,
> `07_spellcasting.md`, `spells_index.csv` (детальные SRD-заклинания), `09_changes_2014_to_2024.md`, `10_videogame_adaptation_notes.md`.

## 0. Коротко (TL;DR)

- Каталог перечисляет **весь** игроковый контент 2024-эры: PHB 2024 и 7 официальных дополнений по состоянию на декабрь 2026.
  Всего в нём 514 заклинаний, 206 черт (feats), 86 подклассов, 41 вид (species) и 70 предысторий (backgrounds).
- В каждой строке есть флаги `in_srd` (свободно по CC-BY-4.0), `in_bg3` (есть ли аналог в BG3) и `name_has_pi_risk`
  (имя содержит бренд, сеттинг или имя персонажа WotC). Для BG3-контента есть приоритет `bg3_priority`.
- В BG3 есть 45 подклассов, 206 заклинаний и 39 черт из этого каталога. **В SRD из них только 12 подклассов, 181 заклинание
  и 9 черт.** Остальное для «BG3-паритета» придётся либо переделать в оригинальные аналоги, либо брать после юр. ревью.
- Описания в CSV — **наши краткие пересказы (EN, ≤15–20 слов)**, а не текст книг. Русские названия взяты с next.dnd.su
  как справочные. Публиковать их вместе с не-SRD контентом нельзя (см. §1).

## 1. Назначение и правовой статус

1. **Это внутренний справочник для дизайна.** Он нужен, чтобы видеть полный объём 2024-контента, приоритизировать BG3-паритет
   и проектировать движок так, чтобы любой из этих элементов можно было выразить данными.
2. **SRD-строки** (`in_srd=Y`) можно реализовывать и публиковать по CC-BY-4.0 с атрибуцией SRD 5.2.1. Используется SRD-имя
   из `srd_name`, если оно заполнено, например `Acid Arrow` вместо `Melf's Acid Arrow`. Подробности — в `00_legal_and_sources.md` §1, §3.
3. **Не-SRD строки** (`in_srd=N`: PHB вне SRD, FRHoF, EFA, RHTW, ABH, LFL, AU, WoW):
   - нельзя публично отгружать с текстом WotC и с оригинальными именами;
   - механики можно переписать своими словами и под нейтральными именами **только после юридического ревью**;
   - до ревью они живут только во внутреннем паке `packs/extended-2024/` (`00_legal_and_sources.md` §8), который не входит
     в публичную сборку;
   - лучшая стратегия — оригинальные аналоги в `packs/original/`.
4. **`name_has_pi_risk=Y`** — эвристика, а не юридическое заключение. Сюда попадают:
   - имена волшебников и персонажей: Bigby, Tasha, Mordenkainen, Elminster, Mystra и т.п.;
   - Hadar и Agathys;
   - фракции и места Forgotten Realms: Harper, Zhentarim, Lords' Alliance, Purple Dragon, Spellfire, Mythal;
   - понятия Eberron: Dragonmark, House X, Siberys, Kalashtar, Warforged, Khoravar;
   - названия Magic: the Gathering (Lorwyn, Shadowmoor, Kithkin, Flamekin, Rimekin);
   - **весь контент D&D: World of Warcraft** — это IP Blizzard, лицензия Universes Beyond.

   Стоп-лист для CI описан в `00_legal_and_sources.md` §8.3.
5. В репозитории нет скачанных HTML, PDF или текстов книг. Всё сырьё лежало только в `/tmp` (§8).

## 2. Легенда источников

| Код | Книга | Дата выхода | Тип | Заклинания | Черты | Подклассы | Виды | Предыстории |
|---|---|---|---|---:|---:|---:|---:|---:|
| SRD5.2.1 | System Reference Document 5.2.1 (CC-BY-4.0) | 2025 (5.2 — апрель 2025; 5.2.1 — исправленная) | открытый | 339* | 17* | 12* | 9* | 4* |
| XPHB | Player's Handbook (2024) | 2024-09-17 | core | 391 | 75 | 48 | 10 | 16 |
| XDMG | Dungeon Master's Guide (2024) | 2024-11-12 | core | — | — | — | — | — |
| XMM | Monster Manual (2025) | 2025-02-18 | core | — | — | — | — | — |
| EFA | Eberron: Forge of the Artificer | 2025-08 (≈19.08, не проверено) | sourcebook | 1 | 28 | 5 | 5 | 17 |
| FRHoF | Forgotten Realms: Heroes of Faerûn | 2025-11 (≈11.11) | sourcebook | 19 | 34 | 8 | 0 | 18 |
| RHTW | Ravenloft: The Horrors Within (на next.dnd.su — «RTW») | 2026 (дата не проверена) | sourcebook | 0 | 11 | 7 | 4** | 4 |
| ABH | Astarion's Book of Hungers | дата не проверена | supplement | 0 | 16 | 0 | 1** | 3 |
| LFL | Lorwyn: First Light (кроссовер с MTG) | дата не проверена | supplement | 0 | 2 | 0 | 6 | 2 |
| AU | Arcana Unleashed | 2026-09-15 | sourcebook | 33 | 29 | 8 | 0 | 10 |
| WOW | D&D: World of Warcraft (Universes Beyond, IP Blizzard) | 2026-11-17 | sourcebook | 70 | 11 | 10 | 16 | 0 |

\* SRD — это подмножество строк XPHB с флагом `in_srd=Y`, отдельных строк у него нет.
\** Dhampir записан как `RHTW;ABH` (печатается в обеих книгах).

- **Не включено:**
  - XDMG и XMM: монстры собраны в `08_monsters_index.csv`, магические предметы — в `magic_items_index.csv`;
  - DM-книга Forgotten Realms: Adventures in Faerûn;
  - Unearthed Arcana и «DnDBeyond Drops» (код 314 на next.dnd.su);
  - homebrew: группа «Ennin» на next.dnd.su;
  - сторонний контент: Pugilist, Cosmic Patron, Warrior of the Serpent, Battlerager / Wild Magic barbarian в разделе homebrew.
- Внутренние коды next.dnd.su источников: 301 XPHB, 304 FRHoF, 306 EFA, 308 ABH, 309 LFL, 313 RHTW, 315 AU, 318 WOW.

## 3. Файлы и колонки

| Файл | Строк | Ключевые колонки |
|---|---:|---|
| `spells_full_index.csv` | 514 | name_en, name_ru, srd_name, level, school, casting_time, ritual, concentration, classes, source, in_srd, in_bg3, name_has_pi_risk, summary, bg3_priority |
| `feats_index.csv` | 206 | name_en, name_ru, category, prerequisite, repeatable, source, in_srd, in_bg3, name_has_pi_risk, summary, bg3_priority |
| `subclasses_index.csv` | 86 | class_en, class_ru, subclass_en, subclass_ru, source, in_srd, in_bg3, name_has_pi_risk, level_gained, role_tags, key_features_summary, bg3_priority |
| `species_index.csv` | 41 | name_en, name_ru, source, in_srd, in_bg3, size, speed, creature_type, lineages_subchoices, key_traits_summary, name_has_pi_risk |
| `backgrounds_index.csv` | 70 | name_en, name_ru, source, in_srd, in_bg3, name_has_pi_risk, ability_scores, origin_feat, skills, tool, bg3_note |

Соглашения:

- **`in_bg3`**. BG3 построен на правилах 5e-2014, поэтому «есть в BG3» всегда значит «есть 2014-версия». Значения:
  - `Y-2014` — есть у игрока (как заклинание, черта, подкласс, вид или предыстория). Учтены и переименования:
    Branding Smite→Shining Smite, Bone Chill→Chill Touch, Enhance Leap→Jump, Colour Spray→Color Spray,
    Wildheart, Valour, Way of the Four Elements, Draconic Bloodline, Shadow Magic≈Shadow Sorcery, Bladesinging.
  - `NPC` — есть только у NPC, на предмете или в сюжете: Mind Spike, Finger of Death, Power Word Kill, True Resurrection.
  - `N` — в BG3 нет.
  - Близкие аналоги помечены в summary/notes: Speedy≈Mobile, Artisan≈Guild Artisan, Musician≈Performer (слабый аналог).
- **`bg3_priority`**: `1` — есть в BG3; `2` — PHB 2024, в BG3 нет; `3` — прочие дополнения.
- **`classes`** (заклинания): классы D&D по алфавиту. Классы из книги WoW идут с префиксом `WoW:`:
  Mage, Priest, Hunter, Demon Hunter, Evoker, Death Knight, Druid, Paladin, Warlock.
- **`casting_time`**:
  - у SRD-заклинаний — точное значение из 5e-bits; длинные триггеры сокращены до `Bonus Action (trigger)` / `Reaction`;
  - у дополнений — с их страниц;
  - у не-SRD заклинаний PHB — только категория фильтра next.dnd.su: Action / Bonus Action / Reaction.
- **`ritual` / `concentration`** взяты из фильтров next.dnd.su. Всего 34 ритуала и 204 заклинания с концентрацией.
- **`level_gained`** = 3 у всех подклассов 2024: в 2024 все классы берут подкласс на 3-м уровне.
- **`role_tags`** — наша дизайн-оценка: tank, striker, control, support, healer, caster, skirmisher, summoner, utility, face.

## 4. Сводка количеств

| Категория | Всего | В SRD | В BG3 (`Y-2014`) | PI-риск имени |
|---|---:|---:|---:|---:|
| Заклинания | 514 | 339 | 206 (+4 `NPC`) | 105 (70 из них — WoW) |
| Черты (feats) | 206 | 17 | 39 | 48 |
| Подклассы | 86 | 12 | 45 | 12 |
| Виды (species) | 41 | 9 | 7 | 23 |
| Предыстории | 70 | 4 | 9 | 39 |

- **Заклинания по уровням (0–9):** 36 / 83 / 84 / 72 / 57 / 65 / 40 / 28 / 25 / 24.
- **В BG3 по уровням (0–6):** 23 / 52 / 41 / 33 / 21 / 17 / 19. Заклинаний 7–9 уровней у игроков BG3 нет, потому что кап — 12-й уровень.
- **Черты по категориям:**

  | Категория | Всего | Распределение по книгам |
  |---|---:|---|
  | Origin | 38 | XPHB 10, FRHoF 8, AU 10, ABH 3, WOW 3, RHTW 2, LFL 2 |
  | General | 103 | XPHB 43, AU 15, EFA 14, FRHoF 13, ABH 10, WOW 8 |
  | Fighting Style | 11 | XPHB 10, AU 1 |
  | Epic Boon | 32 | XPHB 12, FRHoF 13, ABH 3, AU 3, EFA 1 |
  | Dragonmark | 13 | EFA |
  | Dark Gift | 9 | RHTW |

## 5. Подклассы 2024 по классам

Обозначения: `SRD` — входит в SRD 5.2.1; `BG3` — есть 2014-версия или аналог в BG3.

| Класс | Подклассы |
|---|---|
| Artificer (Артефактор) | Alchemist [EFA], Armorer [EFA], Artillerist [EFA], Battle Smith [EFA], Cartographer [EFA], Reanimator [RHTW] |
| Barbarian (Варвар) | Path of the Berserker [XPHB, SRD, BG3], Path of the Wild Heart [XPHB, BG3], Path of the World Tree [XPHB], Path of the Zealot [XPHB], Path of the Elements [WOW], Path of the Spirit Guardian [WOW] |
| Bard (Бард) | College of Dance [XPHB], College of Glamour [XPHB, BG3], College of Lore [XPHB, SRD, BG3], College of Valor [XPHB, BG3], College of the Moon [FRHoF], College of Spirits [RHTW] |
| Cleric (Жрец) | Life Domain [XPHB, SRD, BG3], Light Domain [XPHB, BG3], Trickery Domain [XPHB, BG3], War Domain [XPHB, BG3], Knowledge Domain [FRHoF, BG3], Grave Domain [RHTW], Arcana Domain [AU], Discipline Domain [WOW], Shadow Domain [WOW] |
| Druid (Друид) | Circle of the Land [XPHB, SRD, BG3], Circle of the Moon [XPHB, BG3], Circle of the Sea [XPHB], Circle of the Stars [XPHB, BG3] |
| Fighter (Воин) | Battle Master [XPHB, BG3], Champion [XPHB, SRD, BG3], Eldritch Knight [XPHB, BG3], Psi Warrior [XPHB], Banneret [FRHoF], Arcane Archer [AU, BG3] |
| Monk (Монах) | Warrior of Mercy [XPHB], Warrior of Shadow [XPHB, BG3], Warrior of the Elements [XPHB, BG3], Warrior of the Open Hand [XPHB, SRD, BG3], Warrior of the Mystic Arts [AU], Warrior of Mystic Brews [WOW] |
| Paladin (Паладин) | Oath of Devotion [XPHB, SRD, BG3], Oath of Glory [XPHB], Oath of Vengeance [XPHB, BG3], Oath of the Ancients [XPHB, BG3], Oath of the Noble Genies [FRHoF], Oath of the Holy [WOW] |
| Ranger (Следопыт) | Beast Master [XPHB, BG3], Fey Wanderer [XPHB], Gloom Stalker [XPHB, BG3], Hunter [XPHB, SRD, BG3], Winter Walker [FRHoF], Hollow Warden [RHTW] |
| Rogue (Плут) | Arcane Trickster [XPHB, BG3], Assassin [XPHB, BG3], Soulknife [XPHB], Thief [XPHB, SRD, BG3], Scion of the Three [FRHoF], Phantom [RHTW], Swashbuckler [WOW, BG3] |
| Sorcerer (Чародей) | Aberrant Sorcery [XPHB], Clockwork Sorcery [XPHB], Draconic Sorcery [XPHB, SRD, BG3], Wild Magic Sorcery [XPHB, BG3], Spellfire Sorcery [FRHoF], Shadow Sorcery [RHTW, BG3] |
| Warlock (Колдун) | Archfey Patron [XPHB, BG3], Celestial Patron [XPHB], Fiend Patron [XPHB, SRD, BG3], Great Old One Patron [XPHB, BG3], Undead Patron [RHTW], Vestige Patron [AU] |
| Wizard (Волшебник) | Abjurer [XPHB, BG3], Diviner [XPHB, BG3], Evoker [XPHB, SRD, BG3], Illusionist [XPHB, BG3], Bladesinger [FRHoF, BG3], Conjurer [AU, BG3], Enchanter [AU, BG3], Necromancer [AU, BG3], Transmuter [AU, BG3] |
| Death Knight (класс WoW) | Blood, Frost, Unholy — «специализации» [WOW] (детали не разобраны, см. §9) |

**Подклассы BG3, у которых нет 2024-версии** (11):

| Класс | Подклассы |
|---|---|
| Barbarian | Path of the Giant, Wild Magic |
| Bard | College of Swords |
| Cleric | Nature, Tempest, Death Domain |
| Druid | Circle of Spores |
| Paladin | Oathbreaker, Oath of the Crown |
| Ranger | Swarmkeeper |
| Sorcerer | Storm Sorcery |
| Warlock | Hexblade |
| Monk | Drunken Master (ближайший 2024-аналог — WoW Mystic Brews) |

Для паритета с BG3 эти подклассы придётся проектировать как оригинальные.

**Подклассы PHB 2024, которых нет в BG3** (12, `bg3_priority=2`):

| Класс | Подклассы |
|---|---|
| Barbarian | World Tree, Zealot |
| Bard | Dance |
| Druid | Sea |
| Fighter | Psi Warrior |
| Monk | Mercy |
| Paladin | Glory |
| Ranger | Fey Wanderer |
| Rogue | Soulknife |
| Sorcerer | Aberrant, Clockwork |
| Warlock | Celestial |

## 6. Шортлист реализации по приоритету BG3

### 6.1. MVP / демо-срез: только SRD, публикуемо

| Что | Состав | Фильтр в CSV |
|---|---|---|
| Подклассы | 12 SRD — все они есть в BG3. Для демо хватит 4–6: Champion, Thief, Evoker, Life Domain, Berserker, Hunter | `in_srd=Y` |
| Заклинания | Пересечение SRD и BG3 на уровнях 0–3: **129** (19 / 45 / 39 / 26). Для демо достаточно 30–40 «иконных»: Fire Bolt, Eldritch Blast, Sacred Flame, Magic Missile, Shield, Cure Wounds, Healing Word, Bless, Guiding Bolt, Thunderwave, Sleep, Hold Person, Misty Step, Spiritual Weapon, Scorching Ray, Web, Fireball, Counterspell, Haste, Spirit Guardians, Lightning Bolt, Hypnotic Pattern | `in_srd=Y` и `in_bg3=Y-2014` и `level<=3` |
| Черты | 9 из SRD и BG3: Alert, Magic Initiate, Savage Attacker, Skilled, Ability Score Improvement, Archery, Defense, Great Weapon Fighting, Two-Weapon Fighting. Плюс Grappler (SRD) | — |
| Виды | 9 SRD. Из них 7 есть в BG3, Goliath и Orc — новые | — |
| Предыстории | 4 SRD: Acolyte, Criminal, Sage, Soldier | — |

### 6.2. Веха «BG3-паритет»: внутренняя сборка

Количества указаны как «всего (из них SRD)».

**Подклассы: 45 (12).**
- 33 не-SRD: юр. ревью или оригинальные аналоги.
- Плюс 11 BG3-only подклассов из §5 — оригинальный дизайн.

**Заклинания: 206 (181).**
- 6 SRD-заклинаний идут под SRD-именами: Hideous Laughter, Acid Arrow, Black Tentacles, Resilient Sphere,
  Freezing Sphere, Irresistible Dance.
- **25 не-SRD заклинаний из BG3** требуют оригинальных аналогов:
  - заговоры: Blade Ward, Friends, Thorn Whip, Toll the Dead;
  - смайты: Thunderous, Wrathful, Blinding, Staggering, Banishing;
  - Hail of Thorns, Lightning Arrow, Conjure Barrage, Compelled Duel, Crusader's Mantle, Elemental Weapon;
  - Armor of Agathys, Arms of Hadar, Hunger of Hadar;
  - Witch Bolt, Cloud of Daggers, Crown of Madness, Feign Death, Grasping Vine, Destructive Wave, Arcane Gate.
- BG3-only: Booming Blade, Shadow Blade, Bursting Sinew, Warden of Vitality — тоже оригинальные аналоги.

**Черты: 39 (9).**
- 30 не-SRD: Lucky, Tough, Tavern Brawler, Great Weapon Master, Sharpshooter, Polearm Master, Sentinel,
  War Caster, Resilient и др.
- Это самая «болезненная» зона для билдостроения. Нужны свои черты с похожими ролями.

**Виды: 7 (7).**
- Аналогов 2024 нет у Half-Elf, Half-Orc и Githyanki (у последнего ещё и PI-риск).
- Drow в 2024 — линия Elf (SRD).

**Предыстории: 9 (4).**

### 6.3. После паритета

Добираем по `bg3_priority=2` (PHB 2024 вне BG3). Дополнения с `bg3_priority=3` — только как вдохновение для оригинального контента.

## 7. Заметные отличия 2024 от BG3 (2014)

| Тема | BG3 (5e-2014 + хоумрулы Larian) | D&D 2024 | Следствие для нас |
|---|---|---|---|
| Уровень подкласса | Cleric/Warlock/Sorcerer — 1, Wizard/Druid — 2, прочие — 3 | все — 3 | UI выбора подкласса один для всех классов |
| Характеристики и происхождение | бонусы от расы (в BG3 гибкие +2/+1) | бонусы от предыстории (+2/+1 или +1/+1/+1 из 3 указанных) + Origin feat | предыстория — полноценный механический выбор |
| Черты | 2014-версии: GWM/Sharpshooter −5/+10, полные черты без +1 | 4 категории; General почти всегда даёт +1 к характеристике; GWM даёт +PB к урону | баланс черт 2024 ровнее |
| Оружие | weapon actions BG3 (Cleave, Lacerate…) | Weapon Mastery (8 свойств) | мастерство из SRD заменяет weapon actions |
| Смайты | Divine Smite — классовое умение; смайты — бонусные действия до атаки | Divine Smite — заклинание; все смайты — бонусное действие после попадания | реакция на попадание, мгновенный каст |
| Переработанные заклинания | — | Conjure Animals / Woodland Beings / Minor Elementals — зональные эффекты, а не призыв стат-блоков; Counterspell — спасбросок Con; Chill Touch — ближний; True Strike — атака оружием; Hunter's Mark — урон силой (force); Sleep и Color Spray — со спасброском; Spiritual Weapon — на концентрации; Branding Smite→Shining Smite; Feeblemind→Befuddlement | старые конфигурации BG3 не переносить механически |
| Виды | Half-Elf, Half-Orc, Githyanki, Drow — отдельные расы | Half-Elf и Half-Orc убраны; Drow — линия Elf; новые Aasimar, Goliath, Orc | — |
| Уровни заклинаний | кап 12-го уровня персонажа, заклинания до 6-го круга | до 9-го круга (55 заклинаний 7–9 кругов в PHB, 77 — со всеми дополнениями) | заклинания 7–9 кругов — поздняя фаза |
| Эксклюзивы BG3 без версии 2024 | подклассы из §5; заклинания Booming Blade, Shadow Blade и др. | — | оригинальный дизайн |

## 8. Как построены CSV

Сырьё скачивалось 2026-12-18 только во временную папку `/tmp/luprodo_rules_scripts/catalog/`. В репозиторий оно не попадает.
Скрипты лежат в `/tmp/luprodo_rules_scripts/` и запускаются через `python3 -I`: `next_extract.py`, `next_filters2.py`,
`next_subclasses.py`, `page_text.py`, `build_catalog.py` и модули кратких описаний `sum_*.py`.
Сборщик `build_catalog.py`, `compact_supp.py` и модули наших пересказов `sum_*.py` скопированы в `sources/scripts/catalog/`
(скраперы `next_*.py` / `page_text.py` намеренно не сохранены — массовое извлечение с next.dnd.su в репозитории не держим).

**next.dnd.su:**

| Страница | Что взято |
|---|---|
| `/spells/` | 514 карточек из `window.LIST`: title, title_en, level, school, filter_class, filter_source, filter_ritual, filter_concentration, filter_casttime |
| `/feats/` | 206 карточек: category, requires, source |
| `/backgrounds/` | 70 записей: `data-search` + `window.filterItems` (abilities, skills, tools, feat) |
| `/species/` | 41 ссылка |
| `/class/` | 13 страниц классов; подклассы из `class__subclass__holder`, источники из `document.subclassSources`, homebrew-группа отсечена через `document.subclassGrouping` |
| 11 страниц классов WoW | — |
| 123 страницы заклинаний дополнений | время сотворения и первые ~200 символов описания — для наших пересказов |
| 131 страница черт дополнений | пререквизиты и суть |
| 41 страница видов | размер, скорость, тип существа, названия особенностей |

**SRD 5.2.1:** `sources/5e-bits_5e-srd-api/.../2024/en/5e-SRD-Spells.json`, 339 заклинаний. С ним сопоставлены все 339 SRD-заклинаний,
0 расхождений; 17 переименований SRD учтены через `srd_name`. Списки SRD-черт, подклассов, видов и предысторий
сверены с `00_legal_and_sources.md` §3.

**bg3.wiki:**
- Spells и List of all spells — разделы Cantrips и Level 1–6 → `Y-2014`; Level 9, NPC и Item → `NPC`;
- Feats;
- Classes и Subclasses (с подклассами патча 8);
- Races;
- Backgrounds.

**Описания:**
- PHB-заклинания и PHB-черты — пересказ по нашему знанию правил 2024;
- дополнения — пересказ по фрагментам страниц;
- всё на английском, без цитат.

**Русские названия** взяты как есть с next.dnd.su. Это перевод сообщества, а не официальный: для публичной RU-локализации
SRD нужен наш собственный перевод (`glossary_ru_en.md`).

**Пересборка:**
```
python3 -I /tmp/luprodo_rules_scripts/build_catalog.py docs/research/rules
```
Требует наличия `/tmp`-кэша. Если кэша нет, перескачать страницы по списку выше.

## 9. Непроверенное (Unverified)

**Английские названия подклассов WoW** восстановлены по русским заголовкам и URL-слагам. Точное написание в книге не проверено:
- Path of the Elements, Path of the Spirit Guardian;
- Discipline Domain, Shadow Domain;
- Warrior of Mystic Brews;
- Oath of the Holy.

**Классы WoW:**
- У специализаций Death Knight (Blood / Frost / Unholy) пустой `level_gained`, особенности не разобраны.
- Классы Demon Hunter и Evoker (WoW) есть в списках классов заклинаний, но их страниц и подклассов на next.dnd.su не нашли.
- Сопоставление id 24–35 с классами WoW проверено выборочно: Bonestorm → Death Knight, Frost Nova → Mage, Eye Beam → Demon Hunter,
  Living Flame → Evoker, Moonfire → Druid, Holy Nova → Priest, Curse of Agony → Warlock, Consecration → Paladin,
  Explosive Trap → Hunter.

**Названия и даты:**
- Banneret (FRHoF): возможно, в книге он печатается как «Purple Dragon Knight (Banneret)».
- Даты выхода RHTW, ABH и LFL не проверены. EFA и FRHoF указаны по памяти с точностью до месяца.

**Описания:**
- Пересказы заклинаний и черт из дополнений (особенно WoW и AU) сделаны по первым ~200 символам страницы.
  Детали за пределами фрагмента могут отсутствовать или быть упрощены.
- PHB-описания сверены по памяти, а не построчно с книгой.

**Черты:**
- `repeatable` у черт дополнений выставлен `N` по умолчанию, не проверено.
- Пререквизиты черт дополнений переведены вручную с русского.

**Заклинания:** `casting_time` у 52 не-SRD заклинаний PHB — это категория, а не точная формулировка триггера.

**Предыстории:**
- `tool` пуст у House Agent, House Cannith Heir и Cosmic Dawn Experiment.
- `origin_feat` пуст у Mist Wanderer: фильтр next.dnd.su даёт id 0, вероятно это выбор.
- Для Magic Initiate у Acolyte, Guide и Sage список (Cleric / Druid / Wizard) проставлен по памяти.

**Сопоставления с BG3** — наша оценка близости механик:
- `Y-2014` для аналогов: Speedy≈Mobile, Artisan≈Guild Artisan, Shadow Sorcery≈Shadow Magic, Swashbuckler из книги WoW;
- Find Steed в разделах bg3.wiki не найден, поэтому стоит `N`.

**Прочее:**
- `name_has_pi_risk` и `role_tags` — дизайн- и юр-эвристика, а не заключение.
- Варианты видов WoW (Human, Elf, Dwarf, Gnome, Orc) в RU называются так же, как в PHB, и различаются только `name_en` с пометкой «(WoW)».
