# 09. Структура UI (NoesisGUI XAML)

Источник: `Game.pak` → `Mods/MainUI/GUI/**`, `Public/Game/GUI/**`; отчёт `_reference/analysis/ui_report.txt`.
UI построен на **NoesisGUI** (WPF-совместимый XAML-рантайм). Свои контролы Larian подключаются из сборки
`ls:` («Code»). Всего 345 XAML-файлов.

## 1. Раскладка файлов

| Путь | Кол-во | Что |
|---|---:|---|
| `Mods/MainUI/GUI/Pages` | 168 | Экраны и виджеты (`ls:UIWidget`). Суффикс `_c` — вариант для геймпада |
| `Public/Game/GUI/Library` | 57 | `ResourceDictionary`: шаблоны данных (`DataTemplates`, `Tooltips`, `CharacterSheetTemplates`, `Reactions_c`, `TurnOrderLib`, `DiceAnimation`, `Converters`, `UXVariables`…) |
| `Public/Game/GUI/Theme` | 36 | Стили, цвета, шрифты; `Scaling/Scaled{Minimal,Small,Medium,Large,ExtraLarge}[_c]`; `Colorblind/{Deuteranopia,Protanopia,Tritanopia}.Colours` |
| `Public/Game/GUI/Widgets` | 7 | Системные: `MessageBox`, `ScreenFade`, `LoadingScreen`, `SystemNotification`… |
| `Mods/MainUI/GUI/StateMachines` | 2 | `Keyboard.xaml` и `Controller.xaml`: какие виджеты на каких слоях в каком состоянии |
| `*/GUI/Override/Clairmont` | 27 + 16 | Переопределения под отдельную платформу или устройство (кодовое имя) |
| `Mods/ModBrowser`, `Mods/CrossplayUI` | 21 | Отдельные UI-модули: мод-браузер, кроссплей |

Типы корневых элементов: `ls:UIWidget` 219, `ResourceDictionary` 116, `ls:StateMachine` 8.

## 2. Инвентарь экранов (Pages, сгруппировано)

| Группа | Экраны |
|---|---|
| Боевой HUD | `HotBar`, `ActionResources`, `ActionRadials`, `PlayerPortraits` (+`Active`), `PartyPanel`, `CombatantsOverlay` (очередь ходов), `TurnModeInfo`, `TargetInfo`, `ActiveRoll` (бросок с модификаторами), `PassiveRoll`, `ReactionDecisionPopup`, `CombatLog`, `OverheadInfo`, `HudIndicator`, `Minimap`, `CursorText`, `WorldTooltips`, `PinnedTooltips`, `SelectionFlyOut` |
| Персонаж | `CharacterPanel` (лист, инвентарь, экипировка), `CharacterLevelUp`, `CharacterCreation`, `CharacterRespec`, `CharacterFullRespec`, `CharacterChangeAppearance`, `LearnSpells` (книга волшебника), `SpellBook`, `TadpolePowersTree`, `CharacterSelect_Conditions` |
| Мир и предметы | `Container`, `Trade`, `Pickpocket`, `Combine`, `AlchemyPanel`, `SplitItem`, `SortInventory`, `Examine`, `ExamineSurfaces`, `WorldContextMenu`, `Book`, `ActiveSearch`, `Insert` |
| Диалог | `Dialogue`, `DialogueHistory` |
| Журнал | `JournalQuests`, `JournalDialogues`, `JournalMap`, `JournalInfo`, `JournalInspiration`, `JournalTutorials`, `JournalCombatLog`, `OverviewMap` |
| Отдых и лагерь | `RestPanel`, `LongRest`, `MakeCamp`, `RewardPanel` |
| Меню и системное | `MainMenu`, `GameMenu`, `NewGameSettings` (Ruleset и сложность), `SaveGame`, `LoadGame`, `Lobby`, `LobbyBrowser`, `ProfileSelect`, опции (`Audio`, `Video`, `Game`, `Interface`, `Controller`, `Keybinding`, `Accessibility`), `Credits`, `Tutorial`, `TutorialPopup`, `Notification` |

## 3. MVVM: ViewModel и биндинги

