# 12. Библиотеки, движки правил и модель Activities (Foundry dnd5e)

> Статус: ресёрч на 2026-12-18. Метаданные репозиториев (лицензия, звёзды, дата последнего push)
> сняты через `gh api` и `npm view` в этот день. Это **факты, а не юридическая консультация**.
> Локальные исходники лежат в `docs/research/rules/sources/` (см. `00_legal_and_sources.md`).

## 0. TL;DR

| Область | Решение | Почему |
|---|---|---|
| Кости (dice) | **Пишем своё**: PRNG + маленький парсер формул (около 300–500 строк). Эталон для сверки и тестов: `roll-parser` (MIT) | Нужны детерминизм для lockstep и реплеев, переносимость между языками (сервер или клиент могут быть не на TS) и неизменный поток при обновлении зависимостей |
| Визуальные 3D-кости | Опционально: `@3d-dice/dice-box-threejs` (MIT), умеет анимировать заранее заданный результат | Сервер бросает, клиент только анимирует |
| Движок правил (rules engine) | **Пишем своё**: data-driven, концепции берём из Foundry dnd5e Activities + Active Effects, добавляем систему триггеров и реакций (у Foundry её нет) | Готового TS-движка правил 2024 с подходящей лицензией и качеством нет |
| Данные | Импорт из **Foundry dnd5e `packs/_source/*24`** (структура механик) + **5e-bits 2024 JSON** (чистые поля и текст) + SRD 5.2.1 Markdown (канон текста) → наш формат + ручной слой overrides | Только у Foundry механики уже разложены на activities и effects. Данные CC-BY-4.0, код MIT |
| Тестовый оракул | `mischief-dev/opendm-engine` (MIT + CC-BY): Rules IR и детерминированный боевой автомат на Python | Можно прогонять одни и те же seeded-сценарии и сверять результаты |
| Калькулятор сложности энкаунтера | Пишем сами (около 30 строк): таблица XP Budget из SRD 5.2.1 | Правило 2024 тривиально, множителей 2014 больше нет |
| Билдер персонажа | Пишем сами; UX и валидацию подсматриваем у Borealis (MIT/Apache) и HeroQuill (MIT) | Нужен BG3-подобный UX и наш формат данных |

**Красные флаги**: данные 5etools (код MIT, но в данных полный текст PHB/MM/DMG); проекты с сеттингом
Forgotten Realms; AGPL-код (montecrit, libsrd5) можно изучать только как идеи; репозитории без лицензии
(srd5-game, project-crpg, dnd-app) тоже только как идеи; иконки `icons/...` в паках Foundry
(ассеты ядра Foundry VTT); в репозитории мода Solasta лежат проприетарные DLL игры.

---

## 1. Кости: парсеры, роллеры, PRNG

### 1.1 Требования проекта

1. **Детерминизм (determinism)**: один и тот же seed и одна и та же последовательность запросов дают одни и те же броски.
   Это нужно для lockstep или проверки на сервере, для реплеев боёв, юнит-тестов правил и Monte Carlo-балансировки.
2. **Инъекция RNG (injectable RNG)** в каждый бросок. Глобального синглтона быть не должно: на сервере идут несколько матчей параллельно.
3. **Сохранение и восстановление состояния RNG** (save/resume) вместе с сейвом игры.
4. **Структурированный результат**: дерево с подытогами для боевого лога (BG3-style «1d20 (14) + 5 = 19 против AC 16»).
5. Нотация, которой хватает для SRD 5.2: `NdM`, `+/-` константы и `@`-переменные, `2d20kh1`/`kl1` (преимущество и помеха),
   удвоение костей при крите, минимум на кости (например, «считать 1 и 2 как 3» у Great Weapon Fighting),
   переброс, `max(...)`/`min(...)`/`floor(...)`. Взрывающиеся кости и пулы успехов **не нужны**.
6. Без побочного неуправляемого распределения: `% sides` даёт смещение, нужна rejection sampling.

### 1.2 Кандидаты

