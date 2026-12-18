# 03. Состояния (Conditions) — D&D 2024 / SRD 5.2.1

> Источник: SRD 5.2.1 → «Rules Glossary» (записи с тегом [Condition]), стр. 177–191 PDF; строки 12537–13507
> в `sources/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md`.
>
> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC,
> available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0
> International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
>
> Русские термины ориентировочные; канон — `glossary_ru_en.md`.

---

## 1. Общие правила

- **Condition** — временное игровое состояние; его определение говорит, как оно действует, а эффект-источник — как оно заканчивается.
- **Не стакается с самим собой:** у существа состояние либо есть, либо нет. Исключение — **Exhaustion** (уровни).
  Следствие для кода: состояние = множество **экземпляров** с источниками и длительностями, а эффект «есть ли состояние» = `instances.length > 0`. Когда один источник заканчивается, состояние может остаться от другого.
- **Immunity** к состоянию — оно на вас не действует (и не накладывается).
- Список SRD 5.2.1 — 15 состояний: Blinded, Charmed, Deafened, Exhaustion, Frightened, Grappled, Incapacitated, Invisible, Paralyzed, Petrified, Poisoned, Prone, Restrained, Stunned, Unconscious.
- Новые для 2024 рядом с состояниями: **Bloodied** (не состояние — метка «HP ≤ половины»), **Stable**, **Dead** (определения в глоссарии), attitudes (Friendly/Indifferent/Hostile — тоже не состояния).

## 2. Таблица состояний

| Condition | Рус. | Эффекты (точно по SRD 5.2.1) |
|---|---|---|
| **Blinded** | Ослеплённый | Не видит; автоматически проваливает проверки, требующие зрения. Атаки по нему — Advantage; его атаки — Disadvantage. |
| **Charmed** | Очарованный | Не может атаковать очаровавшего и выбирать его целью вредоносных способностей/магических эффектов. Очаровавший имеет Advantage на проверки социального взаимодействия с ним. |
| **Deafened** | Оглохший | Не слышит; автоматически проваливает проверки, требующие слуха. |
| **Exhaustion** | Истощение | См. §3: уровни 1–6; D20 Tests −2×уровень; Speed −5×уровень ft; 6 уровень — смерть; Long Rest снимает 1 уровень. |
| **Frightened** | Испуганный | Disadvantage на проверки и атаки, **пока источник страха в линии видимости**. Не может добровольно приближаться к источнику страха. |
| **Grappled** | Схваченный | Speed 0 и не может увеличиваться. Disadvantage на атаки по любым целям, **кроме захватчика**. Захватчик может тащить/нести его, но каждый фут стоит +1 фут (если цель не Tiny и не меньше на 2+ размера). |
| **Incapacitated** | Недееспособный | Не может совершать **действия, бонусные действия и реакции**. **Концентрация прерывается.** Не может говорить. Если Incapacitated при броске инициативы — Disadvantage. |
| **Invisible** | Невидимый | Advantage на инициативу. Не подвержен эффектам, требующим, чтобы цель была видна (если создатель эффекта как-то его не видит). Снаряжение тоже скрыто. Атаки по нему — Disadvantage, его атаки — Advantage; не действует против того, кто его видит (Blindsight, Truesight, See Invisibility). |
| **Paralyzed** | Парализованный | Incapacitated. Speed 0 (не увеличивается). Автопровал спасбросков Str и Dex. Атаки по нему — Advantage. **Любое попадание с 5 ft — критическое.** |
| **Petrified** | Окаменевший | Превращён (с немагическим снаряжением) в неживое вещество; вес ×10, не стареет. Incapacitated. Speed 0. Атаки по нему — Advantage. Автопровал спасбросков Str и Dex. **Resistance ко всему урону.** Immunity к Poisoned. |
| **Poisoned** | Отравленный | Disadvantage на броски атаки и проверки характеристик. |
| **Prone** | Опрокинутый | Движение — только ползком или потратить **половину Speed**, чтобы встать (при Speed 0 встать нельзя). Его атаки — Disadvantage. Атака по нему — Advantage, если атакующий в 5 ft; иначе — Disadvantage. |
| **Restrained** | Опутанный | Speed 0 (не увеличивается). Атаки по нему — Advantage, его атаки — Disadvantage. Disadvantage на спасброски Dex. |
| **Stunned** | Ошеломлённый | Incapacitated. Автопровал спасбросков Str и Dex. Атаки по нему — Advantage. (2024: **Speed не обнуляется** — может двигаться, но не говорить/действовать.) |
| **Unconscious** | Бессознательный | Incapacitated **и Prone**, роняет всё, что держит; когда состояние заканчивается — остаётся Prone. Speed 0. Атаки по нему — Advantage. Автопровал спасбросков Str и Dex. **Попадание с 5 ft — критическое.** Не осознаёт окружение. |