- Каждый виджет получает `DataContext` от движка. Design-time контексты объявлены как `ls:DC*`
  (`DCHotBar`, `DCDialogue`, `DCReactionDecision`, `DCCharacterCreation`, `DCSavegames`, `DCCombatLog`…).
  Всего около 50 типов DC, по одному на экран или группу.
- Элементы коллекций — типизированные VM. Их видно по `DataTemplate DataType`:

  | VM-тип | Кол-во |
  |---|---:|
  | `VMAbility` | 29 |
  | `VMSpellReference` | 26 |
  | `VMStatus` | 24 |
  | `VMItem` | 22 |
  | `VMProgression` | 17 |
  | `VMSpellSelector` | 13 |
  | `VMSkill` | 13 |
  | `VMFeatureBoost` | 13 |
  | `VMCharacterAction` | 13 |
  | `VMPassive` | 11 |
  | `VMActionResource` | 11 |
  | `VMInterrupt` | 10 |
  | `VMClass` | 10 |
  | `VMInventorySlot` | 9 |
  | `VMBoost` | 7 |
  | `VMAdvantage` | 7 |
  | `VMActionResourceCostPreview` | 7 |
  | `VMUpcast` | 6 |
  | `VMHotBarSlot` | 5 |
  | `VMTooltipSpell` / `VMTooltipItem` | 4 / 4 |
  | `VMResistance` | 4 |

  Это **проекция модели правил в UI**: у каждого понятия из stats (spell, status, passive, interrupt,
  resource, boost, progression selector) есть свой VM и свой шаблон отображения.
- Корни биндингов: `Source` 5189 (в основном статические ресурсы и **ключи локализации**: `Source='h…'`),
  `DataContext` 3348, `CurrentPlayer` 2325. `CurrentPlayer.SelectedCharacter` — глобальная точка
  доступа к активному персонажу в любом виджете.
- Команды: `CustomEvent` 230 (+138 через `DataContext.CustomEvent`) — обобщённый канал «UI → движок»;
  тултипы: `ShowTooltipOnUIElementCommand` 132, `Enable…` 62, `Hide…` 44; доменные команды:
  `SelectCharacter`, `SelectSpell`, `HighlightResourcesCommand`, `ApplySpellReplacement`, `StartLevelUp`,
  `TriggerNextPhaseCommand`.

### Ключевые биндинги боевого UI (что UI ожидает от модели правил)

| Виджет | Биндинги |
|---|---|
| `TargetInfo` | `CurrentPlayer.UIData.HitChanceDesc` (`TotalHitChance`, `Advantages`, `Disadvantages`, `Modifiers`), `DamagePreviewWithResistances.Max`, `ObservableDamagesPreview`, `StatusEffects` (`Duration`), `ConcentrationSpell`, `PlayerRelation` |
| `ActiveRoll` | `RollState`, `RollContext`, `AdvantageType`, `IsAdvantage`, `FinalResult`, `Success`, `SkippedRoll`, `BoostType`, `SourceVM` (источник модификатора), `InspirationPoints`, `DiceTypeSet`, `RemoveModifierCommand`, `TriggerNextPhaseCommand` |
| `ReactionDecisionPopup` | `Data.InterruptEvents`, `Interruptors`, `InterruptDecisions`, `PlayersWhoHaveDecision`, `InterruptReactCommand`, `InterruptDontReactPlayerCommand`, `InterruptUndecidedCommand` (мультиплеер: решает владелец) |
| `HotBar` | Колоды (`CurrentShownDeck.HotBarType`, `IsShowingPassivesDeck`, `IsShowingCustomDeck`), `ActionResource.TypeId` и `MaxValue`, `StatusEffects` (до 9 иконок), `CanEndTurn`, `InTurnBasedMode` |

Вывод: правила должны отдавать UI **объяснимые результаты**. Шанс попадания нужен как сумма с
разложением по источникам: каждое преимущество, помеха и модификатор знает свой `Source`. Бросок нужен
с фазами, где игрок может вмешаться (вдохновение, реакции).

## 4. Машина состояний и слои