| Пакет | Язык | Лицензия | Активность | Seeded RNG | Нотация | Комментарий |
|---|---|---|---|---|---|---|
| [`roll-parser`](https://github.com/edloidas/roll-parser) (edloidas) | TS | MIT | push 2026-11-09, v3.4.0, 15★ | **Да**: `SeededRNG` (xoshiro128**, сид через cyrb128), `{ seed }` или `{ rng }` на каждый вызов, `rng.state()` для save/resume, `createMockRng` для тестов | Полная (kh/kl, exploding, reroll, min/max clamp, crit-пороги, переменные) | Лучший по качеству: типизированное дерево результата, ≈13 kB brotli, ноль зависимостей, `parse` отдельно ≈6 kB. **Минус:** авторы прямо пишут, что отображение seed → поток может меняться между мажорными версиями (менялось в 3.0) |
| [`@randsum/roller`](https://github.com/RANDSUM/randsum) | TS | MIT | push 2026-12-16, v5.1.0, 13★ | **Да**: `randomFn` в `RollConfig`, `createSeededRandom`, `createQueueRandom` | Своя спецификация RDN (`4d6L`, `2d20L`, `R{<3}`) | Есть `@randsum/games/fifth` (обёртка для 5e). Синтаксис отличается от привычного Roll20 |
| [`@dice-roller/rpg-dice-roller`](https://github.com/dice-roller/rpg-dice-roller) | JS | MIT | push 2026-12-14, v5.5.4, 287★ | Частично: движки random-js (`MersenneTwister19937` и др.), но через **глобальный** `NumberGenerator.generator.engine` | Очень полная | Самый популярный. Глобальное состояние RNG плохо подходит серверу с несколькими матчами |
| [`dice-roller-parser`](https://github.com/BTMorton/dice_roller) | TS | MIT | push 2023-01, v0.1.8 | Да: `new DiceRoller(() => number)` | Roll20-подобная | Заброшен |
| [`dice-typescript`](https://github.com/tom-wolfe/dice-typescript) | TS | MIT | **archived**, 2018 | — | — | Не использовать |
| [`droll`](https://github.com/thebinarypenguin/droll) | JS | лицензия не указана в npm | 2022 | Нет | Базовая | Не использовать |
| [`pure-rand`](https://github.com/dubzzz/pure-rand) | TS | MIT | push 2026-12-17, v8.4.2 | Это сам PRNG: xoroshiro128+, xorshift128+, mersenne, congruential; есть `jump()` для независимых потоков; pure и мутирующий API | — | Хороший готовый PRNG, если не писать свой |
| [`seedrandom`](https://github.com/davidbau/seedrandom) | JS | MIT (в README; GitHub лицензию не определяет) | 2024-04, v3.0.5 | Да, плюс сохранение состояния | — | Старый, API подменяет `Math.random` (опасно) |
| [`random-js`](https://github.com/ckknight/random-js) | TS | MIT | 2024-04, v2.1.0 | Да (MT19937) | — | Стабильный, но не развивается |

**Визуальные 3D-кости** (только UI, к логике отношения не имеют):

| Пакет | Лицензия | Активность | Детали |
|---|---|---|---|
| [`@3d-dice/dice-box`](https://github.com/3d-dice/dice-box) | MIT | push 2024-10, v1.1.4, 255★ | BabylonJS + AmmoJS в web worker и offscreenCanvas; 11 MB unpacked |
| [`@3d-dice/dice-box-threejs`](https://github.com/3d-dice/dice-box-threejs) | MIT | push 2023-11, v0.0.12 | Three.js + cannon-es; README прямо говорит о поддержке **predeterministic rolling** (результат задан заранее). Это ровно то, что нужно для authoritative-сервера |

Справка по UX BG3: 3D-d20 там показывают только для проверок навыков и диалоговых проверок.
Боевые броски видны только в логе и всплывающих цифрах. Нам стоит сделать так же: анимированная кость для
скилл-чеков (это «момент драмы»), а в бою только числа и лог.

### 1.3 Рекомендация по костям

**Пишем свой модуль `dice`** (пакет внутри монорепо):

- **PRNG**: `xoshiro128**` или `PCG32` на 32-битной целочисленной арифметике (`Math.imul`, `>>> 0`).
  Это 20–40 строк, их можно побайтно повторить на C#, Rust или GDScript, если сервер или клиент окажутся не на TS.
  Выбор движка ещё открыт, так что это важно. Обязательно: rejection sampling для `dN`, `state()` и `restore()`,
  **набор test vectors** (seed → первые 1000 значений) в репозитории, чтобы любая реализация на любом языке
  проверялась на совпадение.
- **Потоки RNG**: отдельный поток на каждый матч или энкаунтер (`seed = hash(matchId, encounterIndex)`), счётчик бросков в логе.
  Для реплея достаточно хранить seed и последовательность команд (intents).
- **Формулы**: компилируем при загрузке данных в AST (`"@mod + @prof"`, `"8d6"`, `"@scale.barbarian.rage-damage"`,
  `"max(1, @abilities.cha.mod)"`), во время боя строки не парсим. Без `eval`.
- **Результат броска**: дерево `{expr, dice:[{faces, value, dropped, rerolled}], subtotal}` для лога.
- `roll-parser` используем как **эталон в тестах** (статистика и граничные случаи нотации).
  Если вся логика будет на TS и не захочется писать парсер, можно взять только его `parse` (MIT), а бросать своим RNG.
  `SeededRNG` из `roll-parser` в протокол сохранения не включаем: авторы не гарантируют стабильность потока между мажорными версиями.

---

## 2. Движки правил 5e/2024, симуляторы, CRPG-проекты

### 2.1 Сводная таблица

| Проект | Язык | Лицензия | Активность | Редакция | Что берём |
|---|---|---|---|---|---|
| [foundryvtt/dnd5e](https://github.com/foundryvtt/dnd5e) | JS | **MIT** (код) + CC-BY-4.0 (SRD 5.1 и 5.2 в паках) | push 2026-12-17, release 6.1.2 (Foundry v14), 619★ | 2014 и **2024** (паки `*24`) | **Главный референс модели данных** (Activities, Active Effects, Advancement) и **источник данных**. Код не запускается автономно: он завязан на API ядра Foundry VTT (Roll, Document, DataModel), а ядро проприетарное |
| [Darshyne/dnd5e-combat](https://github.com/Darshyne/dnd5e-combat) (DAS Core) | JS | MIT | push 2026-12-17, 8★ | 2024 (dnd5e 6.x) | Идеи: полный боевой цикл поверх Foundry, **реакции до и после броска противника** (Shield, Hellish Rebuke, AoO до перемещения), ауры, триггеры начала и конца хода, BG3-подобное управление мышью (A*, клик по земле или врагу), свет и видимость. Автор заявляет автоматизацию «всех классов и видов PHB 2024»: это выходит за пределы SRD, **контент не копировать** |
| [mischief-dev/opendm-engine](https://github.com/mischief-dev/opendm-engine) (ранее pshouse/agent-srd-2024) | Python 3.11 (stdlib) | MIT (код) + CC-BY-4.0 (данные SRD 5.2) | создан 2026-11-26, push 2026-12-17, 2★ | **SRD 5.2** (из 5e-bits 2024) | `dist/rules.json`: скомпилированный Rules IR по всем 339 заклинаниям, 341 монстру, 15 состояниям, 8 мастерствам. У каждой записи оценка покрытия `full`/`partial`/`narrative` и список `unmodeled_clauses`. Ещё детерминированный боевой автомат (`combat.py`, около 315 KB) с seeded RNG и реплеем по SHA-256. **Использовать как тестовый оракул и для оценки объёма работ.** Риски: очень молодой проект с одним мейнтейнером, судя по всему сгенерирован агентами |
| [Cerutti13/montecrit](https://github.com/Cerutti13/montecrit) | TS | **AGPL-3.0** | push 2026-11-21 | SRD 5.2.1 | Только идеи: seeded Monte Carlo на сетке 5 футов, сравнение политик ИИ на одинаковых костях, реплей «ближайшего поражения». Подходит для нашего инструмента балансировки. Код не копировать: AGPL распространяет copyleft и на сетевое использование |
| [johwes/srd5-game](https://github.com/johwes/srd5-game) | TS (PixiJS v8) | **нет лицензии** (все права защищены) | push 2026-11-22 | SRD 5.1 | Только идеи: монорепо `engine/data/client/server/transport`, чистый детерминированный движок (`rngState`, ни одного `Math.random()`), BG3-подобный hotbar, Steam Deck 1280×800, A*, Bresenham LoS, укрытия «угол-в-угол», headless soak-бот для тестов |
| [Netrunner0101/crpg](https://github.com/Netrunner0101/crpg) | JS (ESM) | MIT | push 2026-11-30 | rules-agnostic (свой d20) | Идеи и, возможно, сниппеты: «один язык для всего, что происходит» (`[{type:'damage', amount:'2d6+self.str_mod'}]`), безопасный язык формул, headless-ядро, тесты прогоняют всё приключение без UI |
| [jamesplotts/opencombatengine](https://github.com/jamesplotts/opencombatengine) | C# / .NET 8 | MIT | push 2026-09-15, 7★ | SRD 5.1 | Если клиент или сервер будут на C# (Godot или Unity): интерфейсная архитектура (`ICreature`, `IHitPoints`), command-based actions, интеграция с Open5e |
| [kupka/libsrd5](https://github.com/kupka/libsrd5) | C# | **AGPL-3.0** | push 2026-12-17, 24★ | SRD 5.1 | Только идеи |
| [SolastaFinishingBusiness](https://github.com/SolastaFinishingBusiness/SolastaFinishingBusiness) (бывший SolastaUnfinishedBusiness) | C# | MIT (код мода) | push 2026-12-16 | 5e (Solasta) | Референс модели данных Solasta (см. §2.3). **Внимание:** в репозитории лежат проприетарные `Assembly-CSharp.dll` и DLL Unity из игры. Не вендорить |
| [omnomnom-org/dnd-app](https://github.com/omnomnom-org/dnd-app) (бывший Zr0AM/dnd-app, PR #73) | TS | нет лицензии | push 2026-12-14 | 5e | Идея: Monte Carlo и генетический оптимизатор билдов (роли, хуки фич) |
| [kirtr/dnd-combat-sim](https://github.com/kirtr/dnd-combat-sim) | Python | нет лицензии | 2026-03 | «2024 PHB» | Только идея (YAML-персонажи и 1v1 Monte Carlo); отсылки к PHB означают риск не-SRD контента |
| [luizedu9/project-crpg](https://github.com/luizedu9/project-crpg) | Godot 4.7 + C# | нет лицензии | push 2026-12-16 | своя | Архитектурная идея: `Crpg.Core` в отдельном `.csproj` без Godot SDK, чтобы логика не могла зависеть от движка |
| herrbrave/CRPGUtility | Unity | лицензия движка «TBD»; правила SRD 5.1 под OGL | **404** на 2026-12-18 | 5.1 | — |
| [fbt1k/faerun-tactics-engine](https://github.com/fbt1k/faerun-tactics-engine), Katiep321/Faerun-Godot-project (404) | Java / Godot | нет или MIT | — | 5e | **Красный флаг: сеттинг Forgotten Realms** (IP WotC). Не использовать |
| [mrlegowatch/RolePlayingCore](https://github.com/mrlegowatch/RolePlayingCore) | Swift | MIT | 2026-10 | 5e | Модель персонажа (виды, классы, предыстории, черты) как идея |
| [azemoning/omni-5e](https://github.com/azemoning/omni-5e) | Go | MIT | 2026-07 | SRD 5.2.1 | Ещё один структурированный JSON SRD 5.2.1, можно сверять данные |
| [5etools-mirror-3/5etools-src](https://github.com/5etools-mirror-3/5etools-src) | JS | MIT **только на код** | 2026-12-05 | все книги | **Красный флаг:** в `data/` полный текст коммерческих книг (PHB, MM, DMG и др.), это не SRD. Данные не брать, схемы смотреть с осторожностью |

### 2.2 Билдеры персонажей и трекеры

| Проект | Язык | Лицензия | Активность | 2024 | Заметки |
|---|---|---|---|---|---|
| [TeamBorealis/borealis](https://github.com/TeamBorealis/borealis) | Rust | MIT OR Apache-2.0 (GitHub показывает Apache-2.0) | push 2026-12-17 | 2014 и 2024; в комплекте SRD 5.1 и **SRD 5.2.1** | Кроссплатформенный (desktop и mobile). Импортирует Aurora XML и локальные данные 5etools пользователя. **Такие импорты в нашу игру не тащим** |
| [Mystikal91/heroquill](https://github.com/Mystikal91/heroquill) | TS | MIT | push 2026-12-15 | SRD 5.1 и **5.2.1** | Пошаговый мастер (rules → species → class → abilities…), 5 языков (русского нет). Хороший референс UX-шага и валидации. Код MIT можно переиспользовать |
| [XiaoSong-dada/xs-dnd-character-builder](https://github.com/XiaoSong-dada/xs-dnd-character-builder) | TS | MIT | 2026-12-16 | 2014 и 2024, без мультикласса | По README данные содержат только SRD и индексы |
| [SpikeTheDragon40k/DaybreakBuilder](https://github.com/SpikeTheDragon40k/DaybreakBuilder) | TS | MIT | 2026-12-14 | 2024 | Читает Aurora-контент (риск не-SRD) |
| [desquerteur/tavern-tool](https://github.com/desquerteur/tavern-tool) | JS | MIT | 2026-12-17 | SRD 5.2 | Билдер, кости, инициатива |
| [FernDragonborn/charnik](https://github.com/FernDragonborn/charnik) | HTML/JS | MIT | 2026-12-16 | 5 и 5.5 | Трекер действий и заклинаний |
| [cynicaloptimist/improved-initiative](https://github.com/cynicaloptimist/improved-initiative) | TS | MIT | 2026-12-15, 349★ | 5e | Трекер инициативы. Идеи UI очереди ходов |
| [AlexeyMaster67/TTRPG-Helper](https://github.com/AlexeyMaster67/TTRPG-Helper) | TS | MIT | 2026-12-07 | 2024, **русский UI** | Происхождение русских текстов не проверено (скорее всего с dnd.su). Только как ориентир терминов, см. `glossary_ru_en.md` |
| [Remph/mpmb-web](https://github.com/Remph/mpmb-web) | TS | GPL-3.0 | 2026-12-17 | 2024 | Copyleft, только идеи |
| [Triv-Code/character-forge](https://github.com/Triv-Code/character-forge) | TS | нет лицензии | 2026-12-12 | SRD 5.2 | Только идеи |

### 2.3 Калькуляторы сложности энкаунтеров

Правило 2024 есть в самом SRD 5.2.1 (Gameplay Toolbox → Combat Encounters → Combat Encounter Difficulty):
**XP Budget = (XP на персонажа по таблице для уровня партии и сложности Low/Moderate/High) × число персонажей**.
Из бюджета вычитается XP каждого монстра (XP указан в стат-блоке). **Множителей за количество монстров из 2014 больше нет.**
Есть советы: не больше двух существ на персонажа без «хрупких» врагов, осторожно с CR выше уровня партии.
Таблица уровней 1–20 приведена в `sources/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md` (строки 14107–14196)
и в `08_monsters_notes.md`.

| Проект | Лицензия | Метод | Заметки |
|---|---|---|---|
| [Asmor/5e-monsters](https://github.com/Asmor/5e-monsters) (Kobold Fight Club) | MIT | 2014 (множители) | Заброшен (2022) |
| [fantasycalendar/kobold-plus-fight-club](https://github.com/fantasycalendar/kobold-plus-fight-club) | MIT | 2014 + Flee, Mortals! | Vue, push 2026-10. Поддержка 2024 не подтверждена |
| [RaySSharma/fvtt-encounter-builder](https://github.com/RaySSharma/fvtt-encounter-builder) | MIT | 2014 | Модуль Foundry |

**Вывод:** калькулятор пишем сами: таблица в JSON и функция `budget(partyLevels[], difficulty)`.
Для смешанных уровней суммируем бюджеты по каждому персонажу; это естественное обобщение «× число персонажей».
Для режима битвы (PvE и боты) поверх этого стоит Monte Carlo-оценка нашим же движком: идея montecrit и opendm arena.

### 2.4 Как устроены «эффекты» в Solasta и BG3 (только идеи, данные не копируем)

- **Solasta** (по билдерам мода, MIT). Заклинание или способность описывается через `EffectDescription`:
  `SetTargetingData` (тип и форма цели, дальность), `SetDurationData`, `SetSavingThrowData`,
  `SetEffectAdvancement` (апкаст и скейлинг), **`SetRecurrentEffect`** (эффект в начале или конце хода),
  `SetHitPointsFilter` (например, Sleep или Power Word), `SetRequiredCondition`, `SetIgnoreCover`, `ExcludeCaster`.
  Внутри лежит список `EffectForm` с типами
  `Damage, Healing, TemporaryHitPoints, Condition, Motion` (толчок или притягивание), `Summon, ShapeChange,
  Topology` (изменение местности), `Counter, Kill, Revive, SpellSlots, LightSource, ItemProperty, Alteration, Divination`.
  У Foundry такого нет, а здесь есть повторяющиеся эффекты по ходам и формы «движение» и «топология». Для CRPG они обязательны.
- **BG3** (Larian Stats; синтаксис известен по модам, данные Larian не копируем): у заклинания есть
  `SpellRoll` (`not SavingThrow(Ability.Dexterity, SourceSpellDC())`), `SpellSuccess` и `SpellFail`.
  Это списки «функторов» (`DealDamage(8d6, Fire, Magical)`, `ApplyStatus(...)`, `Force(...)`).
  Статусы хранятся отдельными записями с boosts (`AC(2)`, `Resistance(Fire, Resistant)`) и событиями
  (`OnTurnStart`, `OnAttacked`…). Идея та же: **бросок → ветки успеха и провала → список атомарных операций**.

---

## 3. Модель Foundry dnd5e: Activities + Active Effects + Advancement

Источник: локальный sparse-клон `sources/foundryvtt_dnd5e` (ветка `6.2.x`, commit `be6699bc`, `system.json` v6.1.2,
Foundry v14). Изучено: `module/data/activity/*.mjs`, `module/documents/activity/*.mjs`, `module/data/shared/_types.mjs`,
`module/config.mjs`, `module/documents/active-effect.mjs`, паки `packs/_source/{spells24,classes24,actors24,…}`.

**Лицензия подтверждена:** `LICENSE.txt` содержит MIT (Copyright 2021 Andrew Clayton). README:
*«This work includes material from the System Reference Document 5.2 ("SRD 5.2")… licensed under CC-BY-4.0»* и
*«The software component of this system is distributed under the MIT license»*, *«Images and other assets are
distributed under various terms»*. В паках 2024 у **1691 документа** стоит `source.license: CC-BY-4.0`,
у 4 поле пустое. **Внимание:** поля `img: icons/...` ссылаются на иконки ядра Foundry VTT (не MIT),
`systems/dnd5e/icons/...` идут под отдельными лицензиями. При импорте поле `img` **удаляем**.

### 3.1 Иерархия

```
Item (spell | feat | weapon | equipment | consumable | tool | class | subclass | race | background)
 ├─ system.activities: { [id]: Activity }      ← «что можно сделать» (кнопки)
 ├─ effects: ActiveEffect[]                     ← «что меняется» (модификаторы, статусы)
 ├─ system.uses {max, spent, recovery[]}        ← заряды предмета или фичи
 └─ system.advancement[] (только class/subclass/race/background) ← прогрессия по уровням
Actor (character | npc) ─ items[] ─ (у NPC атаки и действия тоже являются items с activities)
```

### 3.2 Типы Activity (`CONFIG.DND5E.activityTypes`)

| type | Назначение | Специфичные поля |
|---|---|---|
| `attack` | Бросок атаки и урон | `attack.{ability, bonus, flat, critical.threshold, type.value: melee/ranged, type.classification: weapon/spell/unarmed}`, `damage.{includeBase, parts[], critical.bonus}` |
| `save` | Спасбросок цели и урон или эффекты | `save.{ability: Set, dc.{calculation: "spellcasting"/abil/"" , formula}}`, `damage.{onSave: half/none/full, parts[]}`, `effects[].onSave` |
| `damage` | Урон без броска атаки | `damage.{parts[], critical.allow}` |
| `heal` | Лечение и временные HP | `healing: DamageData` (тип `healing` или `temphp`) |
| `check` | Проверка характеристики, навыка или инструмента | `check.{ability, associated: Set(skills/tools), dc}` |
| `utility` | «Кнопка» без механики плюс произвольная формула | `roll.{formula, name}`. **Самый частый тип: здесь механика остаётся текстом** |
| `cast` | Предмет или фича кастует заклинание | `spell.{uuid, level, ability, challenge.{attack, save, override}, properties}` |
| `summon` | Призыв | `profiles[{uuid или cr+types, count, level.min/max}]`, `bonuses.{ac,hp,hd,attackDamage}`, `match.{proficiency, attacks, saves}`, `creatureSizes/Types` |
| `transform` | Превращение (Wild Shape, Polymorph) | `profiles[{cr, sizes, types, movement}]`, `settings`, `transform.preset` |
| `enchant` | Наложение эффекта на предмет (Magic Weapon, Pact of the Blade) | `restrictions.{type, categories, properties, allowMagical}`, `effects[].riders` |
| `teleport` | Телепорт | `teleport.{value, units}` |
| `forward` | Переадресация на activity другого предмета | `forward.{item, activity}` |
| `order` | Приказ призванному или компаньону | `order` |

**Общие поля любой activity** (`BaseActivityData`):

- `activation {type, value, condition, override}`: тип из `activityActivationTypes`:
  `action, bonus, reaction, minute, hour, day, longRest, shortRest, encounter, turnStart, turnEnd, legendary, mythic, lair, crew, special`.
- `consumption {targets[], scaling{allowed, max}, spellSlot}`: цель списания `type ∈ {activityUses, itemUses,
  material, hitDice, spellSlots, attribute}` (attribute — путь вида `resources.legact.value`, так тратятся
  легендарные действия), `value` (формула), `scaling.mode`.
- `uses {max: формула, spent, recovery[{period, type, formula}]}`: `period ∈ {lr, sr, day, dawn, dusk, initiative,
  turnStart, turnEnd, turn, recharge}`, `type ∈ {recoverAll, loseAll, formula}`. Recharge 5–6 у дракона
  записан как `{period: recharge, formula: '5', type: recoverAll}`.
- `range {value, units, special}`, `target {template{type, size, width, height, count, contiguous, units, stationary},
  affects{type, count, choice, special}, prompt}`:
  - индивидуальные цели `affects.type ∈ {self, ally, enemy, creature, object, space, creatureOrObject, any, willing}`;
  - области `template.type ∈ {circle, cone, cube, cylinder, line, radius (= Emanation), ring, sphere, square, wall}`.
- `duration {value, units, concentration, special, expiry}`.
- `effects[{_id → ActiveEffect на этом же Item, level.min/max}]`: какие эффекты предмета применить к цели (и на каких уровнях).
- `visibility {identifier, level.min/max, requireAttunement, requireMagic, requireIdentification}`.
- `behaviors[]` (новое в 6.x): поведение Region у шаблона области, то есть «зоны» (лужи, облака) на карте.

**DamageData** (`module/data/shared`): `{number, denomination, bonus, types: Set, custom{enabled, formula},
scaling{mode: whole|half|"", number, formula}}`. `scaling.mode: whole` и `number: 1` у Fireball означают «+1d6 за каждый
уровень ячейки выше базового». У заговоров тот же механизм скейлится по ступеням 5/11/17.

**Жизненный цикл** (`documents/activity/mixin.mjs`): `activity.use()` → `_prepareUsageConfig` → hook
`dnd5e.preUseActivity` → диалог (уровень ячейки, расход) → `consume()` (hooks `pre/…/postActivityConsumption`)
→ при `duration.concentration` вызывается `actor.beginConcentrating()` → карточка в чате → **игрок или мастер сам нажимает**
«Attack», «Damage», «Save» и применяет урон или эффекты из чата → hook `dnd5e.postUseActivity`.
То есть Foundry **полуавтоматичен**: порядок, условия и триггеры остаются на человеке.

### 3.3 Active Effects

ActiveEffect = `{name, statuses: string[], duration{value, units, expiry}, transfer, disabled, system.changes[], description}`.

- `statuses` — идентификаторы состояний (`paralyzed`, `prone`, `frightened`…). Подчинённые состояния заданы **в коде**:
  `CONFIG.DND5E.conditionTypes.paralyzed.statuses = ["incapacitated"]`, `unconscious.riders = ["prone"]`.
  У `exhaustion` стоит `levels: 6, reduction: {rolls: 2, speed: 5}`, это правило 2024: −2 к d20-тестам и −5 футов скорости за уровень.
  Сводные эффекты лежат в `CONFIG.DND5E.conditionEffects`
  (`noMovement`, `attackDisadvantage: [blinded, poisoned, prone, restrained]`, `dexteritySaveDisadvantage: [restrained]`…).
- `changes[]` = `{key, value, type, phase, priority}`. В v14 поле `type` (`add`, `override`, `multiply`, `upgrade`, `downgrade`, `custom`)
  заменило числовой `mode` из старых версий. `key` — путь в данных актёра:
  `system.traits.dr.value` (сопротивления), `system.traits.ci.value` (иммунитет к состояниям),
  `system.bonuses.mwak.attack`, `system.abilities.str.check.roll.mode` (1 = преимущество),
  `system.attributes.movement.multiplier`, `system.attributes.concentration.limit`. Enchantment-эффекты могут
  менять **сами activities** (`activities[attack].attack.bonus`).
- `transfer: true` и `disabled: true` означают пассивный эффект, лежащий на предмете и включаемый активацией (так сделана Rage).

### 3.4 Advancement (прогрессия класса, вида, предыстории)

Типы: `AbilityScoreImprovement, HitPoints, ItemChoice, ItemGrant, ModifyItem, ScaleValue, Size, Subclass, Trait`.
**`ScaleValue`** превращает колонки таблицы класса в переменные формул: `@scale.barbarian.rages`,
`@scale.barbarian.rage-damage`. Это прямо ложится на наши таблицы из `04_classes.md`.

### 3.5 Примеры (обрезаны, YAML из паков переведён в JSON)

**Fireball** (`spells24/3rd-level/fireball.yml`): одна `save`-activity, урон с апкастом:

```json
{ "name": "Fireball", "type": "spell", "system": {
  "level": 3, "school": "evo", "properties": ["vocal","somatic","material"],
  "materials": {"value": "a ball of bat guano and sulfur", "consumed": false},
  "activation": {"type": "action"}, "range": {"value": "150", "units": "ft"},
  "target": {"affects": {"type": "creature"}, "template": {"type": "sphere", "size": "20", "units": "ft"}},
  "duration": {"units": "inst"}, "source": {"rules": "2024", "license": "CC-BY-4.0"},
  "activities": { "dnd5eactivity000": {
    "type": "save", "target": {"prompt": true},
    "save": {"ability": ["dex"], "dc": {"calculation": "spellcasting"}},
    "damage": {"onSave": "half", "parts": [
      {"number": 8, "denomination": 6, "types": ["fire"], "scaling": {"mode": "whole", "number": 1}}]}
  }}}}
```

**Rage** (`classes24/barbarian/class-features/rage.yml`): `utility`-activity тратит заряд и включает пассивный эффект:

```json
{ "name": "Rage", "type": "feat", "system": {
  "uses": {"max": "@scale.barbarian.rages",
           "recovery": [{"period": "lr", "type": "recoverAll"}, {"period": "sr", "type": "formula", "formula": "1"}]},
  "activities": { "dnd5eactivity000": {
    "type": "utility", "activation": {"type": "bonus", "value": 1},
    "consumption": {"targets": [{"type": "itemUses", "value": "1"}]},
    "duration": {"value": "10", "units": "minute"}, "target": {"affects": {"type": "self"}},
    "effects": [{"_id": "G5XZTi4zYTFiHVll"}] }}},
  "effects": [{ "_id": "G5XZTi4zYTFiHVll", "name": "Rage", "transfer": true, "disabled": true,
    "duration": {"value": 10, "units": "minutes"},
    "system": {"changes": [
      {"key": "system.rolls.damage.mwak.bonus", "type": "add", "value": "+@scale.barbarian.rage-damage"},
      {"key": "system.traits.dr.value", "type": "add", "value": "bludgeoning"},
      {"key": "system.traits.dr.value", "type": "add", "value": "piercing"},
      {"key": "system.traits.dr.value", "type": "add", "value": "slashing"},
      {"key": "system.abilities.str.check.roll.mode", "type": "add", "value": 1},
      {"key": "system.abilities.str.save.roll.mode", "type": "add", "value": 1},
      {"key": "system.attributes.concentration.limit", "type": "override", "value": 0}]}}]}
```

Условия окончания ярости (не атаковал и не получал урона, Heavy armor, Incapacitated) и продление бонусным действием
**в данных не выражены**, они есть только в описании.

**Goblin Warrior → Scimitar** (`actors24/fey/goblin-warrior.yml`): атака NPC. Это обычный предмет `weapon` с activity.
Условный бонус «+1d4, если атака была с преимуществом» сделан **второй activity**, которую выбирает человек:

```json
{ "name": "Scimitar", "type": "weapon", "system": {
  "type": {"value": "martialM", "baseItem": "scimitar"}, "properties": ["fin","lgt"], "mastery": "nick",
  "damage": {"base": {"number": 1, "denomination": 6, "types": ["slashing"]}},
  "activities": {
    "YOx3cikY6oPu6Ojh": {"type": "attack", "activation": {"type": "action"}, "range": {"value": "5", "units": "ft"},
      "attack": {"type": {"value": "melee", "classification": "weapon"}}, "damage": {"includeBase": true}},
    "U2GucmlwJ3rhKAz6": {"type": "attack", "name": "Attack with Advantage",
      "attack": {"type": {"value": "melee", "classification": "weapon"}},
      "damage": {"includeBase": true, "parts": [{"number": 1, "denomination": 4, "types": ["slashing"]}]}}}}}
```

**Hold Person** (`spells24/2nd-level/hold-person.yml`): `save` (WIS) применяет эффект со `statuses: ["paralyzed"]`.
**Повторный спасбросок в конце каждого хода записан только текстом в `description`.**

### 3.6 Насколько паки 2024 автоматизированы (наш подсчёт по локальному клону)

| Пак | Документы | Activities по типам | Наблюдение |
|---|---|---|---|
| `spells24` | 340 заклинаний | utility 185, save 164, summon 34, damage 26, heal 22, attack 21, check 10, teleport 8, transform 6, enchant 4 | **38 %** activities имеют тип `utility`, то есть механика осталась в тексте. 256 эффектов |
| `classes24` | 12 классов, 12 подклассов, 253 фичи | utility 90, save 20, heal 19, damage 17, cast 15, enchant 10, … | **136 из 255** фич без activities (пассивки через эффекты или только текст) |
| `origins24` | 9 видов, 4 предыстории, 50 фич | utility 5, damage 3, heal 3, … | В основном пассивки |
| `feats24` | 17 черт | utility 4 | 13 из 17 без activities |
| `equipment24` | 275 equipment, 159 consumable, 86 weapon, 37 tool | utility 185, cast 172, save 109, check 89, attack 83, summon 54, … | Магические предметы обычно делегируют заклинанию (`cast`) |
| `actors24` | 380 NPC (включая призывы и премейды) | utility 1385, save 870, attack 741, cast 557, check 218, damage 193, heal 189, summon 182, forward 82 | Стат-блоки разложены хорошо, рекуперации и легендарные действия есть |

Для сравнения: opendm-engine оценивает свою автоматизацию так: заклинания **77 full / 138 partial / 124 narrative**
(63 % исполнимо), монстры 138 / 203 / 0, снаряжение 51 / 43 / 88, состояния 15/15, мастерства 8/8.
**Вывод:** примерно треть заклинаний и значительная часть фич требует ручного кодирования триггеров и особых правил,
в какую бы схему мы их ни импортировали. Это нужно закладывать в план (см. `10_videogame_adaptation_notes.md`).

### 3.7 Чего нет в модели Foundry (и что нам нужно добавить)

1. **Триггеры и события**: «в начале или конце хода цели» (повторные спасброски, урон от зоны), «при попадании»
   (Divine Smite 2024 как бонусное действие после попадания, Sneak Attack, мастерства Topple, Push, Sap, Vex),
   «когда существо входит в область или начинает в ней ход» (Spirit Guardians, Spike Growth), «при получении урона»
   (спасбросок концентрации).
2. **Окна реакций** (reaction windows): Shield после попадания, но до урона; Opportunity Attack при выходе из досягаемости;
   Counterspell при касте. В Foundry это делают модули (Midi-QOL, DAS).
3. **Условия и предикаты**: «если у атаки было преимущество», «если цель Prone», «если оружие Finesse или Ranged».
   Foundry моделирует это альтернативными activities (см. Goblin Warrior).
4. **Weapon Mastery**: в ядре это только метки (`CONFIG.DND5E.weaponMasteries` = label + reference), поведения нет.
5. **Мир CRPG**: forced movement с коллизиями, поверхности и зоны (BG3-style), высота, укрытие, линия обзора.
6. **Расчёт производных значений в коде**: состояния и их эффекты частично захардкожены в `config.mjs`.

---

## 4. Предлагаемая схема способностей для нашей игры (TypeScript)

Принципы:
- (а) **ability = активация + стоимость + таргетинг + конвейер шагов (steps)**, как в BG3 и Solasta;
- (б) статусы и модификаторы — типизированные объекты, а не строковые пути, как в Foundry;
- (в) **триггеры** — first-class сущность;
- (г) у каждой записи есть провенанс и оценка покрытия, как в opendm;
- (д) всё сериализуемо в JSON и детерминированно.

```ts
type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
type Formula = string;              // компилируется в AST при загрузке: "8d6", "@mod+@prof", "@scale.barbarian.rage-damage"
type DamageType = 'acid'|'bludgeoning'|'cold'|'fire'|'force'|'lightning'|'necrotic'|'piercing'|'poison'|'psychic'|'radiant'|'slashing'|'thunder';

interface SourceRef { doc: 'SRD5.2.1' | 'original'; section?: string; license: 'CC-BY-4.0' | 'project'; importedFrom?: string }

interface AbilityDef {               // заклинание, фича класса, действие предмета, действие монстра, базовое действие (Dash, Shove…)
  id: string;                        // "spell.fireball", "feature.barbarian.rage", "action.shove"
  kind: 'spell' | 'feature' | 'item' | 'monster' | 'basic';
  name: LocalizedText;               // { en, ru }
  source: SourceRef;
  cost: Cost[];                      // [{ type: 'action' }, { type: 'spellSlot', minLevel: 3 }]
  uses?: { max: Formula; recovery: { on: 'shortRest'|'longRest'|'turnStart'|'dawn'|'recharge'; amount?: Formula; rechargeOn?: number }[] };
  requires?: Predicate[];            // "not wearing heavy armor", "has free hand"
  range: { kind: 'self' | 'touch' | 'melee' | 'ranged' | 'sight'; ft?: number; longFt?: number };
  target: TargetSpec;                // single/multi/area + фильтры (ally/enemy/willing/creature/object/point)
  duration?: { rounds?: number; until?: 'turnEnd'|'turnStart'|'longRest'; concentration?: boolean };
  steps: Step[];                     // конвейер, исполняемый движком
  upcast?: { perSlotAbove: Partial<Record<'dice'|'targets'|'projectiles'|'durationRounds', number | Formula>> };
  cantripScaling?: [number, number, number]; // доп. кости на 5/11/17
  coverage: 'full' | 'partial' | 'narrative';
  unmodeled?: string[];              // какие фразы SRD не исполняются (для QA и подсказок в UI)
  presentation?: { icon?: string; vfx?: string; sfx?: string; anim?: string }; // ссылки на НАШИ ассеты
}

type TargetSpec =
  | { mode: 'single' | 'multi'; count?: Formula; filter?: Predicate[]; distinct?: boolean }
  | { mode: 'area'; shape: 'sphere'|'cube'|'cone'|'line'|'cylinder'|'emanation'; sizeFt: number; widthFt?: number;
      origin: 'self' | 'point'; includeSelf?: boolean; filter?: Predicate[] };

type Step =
  | { op: 'attackRoll'; kind: 'melee'|'ranged'; source: 'weapon'|'spell'|'unarmed'; ability?: Ability | 'spellcasting' | 'finesse';
      onHit: Step[]; onCrit?: Step[]; onMiss?: Step[] }
  | { op: 'savingThrow'; ability: Ability; dc: 'spellcasting' | { formula: Formula };
      onFail: Step[]; onSuccess?: Step[] }                         // «half damage» = onSuccess: [{op:'damage', ..., multiplier: 0.5}]
  | { op: 'abilityCheck'; ability: Ability; skill?: string; contest?: { ability: Ability[]; skill?: string[] } ; dc?: Formula;
      onFail: Step[]; onSuccess?: Step[] }                         // Grapple/Shove 2024 = savingThrow цели против DC 8+STR+PB
  | { op: 'damage'; parts: { dice: Formula; type: DamageType | 'weapon' }[]; multiplier?: number; magical?: boolean }
  | { op: 'heal'; amount: Formula } | { op: 'tempHp'; amount: Formula }
  | { op: 'applyStatus'; status: string; duration?: AbilityDef['duration']; stacks?: number }
  | { op: 'removeStatus'; status: string | { tag: string } }
  | { op: 'forcedMove'; dir: 'away' | 'toward'; ft: number; maxSize?: 'Large' | 'Huge' }   // Push mastery, Thunderwave
  | { op: 'createZone'; zone: ZoneDef }                             // Spike Growth, Cloud of Daggers, Grease
  | { op: 'summon'; creature: string; count?: Formula; controller: 'caster' }
  | { op: 'teleport'; ft: number; who: 'self' | 'target' }
  | { op: 'if'; when: Predicate; then: Step[]; else?: Step[] }
  | { op: 'choose'; prompt: LocalizedText; options: { label: LocalizedText; steps: Step[] }[] }  // выбор игрока, детерминирован через intent
  | { op: 'grantReaction' | 'spendResource' | 'restoreResource'; resource: string; amount?: Formula };

interface StatusDef {                // аналог ActiveEffect плюс BG3-статус
  id: string;                        // "condition.prone", "spell.bless", "feature.rage"
  implies?: string[];                // paralyzed → incapacitated
  stacking: 'refresh' | 'independent' | 'levels';   // exhaustion = levels (1..6)
  modifiers: Modifier[];
  triggers: Trigger[];
  endsWhen?: Predicate[];            // "caster loses concentration", "incapacitated", "no attack/damage since last turn"
}

type Modifier =
  | { stat: 'ac' | 'speed' | 'initiative' | 'spellSaveDc' | `ability.${Ability}`; op: 'add' | 'mul' | 'set' | 'min' | 'max'; value: Formula }
  | { rollMode: 'adv' | 'dis'; on: 'attack' | 'save' | 'check' | 'd20test'; ability?: Ability; side: 'self' | 'attackersAgainstMe' }
  | { rollBonus: Formula; on: 'attack' | 'save' | 'check' | 'd20test' | 'damage'; filter?: Predicate[] }  // Bless: +1d4
  | { damageResponse: 'resistance' | 'immunity' | 'vulnerability'; types: DamageType[] }
  | { conditionImmunity: string[] } | { autoFailSave: Ability[] } | { autoCritWithinFt: number }  // Paralyzed
  | { cannot: ('act' | 'react' | 'move' | 'speak' | 'concentrate')[] };

interface Trigger {
  on: 'turnStart' | 'turnEnd' | 'enterArea' | 'startTurnInArea' | 'beforeAttackRollAgainstMe' | 'afterHitAgainstMe'
     | 'afterMyHit' | 'onDamaged' | 'onMoveOutOfReach' | 'onSpellCastNearby' | 'onDropTo0';
  reaction?: boolean;                // открывает окно реакции; ИИ или игрок отвечает intent'ом
  oncePer?: 'turn' | 'round';        // Sneak Attack: oncePer turn
  filter?: Predicate[];
  steps: Step[];                     // Hold Person: on turnEnd → savingThrow(wis) → onSuccess: removeStatus
}

type Predicate = { fn: string; args?: unknown[] };  // реестр чистых функций: 'hasStatus', 'weaponHasProperty', 'hadAdvantage', 'sizeAtMost'…
```

**Отображение Foundry → наша схема** (основа импортёра):

| Foundry | Наша схема |
|---|---|
| `activation.type` + `consumption.targets` + `consumption.spellSlot` | `cost[]` |
| `uses.max` / `uses.recovery[].period` | `uses.max` / `uses.recovery[].on` (`lr→longRest`, `sr→shortRest`, `recharge→recharge`) |
| `range`, `target.affects`, `target.template` | `range`, `TargetSpec` (`radius → emanation`) |
| `attack` activity + `damage.parts` | `attackRoll{ onHit:[damage] }` |
| `save` activity, `damage.onSave: half`, `effects[].onSave` | `savingThrow{ onFail:[damage, applyStatus], onSuccess:[damage×0.5] }` |
| `heal` (`types: healing/temphp`) | `heal` / `tempHp` |
| `DamageData.scaling` | `upcast.perSlotAbove.dice` / `cantripScaling` |
| ActiveEffect `statuses[]` | `applyStatus(condition.*)` |
| ActiveEffect `changes[]` (`system.traits.dr.value`, `…roll.mode`, `bonuses.*`) | `Modifier` (таблица соответствия ключей около 40 строк покрывает примерно 80 % ключей, см. top-keys в §3.6) |
| `@scale.<class>.<id>` (ScaleValue) | переменные формул из таблиц классов (`04_classes.md`) |
| `utility` без формулы, текст в `description` | `coverage: 'narrative'` + `unmodeled[]` → очередь ручного кодирования |

---

## 5. Рекомендация: переиспользовать или писать

1. **Кости.** Свой модуль (PRNG xoshiro128** или PCG32 с test vectors, формулы → AST, структурированный результат).
   `roll-parser` (MIT) служит эталоном в тестах. 3D-анимация (если нужна) — `dice-box-threejs` (MIT) в режиме «результат задан сервером».
2. **Движок правил.** Пишем свой: чистое headless-ядро без зависимостей от движка рендера
   (как `@srd5/engine` в srd5-game или `Crpg.Core` в project-crpg), детерминированное, на входе intents, на выходе events.
   Модель данных = Foundry Activities/Effects/Advancement (концепции, MIT) + Solasta `RecurrentEffect`, формы `Motion` и `Topology` +
   BG3-ветки `Success/Fail` + наша система **триггеров и окон реакций**. Код Foundry напрямую не переносим (зависит от ядра Foundry),
   но небольшие фрагменты логики (например, расчёт формул урона и скейлинга) можно адаптировать с сохранением MIT-копирайта.
3. **Данные.** Импортёр (Node/TS-скрипт в `tools/import-srd/`):
   `foundryvtt_dnd5e/packs/_source/*24` (механика) ⊕ `5e-bits …/src/2024/en/*.json` (поля и текст) ⊕
   `your5e …/SRD_CC_v5.2.1.md` (канонический текст для сверки) → `data/srd/*.json` в нашей схеме →
   ручной слой `data/overrides/*.yaml` (триггеры, BG3-адаптации, `coverage` → `full`) → валидатор (zod или JSON Schema).
   Поле `img` из Foundry выкидываем, провенанс `source` и атрибуцию CC-BY сохраняем.
4. **Тест-оракул.** Сценарии (seed + intents) прогоняем параллельно в нашем движке и в `opendm-engine` для «чистых» правил
   SRD (состояния, мастерства, концентрация, death saves), расхождения разбираем. Её `rules-coverage.json` используем как чек-лист.
5. **Инструменты баланса.** Monte Carlo-раннер на нашем же движке (идея montecrit и opendm arena) для режима битвы 6.2 и настройки ботов.
6. **Не брать:** данные 5etools; AGPL- и GPL-код (montecrit, libsrd5, mpmb-web), если проект не выберет совместимую copyleft-лицензию;
   код без лицензии; что-либо с сеттингом Forgotten Realms; DLL из репозитория мода Solasta; ассеты и иконки Foundry.

## 6. Источники

- Foundry dnd5e: https://github.com/foundryvtt/dnd5e (локально `sources/foundryvtt_dnd5e`, commit be6699bc)
- DAS Core: https://github.com/Darshyne/dnd5e-combat
- OpenDM Rules Engine: https://github.com/mischief-dev/opendm-engine (NOTICE, `dist/rules.json`, `dist/web/rules-coverage.json`)
- MonteCrit: https://github.com/Cerutti13/montecrit · srd5-game: https://github.com/johwes/srd5-game · crpg: https://github.com/Netrunner0101/crpg
- OpenCombatEngine: https://github.com/jamesplotts/opencombatengine · libsrd5: https://github.com/kupka/libsrd5
- Solasta mod: https://github.com/SolastaFinishingBusiness/SolastaFinishingBusiness (`SolastaUnfinishedBusiness/Builders/EffectFormBuilder.cs`, `EffectDescriptionBuilder.cs`)
- roll-parser: https://github.com/edloidas/roll-parser · RANDSUM: https://github.com/RANDSUM/randsum · rpg-dice-roller: https://github.com/dice-roller/rpg-dice-roller
- pure-rand: https://github.com/dubzzz/pure-rand · seedrandom: https://github.com/davidbau/seedrandom · random-js: https://github.com/ckknight/random-js
- 3D dice: https://github.com/3d-dice/dice-box · https://github.com/3d-dice/dice-box-threejs
- Borealis: https://github.com/TeamBorealis/borealis · HeroQuill: https://github.com/Mystikal91/heroquill · Improved Initiative: https://github.com/cynicaloptimist/improved-initiative
- Kobold Fight Club: https://github.com/Asmor/5e-monsters · Kobold+: https://github.com/fantasycalendar/kobold-plus-fight-club
- 5etools (красный флаг): https://github.com/5etools-mirror-3/5etools-src
- SRD 5.2.1, Combat Encounter Difficulty: https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf

*This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC,
available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.*
