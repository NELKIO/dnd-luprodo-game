# 10. Диалоги и сюжетная логика (форматы)

Извлечены 4 диалога (3 из кампании, 1 общий), `DialogVariables.lsx`, 120 общих Osiris-целей
(`Shared/Mods/Shared/Story/RawFiles/Goals`) и 2 цели кампании. Масштаб всей кампании (по спискам файлов pak):

| Что | Кол-во |
|---|---:|
| Диалоги `.lsj` | 9 220 |
| Бинарные копии диалогов | 9 234 |
| Файлы таймлайнов (катсцены) | около 25 000 |
| Флаги кампании (`Gustav`) | 26 237 |
| Флаги ядра (`Shared`) | 343 |

## 1. Диалог `.lsj` (JSON-сериализация ресурсного дерева)

```
save
  header.version
  regions
    dialog
      UUID, TimelineId, category, DefaultSpeakerIndex, AllowDeadSpeakers
      speakerlist[]       — слоты говорящих (index → список персонажей/тегов, SpeakerMappingId)
      nodes[].node[]      — граф реплик
    editorData
      synopsis            — описание для сценариста («как запускается, что происходит»)
      HowToTrigger, needLayout, nextNodeId, speakerSlotDescription, …
```

Каждое значение типизировано в стиле LSX: `{"type": "bool", "value": true}`. Рантайм использует бинарную
копию `DialogsBinary/*.lsf`; `.lsj` — исходник редактора.

### Узел (node)

| Поле | Смысл |
|---|---|
| `UUID` | Идентификатор узла |
| `constructor` | Тип узла: `TagGreeting` (вход), `TagQuestion` (реплика NPC), `TagAnswer` (ответ игрока), `ActiveRoll` (проверка), `RollResult` (ветка исхода), `Jump` (переход в другой узел или диалог), `Trade` (открыть торговлю) и другие |
| `speaker` | Индекс в `speakerlist` |
| `children[]` | UUID дочерних узлов: граф, а не дерево |
| `checkflags[]` / `setflags[]` | Группы флагов: `flaggroup { type: Global \| Local \| Object \| Tag…, flag[{UUID, value}] }`. Проверка — условие показа, установка — последствие |
| `TaggedTexts` | Варианты текста реплики: `TagText { handle → loca, LineId }` + `RuleGroup` правил по тегам говорящего. Пример: разные приветствия для разных рас (`Tags[{Object: <tag uuid>}]`) |
| `ShowOnce`, `endnode`, `transitionmode` | Показать один раз, конец диалога, тип перехода |
| `ValidatedFlags`, `GameData` | Служебные (AI-персоналити, звук) |
| `editorData` | Комментарии сценариста к узлу |

### Проверка навыка в диалоге (`ActiveRoll`)

```json
{ "constructor": "ActiveRoll", "RollType": "SkillCheck", "Ability": "Intelligence", "Skill": "Investigation",
  "DifficultyClassID": "<uuid → DifficultyClasses.lsx: Act1_Easy>", "Advantage": 0,
  "RollTargetSpeaker": 0, "ExcludeSpeakerOptionalBonuses": false, "ExcludeCompanionsOptionalBonuses": false,
  "children": ["<RollResult Success=true>", "<RollResult Success=false>"] }
```

- DC задаётся не числом, а **именованной ступенью** из `DifficultyClasses.lsx`:
  `Act1_VeryEasy`, `Act1_Easy`, `Act2_Medium`… (поле `Difficulties`, например 7).
  Сложность масштабируется по акту, а балансировка правится централизованно.
- `RollType` в извлечённом примере — `SkillCheck`. `Advantage` позволяет форсировать преимущество
  (обычно оно вычисляется условиями: статусы, пассивки, `OnAbilityCheck`).
- UI броска — тот же `ActiveRoll`-виджет, что и в бою (см. 09): игрок видит бонусы, может потратить вдохновение.
  «Optional bonuses» — это Guidance и Bardic Inspiration от компаньонов.
- Ветвление по исходу — дочерние узлы `RollResult { Success: true | false }`.

### Флаги и переменные

- Флаг — отдельный ресурс `Public/<Module>/Flags/<uuid>.lsf` с полями `Name`, `UUID`, `Description`
  (для сценаристов) и `Usage`, задающим область видимости. Типы областей в группах флагов:
  - `Global` — мир;
  - `Local` — внутри диалога;
  - `Object` — на конкретном персонаже;
  - `Tag` — по тегу.
- `DialogVariables.lsx`: типизированные переменные (`name`, `type = String | Int | Float | …`, `DefaultValue`).
  Пример — набор `CampString1..N` для подстановок в лагерных сценах.