`Keyboard.xaml`: 92 состояния `ls:State`, 131 `StateWidget`. У каждого состояния есть:
- `Widgets`: какие XAML-файлы показать и на каком слое (`Layer`);
- `Events`: реакции на события (`StateEvent`) с действиями `PushState`, `RemoveState`, `AddSubstate`,
  `SetSubstate`;
- флаги: `DisableStatesBelow` (модальность), `Owner = All | Player` (сплит-скрин: свой стек у каждого игрока),
  `IsModdable`, `ModType = Extend`.

```xml
<ls:State Name="SplashScreen" DisableStatesBelow="True" Layout="Common" Owner="All">
  <ls:State.Widgets>  <ls:StateWidget Filename="SplashScreen.xaml" Layer="Default"/> … </ls:State.Widgets>
  <ls:State.Events>   <ls:StateEvent Name="OpenMainMenu"> <ls:PushState Name="MainMenu"/> <ls:RemoveState/> … </ls:State.Events>
</ls:State>
```

Слои:

| Слой | Кол-во |
|---|---:|
| `PopupPanels` | 25 |
| `NonHUDWidget` | 22 |
| `MessageBox` | 20 |
| `HUD` | 18 |
| `Pause` | 17 |
| `ScreenFade` | 16 |
| `EscapeMenu` | 11 |
| `Default` | 10 |
| `Panels` | 7 |
| `Notifications` | 6 |
| `DragAndDrop` | 4 |
| `TutorialPanel` | 2 |
| `DiceRoll` | 1 |
| `HUDTop` | 1 |
| `Journal*` | по 1 |

Навигация — **стек состояний**, управляемый событиями. Виджеты не открывают друг друга напрямую.

## 5. Поведения и контролы

Самые частые `ls:`-элементы:

| Элемент | Кол-во |
|---|---:|
| `LSButton` | 1817 |
| `StateEvent` | 1666 |
| `LSTooltip` | 670 |
| `LSNineSliceImage` | 552 |
| `SetMoveFocusAction` | 397 (навигация с геймпада) |
| `LSInputBinding` | 223 |
| `CollectionFilterBehavior` | 178 |
| `CtxTransStringRunGeneratorBehavior` | 144 (сборка локализованного текста с подстановками) |
| `CollectionSortBehavior` | 91 |
| `TextBlockFormatter` | 61 |
| `LSPie` | 55 (радиальные меню) |
| `RuleSetModifierValueBehavior` | 18 |
| `RollOutcomeBehavior` | 14 |
| `LSPaperdoll` | 14 |

Специальные поведения правил:
- `NeighboringUpcastsBehavior` — показывает соседние уровни апкаста;
- `TooltipRollDiceBehavior` — кости в тултипе.

### Тултипы и тексты

Описания приходят из локализации с плейсхолдерами `[1]`, `[2]` (значения из `DescriptionParams`, см. 03)
и разметкой `<LSTag Type="Status" Tooltip="PRONE">`. UI делает из неё **вложенные тултипы**: термин внутри
тултипа сам раскрывается в тултип. Глоссарий терминов — `TooltipExtras`. Закреплённые тултипы — `PinnedTooltips`.

## 6. Выводы для нашего UI

1. MVVM с «тонкими» вью и типизированными VM на каждое понятие правил: `ActionVM`, `StatusVM`, `ModifierVM`,
   `ResourceVM`, `ReactionPromptVM`, `RollVM`. VM строятся из той же модели данных, что и правила.
2. Модель правил обязана отдавать **объяснения**: `HitChance { total, parts: [{source, kind:'adv'|'dis'|'flat', value}] }`,
   `DamagePreview { min, max, byType, afterResistances }`, `RollBreakdown`.
3. Навигация экранов — стек состояний с декларативной конфигурацией слоёв (BG3-подход хорошо масштабируется).
   Ввод абстрагирован через события, отдельные раскладки для клавиатуры и геймпада.
4. Текст — шаблоны с параметрами из данных и ссылками-терминами (вложенные тултипы). Числа не хардкодим.
5. Доступность с первого дня: шкалы масштаба UI, палитры для дальтоников, фокус-навигация.
