# 06. Пассивки (`PassiveData`) и реакции (`InterruptData`)

## 1. Пассивки: модель

`PassiveData` (1 770 записей) — это **постоянная черта сущности**. Источники:
- классовые фичи, черты расы, фиты, предыстории;
- свойства предметов;
- пассивки, которые подключают статусы (`StatusData.Passives`).

Пассивка ничего не делает сама. Она объединяет **два независимых механизма**:

| Механизм | Поля | Записей | Смысл |
|---|---|---:|---|
| Постоянные модификаторы | `Boosts` (+ `BoostContext`, `BoostConditions`) | 825 (только бусты: 758) | Модификаторы активны, пока пассивка есть. `BoostConditions` пересчитываются на событиях `BoostContext` |
| Триггеры | `StatsFunctorContext` + `Conditions` + `StatsFunctors` | 698 (692 с функторами) | На событии проверить условие и выполнить функторы |

Остальные поля:
- `Properties`: флаги (см. ниже);
- `ToggleOnFunctors`, `ToggleOffFunctors`, `ToggleGroup`, `ToggleOffContext`: переключатели;
- `EnabledConditions` и `EnabledContext`: когда пассивка вообще активна;
- `PriorityOrder`: порядок срабатывания;
- `TooltipConditionalDamage`: подсказка в UI.

### События (`StatsFunctorContext`), всего 45 значений в перечислении

Частота в данных:

| Контекст | Кол-во | Когда срабатывает (для владельца пассивки) |
|---|---:|---|
| `OnDamage` | 175 | Владелец **наносит** урон |
| `OnAttack` | 92 | Владелец атакует |
| `OnDamaged` | 72 | Владелец **получает** урон |
| `OnCast` | 70 | Владелец использует действие или заклинание |
| `OnCreate` | 63 | Сущность создана или загружена (инициализация) |
| `OnAttacked` | 55 | Владельца атакуют |
| `OnStatusApplied` / `OnStatusApply` | 52 / 14 | На владельца наложен статус / статус накладывается (до применения) |
| `OnStatusRemoved` | 25 | Статус снят |
| `OnTurn` | 16 | Ход |
| `OnLongRest` / `OnShortRest` | 14 / 7 | Отдых |
| `OnHeal` / `OnHealed` | 14 / 9 | Владелец лечит / владельца лечат |
| `OnObscurityChanged` | 13 | Изменилась освещённость |
| `OnAbilityCheck` | 9 | Проверка характеристики |
| `OnEquip` | 9 | Экипировка |
| `OnMovedDistance` | 7 | Пройдено расстояние |
| `OnCastResolved` | 7 | Действие завершено |
| `OnCombatStarted` / `OnCombatEnded` | 3 / 1 | Начало / конец боя |
| `OnSurfaceEnter` | 1 | Вход в поверхность |
| `OnPush` / `OnPushed` | — | Толкает / толкают |
| `OnEnterAttackRange` | 1 | Вход в зону досягаемости |

Пары «активный / пассивный» (`OnDamage` и `OnDamaged`, `OnAttack` и `OnAttacked`, `OnHeal` и `OnHealed`)
избавляют от необходимости указывать субъект события.

Внутри срабатывания `context.HasContextFlag(StatsFunctorContext.OnCast)` позволяет одной пассивке
обрабатывать несколько событий по-разному (так сделан `ExtraAttack`).

### Флаги `Properties`

| Флаг | Кол-во |
|---|---:|
| `Highlighted` (показывать в листе персонажа) | 512 |
| `IsHidden` | 296 |
| `IsToggled` | 66 |
| `ToggledDefaultAddToHotbar` | 44 |
| `ToggledDefaultOn` | 32 |
| `OncePerAttack` | 32 |
| `Temporary` | 20 |
| `OncePerTurn` | 18 |
| `ForceShowInCC` | 13 |
| `OncePerLongRest` | 11 |
| `OncePerShortRest` | 10 |
| `MetaMagic` | 9 |
| `OncePerCombat` | 4 |
| `ToggleForParty` | 1 |

**Лимиты частоты здесь — встроенные флаги**, это удачное решение. В статусах их нет, поэтому там
нужны технические статусы.

## 2. Паттерны пассивок (на примерах)