## 3. Истощение (Exhaustion) 2024

| Уровень | Штраф к D20 Tests | Штраф к Speed |
|---|---|---|
| 1 | −2 | −5 ft |
| 2 | −4 | −10 ft |
| 3 | −6 | −15 ft |
| 4 | −8 | −20 ft |
| 5 | −10 | −25 ft |
| 6 | **смерть** | — |

- **Кумулятивно:** каждое получение = +1 уровень.
- **D20 Tests Affected:** результат броска уменьшается на 2 × уровень (атаки, проверки, спасброски — включая Death Saves, т.к. это тоже спасбросок к20; Initiative — это Dex check, тоже).
- **Speed Reduced:** −5 ft × уровень.
- **Removing:** **Long Rest снимает 1 уровень**; при 0 — состояние заканчивается. Также: воскрешение (Dead → −1 уровень), Greater Restoration (−1, по описанию заклинания), некоторые эффекты снимают все уровни от своего источника (Suffocation).
- Отличие от 2014: там была лестница из 6 разных эффектов (помеха на проверки → скорость вдвое → помеха на атаки/спасброски → максимум HP вдвое → скорость 0 → смерть). В 2024 — простая линейная шкала. Это **сильно проще для реализации и UI** (одно число).
- Источники в SRD: Dehydration, Malnutrition, Suffocation, Extended Travel, Extreme Cold/Heat, Frigid Water, Deep Water, заразы (Cackle Fever, Sewer Plague), Berserker Frenzy в 2024 **больше не даёт** Exhaustion (теперь это доп. урон d6 × Rage Damage при Reckless Attack). Среди SRD-заклинаний Exhaustion не накладывает ни одно; Greater Restoration снимает уровень, а Sleep (2024) автоматически не действует на существ с Immunity к Exhaustion. PHB-заклинания вроде Sickening Radiance — не в SRD.

## 4. Матрица эффектов (для движка)

Сводная таблица «что состояние делает с механикой». A = Advantage, D = Disadvantage, F = auto-fail, — = нет эффекта.