- Теги (`Public/*/Tags/<uuid>.lsf`) — общий словарь между правилами и сюжетом. Одни и те же теги работают
  в условиях stats (`Tagged('UNDEAD')`), в правилах реплик (расовые варианты, `[WIZARD]`-ответы) и в Osiris.

## 2. Osiris: сюжетная логика (`RawFiles/Goals/*.txt`)

Osiris — **дедуктивный язык на правилах** в стиле Datalog с побочными эффектами. Цель (goal) — файл:

```text
Version 1
SubGoalCombiner SGC_AND
INITSECTION                         ← начальные факты
DB_GLO_PaladinOathbreaker_GenericCrimes("Murder");
KBSECTION                           ← правила
IF
ShortRested(_Char)                  ← событие движка
AND
DB_PartyMembers(_Char)              ← факт из базы (таблицы)
THEN
ApplyStatus(_Char,"SHORT_REST",6.0,1,NULL_00000000-0000-0000-0000-000000000000);   ← вызов движка

PROC
PROC_GLO_DoShortRestPAD((CHARACTER)_Char) AND DB_Players(_Player) THEN …   ← процедура
EXITSECTION
ParentTargetEdge "…"                ← иерархия целей (под-цели активируются по завершении родителя)
```

- Конструкции:
  - `DB_*` — базы фактов (таблицы кортежей); `NOT DB_…(…)` удаляет факт;
  - `IF <событие> AND <запросы> THEN <действия>`;
  - `PROC_*` — процедуры, `QRY_*` — запросы;
  - типизированные параметры `(CHARACTER)`, `(TAG)`, `(FLAG)`, `(DIFFICULTYCLASS)`;
  - GUID-литералы с человекочитаемым префиксом: `PALADIN_DEVOTION_2de0a4fc-…`.
- Компилируется в `story.div.osi`: 11 MB для основной игры, 31 MB для GustavX.
- В общих 120 целях около 2 750 правил `IF`. Это **системы**, а не квесты:
  - преступления (`_CRIME_*`, 23 цели: охрана, улики, тюрьма, подкуп);
  - лагерь и отдых (`GLO_Camp`, `GLO_ShortRest`, `GLO_CampNights`);
  - компаньоны и происхождения (`_GLO_Shared_Origins`, `PartyMembers`);
  - диалоговые помощники (`GLO_SpeakerSelector`, `GLO_Skillchecks` с `PROC_TryAbilityCheck(_Player, _Subject, _Ability, (DIFFICULTYCLASS)_DC, _Event)`);
  - нокаут, сдача (`GLO_KnockOut`, `GLO_Surrender`);
  - пропасти (`Global_Chasms`);
  - заклинания с сюжетной стороной (`GLO_Spells`, `GLO_SpeakWithDead`, `GLO_Spells_Banishment`);
  - и даже **нарушение клятвы паладина** (`GLO_PaladinOathbreaker`: таблицы «преступление × клятва × тег жертвы»).
- Граница ответственности: механика боя — в stats; **последствия в мире** (реакции NPC, флаги, клятвы,
  преступления, катсцены) — в Osiris. Мостами служат события (`ShortRested`, `StatusApplied` — 79 упоминаний в общих целях, `UsingSpell`)
  и вызовы (`ApplyStatus`, `RequestPassiveRoll`, `RequestActiveRoll`).

## 3. Выводы для нашего движка

1. Диалог — **граф узлов** с типами (`line`, `choice`, `check`, `checkResult`, `jump`, `action`), условиями
   (`requires: Condition`) и эффектами (`effects: Effect[]`). Использовать **тот же Condition AST**, что и в правилах
   (см. 11), а не отдельный язык флагов.
2. Проверки в диалоге = те же d20-тесты 2024 (`ability`, `skill?`, `dc` — именованная ступень или число,
   `advantageSources`), через тот же `RollVM` в UI. Именованные DC-ступени (`easy|medium|hard|…`) — хорошая идея.
3. Флаги — типизированные и **объявленные** (id, scope `world|party|character|dialog`, описание, тип значения).
   Линтер находит неиспользуемые и необъявленные флаги. 26k флагов BG3 показывают, что без инструментов
   это не поддерживается.
4. Варианты реплик по тегам (раса, класс, предыстория) — дешёвая реактивность. Повторяем через условия на узле или варианте текста.
5. Сюжетная логика — декларативные **правила-реакции на события** (`on: 'restShort', if: …, do: …`) и
   **таблицы фактов** вместо императивных скриптов. Osiris показывает, что даже клятва паладина и преступления
   хорошо ложатся на «события + таблицы + правила». У нас это может быть тот же event bus, что и у механик, с отдельным слоем `storyRules`.
6. Для оригинальной кампании формат — JSON или YAML с JSON Schema (или TS-типами), без привязки к редактору.
   Редактор графа появится позже.