| Паттерн | Пример | Устройство |
|---|---|---|
| Статический модификатор | `Alert` | `Boosts = Initiative(5);StatusImmunity(SURPRISED)` |
| Статический модификатор | `Durable` | `Boosts = Ability(Constitution,1,20)` (+1, максимум 20) |
| Выдача возможности | `AttackOfOpportunity` (у всех через базовый `_Base`) | `Boosts = UnlockInterrupt(Interrupt_AttackOfOpportunity)` |
| Условные модификаторы | `Rage_Rage_Boosts` | `BoostContext = OnEquip;OnCreate`, `BoostConditions = not HasHeavyArmor(context.Source)`, `Boosts = Advantage(Ability,Strength);Resistance(Slashing,Resistant);…;IF(IsAttackType(...MeleeWeaponAttack)):CharacterWeaponDamage(LevelMapValue(RageDamage))` |
| Триггер | `Rage_Attack` | `OnAttack`: при атаке по врагу наложить на себя `RAGE_STOP_REMOVE`. Это реализация правила «ярость продолжается, если вы атаковали» |
| Триггер → статус → действие | `GreatWeaponMaster_BonusAttack` | `OnAttack` + `Conditions` (крит или добивание, ближняя атака оружием) → `ApplyStatus(SELF, GREAT_WEAPON_MASTER_BONUS_ATTACK)`. Статус открывает бонусное действие-атаку |
| Переключатель | `Sharpshooter_AllIn` | `IsToggled;ToggledDefaultOn` + `Boosts = IF(Sharpshooter(context.Source)):RollBonus(RangedWeaponAttack,-5);…CharacterWeaponDamage(10)` |
| Конечный автомат на статусах | `ExtraAttack` | `OnCast;OnStatusRemoved;OnStatusApplied` → очередь статусов `EXTRA_ATTACK_Q` → `EXTRA_ATTACK` с приоритетами против других источников доп. атаки |

Самый показательный пример — **Rage**. Это:
- действие `Shout_Rage` с ценой `Rage:1` и бонусным действием;
- статус `RAGE`, который подключает 4 пассивки, переключает анимации и открывает `Shout_EndRage`;
- технические статусы `RAGE_STOP_REMOVE`, `RAGE_ENDED`, `RAGE_NO_HEAVY_ARMOUR_VFX`;
- снятие через `RemoveConditions = not HasStatus('RAGE_STOP_REMOVE') or not Combat()`.

Правило «ярость кончается, если вы не атаковали и не получили урон» выражено цепочкой из
3–4 сущностей. Это работает, но читается плохо.

## 3. Реакции (`InterruptData`)

239 записей. Персонаж получает реакцию бустом `UnlockInterrupt(Name)` (194 упоминания).
Реакция — это **подписка на точку прерывания конвейера** чужого или своего действия.

| Поле | Значения / смысл |
|---|---|
| `InterruptContext` | Точка прерывания: `OnSpellCast` 9, `OnPostRoll` 31, `OnCastHit` 33, `OnPreDamage` 8, `OnEnterAttackRange` 1, `OnLeaveAttackRange` 2, `OnStatusApplied` 1. В перечислении есть ещё `OnDeath` |
| `InterruptContextScope` | `Self` 58 (событие касается самого наблюдателя), `Nearby` 21 (событие рядом, например Counterspell). В перечислении есть ещё `Far` |
| `Conditions` | Условие срабатывания. В контексте есть `context.Observer`: тот, кто реагирует |
| `Roll` | Необязательный бросок (Counterspell: `TryCounterspellHigherLevel(3)`) |
| `Properties` | Функторы при срабатывании |
| `Success` / `Failure` | Функторы по исходу `Roll` |
| `Cost` | Ресурсы: `ReactionActionPoint:1` 90; ячейки `SpellSlotsGroup:1:1:N`. Многие **не** тратят реакцию: Sneak Attack (`SneakAttack_Charge:1`), Divine Smite (только ячейка), Bardic Inspiration (`BardicInspiration:1`) |
| `Cooldown` | Например `OncePerTurn` у Sneak Attack |
| `Stack` | Группа взаимоисключения (одна реакция из группы на событие) |
| `InterruptDefaultValue` | `Enabled` 86 (включена по умолчанию), `Ask` 63 (по умолчанию спрашивать игрока). Комбинация `Ask;Enabled` типична для заклинаний-реакций |
| `Container` | `YesNoDecision` 75: тип диалога в UI |
| `EnableCondition` + `EnableContext` | Когда реакция вообще доступна; пересчитывается на `OnStatusApplied`, `OnEquip`, `OnActionResourcesChanged` и т.п. Пример: AoO недоступна при `SG_Blinded` |
| `InterruptFlags` | `InterruptWhileInvisible` |

### Временная шкала действия и точки прерывания

