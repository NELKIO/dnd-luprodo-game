# Правила D&D 2024 в машиночитаемом виде — база знаний для разработчиков

> Ресерч «нулевого этапа» (2026-12-18) для LUPRODO DnD (см. `../../VISION.md`).
> Язык документов — русский; канонические термины — английские (как в SRD), русский — в скобках; канон RU-терминов — `glossary_ru_en.md`.
> Основа — **SRD 5.2.1** (CC-BY-4.0). Всё, что вне SRD, помечено и вынесено в отдельный каталог.
>
> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC,
> available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
> International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## 1. Индекс

| Файл | Что внутри | Для кого |
|---|---|---|
| [`00_legal_and_sources.md`](00_legal_and_sources.md) | Лицензия SRD 5.2.1 и точная атрибуция; что в SRD, а что только в PHB/DMG/MM; красные флаги (товарные знаки, PI, BG3, 5etools, dnd.su); оценка датасетов; как это сделали Solasta/Foundry/BG3; **структура контент-паков** (core-srd / original / extended) | все, особенно перед релизом |
| [`01_core_mechanics.md`](01_core_mechanics.md) | характеристики, D20 Tests, Advantage, PB, навыки, Heroic Inspiration, свет/зрение/чувства, объекты, перенос веса, движение и прыжки, опасности, путешествия, окружение, яды/ловушки, отдых | движок правил |
| [`02_combat.md`](02_combat.md) | порядок боя, инициатива и Surprise 2024, экономика хода, **все 12 действий 2024** (Influence, Magic, Study, Search, Utilize…), движение/сетка, **Unarmed Strike: Grapple/Shove 2024**, атака/укрытия/OA, Light+Nick, Weapon Mastery, урон/крит/сопротивления, 0 HP и death saves, концентрация; машина состояний боя | боевая система |
| [`03_conditions.md`](03_conditions.md) | 15 состояний (точные эффекты), **Exhaustion 2024**, матрица эффектов для движка, модель экземпляров состояний | боевая система, UI |
| [`04_classes.md`](04_classes.md) | 12 классов: базовые черты, таблицы 1–20, все особенности, SRD-подклассы, Metamagic, Eldritch Invocations; таблицы ячеек (full/half/Pact); мультикласс; ресурсы и трудные особенности | билдостроение |
| [`05_species_backgrounds_feats.md`](05_species_backgrounds_feats.md) | создание персонажа 2024, 9 видов (все трейты и линии), 4 предыстории, 17 feats, «Creating a Background», что только в PHB | билдостроение |
| [`06_equipment.md`](06_equipment.md) + [`magic_items_index.csv`](magic_items_index.csv) | 38 видов оружия с мастерством, свойства, доспехи, инструменты, снаряжение для CRPG, крафт; правила магпредметов; индекс 258 магпредметов (редкость, настройка, заряды, сложность реализации) | инвентарь, лут |
| [`07_spellcasting.md`](07_spellcasting.md) + [`spells_index.csv`](spells_index.csv) | правила магии 2024 (подготовка, ячейки, 1 слот за ход, ритуалы, компоненты, концентрация, зоны), трудные заклинания, топ для MVP; **339 заклинаний SRD** (уровень, школа, время, дистанция, компоненты, длительность, концентрация, классы, атака/спасбросок, урон, масштабирование, зона) | магия |
| [`08_monsters_notes.md`](08_monsters_notes.md) + [`08_monsters_index.csv`](08_monsters_index.csv) | анатомия стат-блока 2024, CR/XP/PB, Recharge/Legendary, «Running a Monster», **построение боёв 2024 (XP-бюджет)**; индекс 336 стат-блоков (размер, тип, CR, XP, AC, HP, инициатива, скорость, легендарность) | бестиарий, баланс, режим битвы |
| [`09_changes_2014_to_2024.md`](09_changes_2014_to_2024.md) | что изменилось против 2014/SRD 5.1 (база BG3 и старых библиотек) — по официальному гайду WotC | все, кто смотрит на BG3/старый код |
| [`10_videogame_adaptation_notes.md`](10_videogame_adaptation_notes.md) | 28 «трудных для компьютера» правил и решения BG3/Solasta; слои правил (core / adapt / homerule) | геймдизайн |
| [`11_full_content_catalog.md`](11_full_content_catalog.md) + `subclasses_index.csv`, `feats_index.csv`, `spells_full_index.csv`, `species_index.csv`, `backgrounds_index.csv` | **внутренний каталог полного контента 2024** (PHB 2024 + дополнения) с RU/EN названиями, краткими механиками своими словами, флагами `in_srd`, `in_bg3`, PI-риском и приоритетом BG3 | геймдизайн, планирование (не для публичной поставки) |
| [`12_libraries_and_engines.md`](12_libraries_and_engines.md) | библиотеки (кубики/seeded RNG, движки 5e, симуляторы, конструкторы, калькуляторы), **модель Activities Foundry** и предлагаемая TS-схема способностей; рекомендации «взять vs написать» | архитектура кода |
| [`glossary_ru_en.md`](glossary_ru_en.md) | ≈450 терминов EN↔RU по next.dnd.su / RU PHB 2024 с пометками расхождений; статус русских источников; приложения A–F (≈1400 названий SRD-контента — **внутренний справочник, удалить/сократить до публикации репозитория**, см. `00` §6) | локализация, все |
| [`sources/`](sources/) | загруженные первоисточники и датасеты (≈ 83 МБ) + [`SOURCES_AND_LICENSES.md`](sources/SOURCES_AND_LICENSES.md) + [`fetch_sources.sh`](sources/fetch_sources.sh) | импорт данных |

## 2. Главные выводы