| Condition | Его атаки | Атаки по нему | Проверки | Str/Dex saves | Speed | Действия/реакции | Концентрация | Прочее |
|---|---|---|---|---|---|---|---|---|
| Blinded | D | A | F (если нужна зрение) | — | — | — | — | не видит |
| Charmed | нельзя по очаровавшему | — | очаровавший имеет A в соц. проверках | — | — | — | — | |
| Deafened | — | — | F (если нужен слух) | — | — | — | — | |
| Exhaustion N | −2N | — | −2N | −2N (все спасброски) | −5N ft | — | — | 6 = смерть |
| Frightened | D (источник в поле зрения) | — | D (источник в поле зрения) | — | нельзя приближаться к источнику | — | — | |
| Grappled | D (кроме захватчика) | — | — | — | 0 | — | — | можно тащить |
| Incapacitated | (нет действий) | — | — | — | — | **нет** | **прерывается** | не говорит; D на инициативу |
| Invisible | A | D | — | — | — | — | — | A на инициативу; не цель «видимых» эффектов |
| Paralyzed | (нет) | A; крит в 5 ft | — | F | 0 | нет (Incap.) | прерывается | |
| Petrified | (нет) | A | — | F | 0 | нет (Incap.) | прерывается | Resist all; Immune Poisoned |
| Poisoned | D | — | D | — | — | — | — | |
| Prone | D | A в 5 ft / D дальше | — | — | ползком; встать = ½ Speed | — | — | |
| Restrained | D | A | — | Dex: D | 0 | — | — | |
| Stunned | (нет) | A | — | F | **не 0** | нет (Incap.) | прерывается | |
| Unconscious | (нет) | A; крит в 5 ft | — | F | 0 | нет (Incap.) | прерывается | + Prone; роняет предметы |

Вложенность: Paralyzed/Petrified/Stunned/Unconscious **включают** Incapacitated (и всё, что из него следует). Unconscious включает ещё и Prone. Реализовывать как «состояние даёт другие состояния» (derived conditions), а не копировать эффекты.

## 5. Смежные правила, тесно связанные с состояниями

- **Hiding → Invisible.** Успешный Hide даёт Invisible «пока спрятан» (см. `02_combat.md` §3.6). Это то же состояние, что от заклинания Invisibility, но с другими условиями окончания.
- **Heavily Obscured → Blinded** при попытке видеть в этой области (вы не «ослеплены» вообще, а только относительно того, что там).
- **Knocking Out → Unconscious** + 1 HP + Short Rest (`02_combat.md` §8.6).
- **Shape-Shifting:** состояния, заклинания, проклятия переносятся между формами, если описание не говорит иное.
- **Dead:** при воскрешении состояния с неистёкшей длительностью сохраняются; Exhaustion −1.
- **Curses / Possession / Magical Contagions** — не состояния, а отдельные эффекты, часто накладывающие состояния (см. `01_core_mechanics.md` §8.9).
- Типичные механики окончания: «save at the end of each of its turns» (повтор спасброска в конце хода), «until the start/end of your next turn», «for 1 minute», «until it takes damage», «action to escape» (Grappled/Restrained от сети/паутины — проверка Str (Athletics) против DC).

## 6. Заметки для реализации

1. **Модель:** `ConditionInstance { id, condition, sourceId, sourceEffectId, appliedAt, duration, endTriggers[], saveToEnd?: {ability, dc, timing}, extra?: { fearSource?, charmer?, grappler?, escapeDC? } }`. Многие состояния параметризованы **источником** (Frightened — от кого; Charmed — кто очаровал; Grappled — кто держит, escape DC).
2. **Производные состояния** через граф включения (Unconscious ⊃ Incapacitated + Prone).
3. **Иммунитеты** проверяются до наложения; Petrified даёт Immunity к Poisoned (снимает уже наложенное Poisoned? — по тексту «You have Immunity to the Poisoned condition» → существующие экземпляры не действуют, пока Petrified).
4. **UI:** иконки состояний с тултипом «источник / сколько осталось / как снять» (как в BG3). Для Exhaustion — одно число.
5. **ИИ:** состояния — главные цели контроля (Hold Person → Paralyzed → авто-криты в мили); ИИ должен оценивать ценность состояний (матрица §4 — основа для функции оценки).
6. **BG3 отличия (2014-база + хоумрулы):** у BG3 десятки «статусов» поверх 15 условий (Burning, Wet, Chilled, Frozen, Bleeding, Reeling, Threatened, Off-Balance, Bane/Bless и т.п.); «Prone» = «Knocked Prone», вставание стоит половину движения. У нас: ядро = 15 условий SRD + отдельный слой «статусов окружения/поверхностей» (геймдизайн), чтобы не смешивать правила и хоумрулы.