```
[OnSpellCast] ── Counterspell (Nearby): Roll → Success: Counterspell()
   │
   ▼ бросок атаки / спасброска
[OnPostRoll] ── Shield: AdjustRoll(-5) по атаке; Bardic Inspiration: AdjustRoll(+1dX);
   │             Portent: SetRoll(N); Cutting Words
   ▼ исход известен (hit/miss/crit)
[OnCastHit] ── Divine Smite, Sneak Attack: DealDamage(...) добавляется к удару
   │
[OnPreDamage] ── Shield против Magic Missile; уменьшение урона
   ▼ урон применён
[OnStatusApplied] / [OnDeath]
Движение: [OnEnterAttackRange] / [OnLeaveAttackRange] ── Attack of Opportunity: UseAttack()
```

### Примеры (сокращённо)

- **Shield (Wizard)**:
  - `OnPostRoll;OnPreDamage`, scope `Self`.
  - Условие: `IsAbleToReact(context.Observer) and Self(context.Target, context.Observer) and (HasInterruptedAttack() and IsFlatValueInterruptInteresting(5, context.Source) or MagicMissileSpellCheck())`.
  - Эффект: `AdjustRoll(-5)` либо `SetRoll(0)` против Magic Missile, затем `ApplyStatus(OBSERVER_OBSERVER, SHIELD, 100, 1)`.
  - Цена: `ReactionActionPoint:1;SpellSlotsGroup:1:1:1`.
  - `IsFlatValueInterruptInteresting(5)` — это **эвристика полезности**: не предлагать реакцию,
    если −5 не меняет исход. Отличная UX-деталь.
- **Counterspell**: `OnSpellCast`, scope `Nearby`. Условие включает `Enemy(context.Source, context.Observer) and IsSpell()`.
  Исход: `Roll` → `Success = Counterspell()` / `Failure`.
- **Attack of Opportunity**: `OnLeaveAttackRange` → `UseAttack()`. Условие содержит около 10 исключений
  (Sanctuary, Mobile, AI-флаги…). Отдельная ветка для фита Sentinel.
- **Sneak Attack**: `OnCastHit`, `Cost = SneakAttack_Charge:1`, `Cooldown = OncePerTurn`, `DefaultValue = Enabled`.
  Урон: `LevelMapValue(SneakAttack)`.
  - Условие «finesse или дальнобойное оружие» записано через `WieldingFinesseWeaponInSpecificHand`.
  - Правило 5e «преимущество или союзник рядом с целью» записано так:
    `(HasDamageEffectFlag(DamageFlags.AttackAdvantage) or HasAllyWithinRange('SG_Incapacitated',1.5)) and not HasDamageEffectFlag(DamageFlags.AttackDisadvantage)`.
    Флаги преимущества берутся из уже совершённого броска (payload события).
  - Критический удар и добивание обрабатываются отдельными записями (`not IsCritical() and not IsKillingBlow()`).
- **Bardic Inspiration**: реакция **владельца кости**, а не барда: `AdjustRoll(OBSERVER_OBSERVER, ResourceRoll(BardicInspiration,1))`.
  Варианты d6, d8 и d10 оформлены отдельными записями.
- **Portent**: 20 записей `Interrupt_Portent_1..20` и 20 ресурсов-зарядов. Каждая под свой результат кости.
  Это антипаттерн: отсутствие параметризации.

### UI реакций

Попап `ReactionDecisionPopup` (см. 09) получает список `Interruptors` и `InterruptEvents` и команды
`InterruptReactCommand` / `DontReact`. Настройки «всегда спрашивать / никогда» живут в
`Ruleset`-модификаторах (`REACTION_ALWAYS_ASK`) и в персональных переключателях на панели реакций.

## 4. Выводы для нашего движка

1. Пассивку разделить на два ортогональных механизма, как в BG3: `modifiers[]` (с `when`) и `triggers[]`
   (`on: EventType`, `if: Condition`, `do: Effect[]`, `limit: perTurn|perAttack|perRest…`).
2. События должны быть **типизированы и иметь payload**: `attackRolled{attacker,target,roll,weapon}`,
   `damageDealt{…}` и т.д. Один триггер — одно событие, без `HasContextFlag`-ветвления.
3. Реакции — это триггеры на **точках конвейера** с политикой подтверждения:
   - `prompt: 'ask' | 'auto' | 'off'`;
   - эвристика полезности (`isInteresting`), чтобы не спамить попапами;
   - явная стоимость (`reaction` — только один из возможных ресурсов).
4. Точки конвейера зафиксировать в коде как enum:
   `beforeAction`, `afterRoll` (можно менять бросок), `onHit`, `beforeDamage`, `afterDamage`,
   `onMoveOutOfReach`, `onDeath`. Набор BG3 хорошо подходит как отправная точка.
5. «Extra Attack», «Rage continues», «once per turn» — встроенные механики или поля, а не цепочки статусов.
6. Параметризованные ресурсы (Portent: значения d20 как payload заряда) вместо N копий.