1. **SRD 5.2.1 — последняя версия** (декабрь 2026), CC-BY-4.0, безотзывна; этого достаточно для полноценной CRPG на правилах 2024 (прецедент — Solasta II). Ограничение — 1 подкласс на класс, 9 видов, 4 предыстории, 17 feats, 339 заклинаний, 330 монстров; остальное — наш оригинальный контент (или внутренний extended-пак).
2. **Готовые датасеты 2024 есть и хорошие** — писать парсер PDF с нуля не нужно: 5e-bits (MIT, полные классы/уровни/заклинания), Open5e (структурированные монстры), Foundry dnd5e (исполняемая модель эффектов). Между ними есть мелкие расхождения — сверять со SRD-текстом.
3. **Исполняемую модель эффектов** стоит проектировать по мотивам Foundry Activities (attack / save / damage / heal / utility / summon / …) — это уже проверенное разложение текстовых правил в данные.
4. Многие «очевидные» решения BG3 — правила **2014** или хоумрулы; см. `09` и `10` прежде чем копировать поведение.
5. **Полный контент 2024** (PHB 2024 + 7 дополнений по next.dnd.su) — во внутреннем каталоге `11` + CSV: 514 заклинаний, 206 черт, 86 подклассов, 41 вид, 70 предысторий. Для «BG3-паритета» вне SRD остаются 33 подкласса, 25 заклинаний и 30 черт (+11 BG3-only подклассов без версии 2024) — юр. ревью или оригинальные аналоги; поставка через раздельные паки (`00` §8).

## 3. Рекомендуемый пайплайн данных

```
            ┌─────────────────────────── источники (sources/, закреплённые коммиты) ───────────────────────────┐
            │ SRD_CC_v5.2.1.pdf ─► your5e Markdown (текст, эталон)        Foundry packs/_source/*24 (эффекты)   │
            │ 5e-bits src/2024/en (классы, уровни, особенности, заклинания, предметы, feats, виды)             │
            │ Open5e srd-2024 (монстры: actions/attacks/traits; перекрёстная проверка заклинаний/предметов)     │
            └───────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                                                            ▼
  tools/rules-import (TypeScript, node):  1) extract  →  2) normalize to our schema  →  3) cross-check  →  4) enrich effects
                                                            ▼
  data/packs/core-srd521/*.json  (каждая запись: id, pack, source, license, name{en,ru}, text{en,ru}, mechanics{...}, abilities[...])
                                                            ▼
  validators (Zod/JSON Schema) + golden tests из примеров SRD + отчёт расхождений  →  движок правил (engine/) + i18n
```

Шаги подробно:

1. **Extract.** Читать JSON-датасеты как есть (без сетевых API, из `sources/`). Текстовые описания брать из 5e-bits (у 2024 magic items `desc` — массив Markdown со встроенными таблицами) и сверять с your5e Markdown.
2. **Normalize.** Единая схема (TypeScript-типы + Zod/JSON Schema): `Spell`, `ClassDef`/`ClassLevel`/`Feature`, `Subclass`, `Species`/`Trait`, `Background`, `Feat`, `Item`/`Weapon`/`Armor`/`MagicItem`, `Monster`, `Condition`, `Rule`. Обязательные поля пака/источника/лицензии — `00_legal_and_sources.md` §8.2.
3. **Cross-check** (скрипт-дифф): множества имён и ключевые числа между 5e-bits, Open5e, Foundry и SRD-Markdown (уровень/школа/концентрация/ритуал/классы заклинаний; CR/HP/AC/XP монстров; стоимость/вес/свойства оружия). Известные расхождения уже перечислены в `sources/SOURCES_AND_LICENSES.md`, `08_monsters_notes.md` §6 и отчётах `07`, `05`, `06`.
4. **Enrich effects** (самая трудоёмкая часть): перевести текст в исполняемые `abilities[]` (activation, cost/uses/recovery, range/target/area, steps: attack | save | damage | heal | applyCondition | move | summon | modify…). Автоматически переносить из Foundry `activities` (для 2024-паков SRD они есть почти у всех заклинаний, особенностей классов, feats, предметов и монстров) → ручная доводка. Порядок — по приоритетам MVP (`07` топ-заклинаний, BG3-приоритет из `11`).
5. **Golden tests.** Примеры из самого SRD как тесты: порядок урона (28 Fire → 23 → 11 → 22), Passive Perception 14/19, бюджеты встреч (4×L1 Low = 200 XP), Death Saves (nat 1 = 2 провала), Exhaustion −2/−5, Concentration DC max(10, ½)≤30, Grapple DC 8+Str+PB и т.д.
6. **Localization.** `glossary_ru_en.md` → i18n-ключи терминов; RU-тексты SRD — **наш перевод** (LLM-черновик + вычитка), с атрибуцией и пометкой «translated/adapted».
7. **Обновления.** `sources/fetch_sources.sh latest` → повторный импорт → дифф-отчёт. Следить за новыми версиями SRD (5.2.2/5.3) на https://www.dndbeyond.com/srd.

## 4. Открытые вопросы (для владельца/архитектора)

- Сетка (5 ft клетки) или свободное движение в метрах (как BG3)? Влияет на дистанции, AoE, OA, сеть, ИИ.
- Насколько «строгий» режим правил в PvP-битве: только core SRD, или с хоумрулами BG3 (высота ±2, Shove бонусом, поверхности)?
- Лицензия кода движка (MIT / Apache-2.0 / GPL) и лицензия оригинального контента (CC-BY-SA? проприетарная для арта?).
- Использовать ли extended-пак (механики PHB вне SRD) в публичных сборках — требует юридической оценки (`00` §2, §8).
- Кап уровня кампании (BG3 — 12) и нужны ли 7–9 уровни заклинаний в режиме битвы.
