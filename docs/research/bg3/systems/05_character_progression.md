# 05. Создание персонажа и прогрессия

## 1. Поток создания персонажа (Character Creation)

Экраны/вкладки (порядок вкладок в BG3): **Origin → Race (+Subrace) → Class (+подкласс, если на 1 ур.) → Background →
Abilities (point buy) → Skills → Appearance**, в конце — создание облика **«Guardian»** (сюжетный «хранитель снов»).
Справа — подменю внешности, по центру — модель персонажа во весь рост на подиуме, слева — выбор и описание.

- **Origin:** 6 готовых героев (у каждого свой квест/реплики, иногда уникальные черты), Custom, Dark Urge.
- **Race:** 11 рас, 31 вариант (с подрасами). Раса, тип тела и расовые выборы фиксируются навсегда.
- **Class:** 12 классов. Подкласс выбирается сразу у классов «1-го уровня».
- **Background:** 12 предысторий (2 навыка + цели вдохновения); custom не может сменить позже.
- **Abilities:** point buy 27 очков, значения 8–15 (стоимость 8→0, 9→1, 10→2, 11→3, 12→4, 13→5, 14→7, 15→9), затем
  **свободные +2 и +1** (итог до 17). Есть кнопка «рекомендованный набор» для класса.
- **Skills:** класс даёт 2 (Bard/Ranger 3, Rogue 4), предыстория +2, раса иногда +1; Expertise — отдельно.
- **Appearance:** тип тела (4 варианта у части рас, 2 у остальных), идентичность (м/ж/небинарная — влияет на обращение),
  8 голосов, лицо/кожа/шрамы/веснушки/витилиго, волосы, борода, макияж, рога/хвосты/чешуя по расе/подклассу, гетерохромия.
- **Deity** — у Cleric (выбор бога).

💡 Для нашего проекта: у нас главный герой фиксированный по сюжету (аристократ в академии) — значит, ближе к схеме
**Origin**: внешность/имя частично настраиваемы, предыстория фиксирована («Noble»), класс выбирается (маг/фехтовальщик/гибрид).
Для режима битвы (6.2) — полный Custom-конструктор. Point buy 27 и предыстории 2024 (бонусы характеристик от предыстории +
Origin Feat) — берём из SRD 5.2.

## 2. Расы (11 / 31 вариант)

| Раса | Скорость | Ключевое | Подрасы |
|---|---|---|---|
| Human | 9 м | копья/алебарды, лёгкая броня, щит, +1 навык, грузоподъёмность ×1,25 | — |
| Elf | 9 м | Perception, Fey Ancestry, DV 12 м | High (кантрип Wizard), Wood (10,5 м, Stealth) |
| Drow | 9 м | Superior DV 24 м, Dancing Lights/Faerie Fire/Darkness | Lolth-Sworn, Seldarine (различие — диалоги) |
| Half-Elf | 9 м | Fey Ancestry, DV | High, Wood, Drow |
| Half-Orc | 9 м | Intimidation, DV, Savage Attacks, Relentless Endurance | — |
| Halfling | 7,5 м | Halfling Luck, Brave | Lightfoot (преим. Stealth), Strongheart (яд) |
| Dwarf | 7,5 м | Dwarven Resilience, DV | Gold (+1 HP/ур.), Shield (броня), Duergar (SDV, Enlarge, Invisibility) |
| Gnome | 7,5 м | Gnome Cunning (преим. INT/WIS/CHA-спасброски) | Forest, Deep (SDV), Rock |
| Tiefling | 9 м | сопротивление огню, DV | Asmodeus, Mephistopheles, Zariel (по 3 заклинания на 1/3/5) |
| Githyanki | 9 м | Astral Knowledge (раз в долгий — проф. во всех навыках одной характеристики), Mage Hand/Enhance Leap/Misty Step | — |
| Dragonborn | 9 м | сопротивление + дыхание (линия/конус 5 м) | 10 цветов |

## 3. Классы и подклассы (12 / 58)

| Класс | HD | Подкласс с ур. | Подклассы (BG3, вкл. Patch 8) | Ключевой ресурс |
|---|---|---|---|---|
| Barbarian | d12 | 3 | Berserker, Wildheart, Wild Magic, **Giant** | Rage |
| Bard | d8 | 3 | Lore, Valour, Swords, **Glamour** | Bardic Inspiration |
| Cleric | d8 | 1 | Life, Light, Trickery, Knowledge, Nature, Tempest, War, **Death** | Channel Divinity |
| Druid | d8 | 2 | Land, Moon, Spores, **Stars** | Wild Shape |
| Fighter | d10 | 3 | Battle Master, Champion, Eldritch Knight, **Arcane Archer** | Action Surge, Superiority Dice |
| Monk | d8 | 3 | Open Hand, Shadow, Four Elements, **Drunken Master** | Ki |
| Paladin | d10 | 1 | Devotion, Ancients, Vengeance, **Crown**, Oathbreaker (через нарушение клятвы) | Lay on Hands, Channel Oath |
| Ranger | d10 | 3 | Hunter, Beast Master, Gloom Stalker, **Swarmkeeper** | (заклинания) |
| Rogue | d8 | 3 | Thief, Arcane Trickster, Assassin, **Swashbuckler** | Sneak Attack |
| Sorcerer | d6 | 1 | Draconic, Wild Magic, Storm, **Shadow Magic** | Sorcery Points |
| Warlock | d8 | 1 | Fiend, Great Old One, Archfey, **Hexblade** | Pact Slots (short rest) |
| Wizard | d6 | 2 | 8 школ + **Bladesinging** | Arcane Recovery |

Жирным — 12 подклассов Patch 8 (апрель 2025). Заклинательная характеристика: INT — Wizard/EK/AT; WIS — Cleric/Druid/Ranger/Monk;
CHA — Bard/Paladin/Sorcerer/Warlock (и Barbarian для предметов/свитков).

## 4. Уровни, опыт, ХП

- **Кап уровня: 12.** Таблица XP (накопительно): 2 — 300; 3 — 900; 4 — 2 700; 5 — 6 500; 6 — 13 000; 7 — 21 000; 8 — 30 000;
  9 — 42 000; 10 — 56 000; 11 — 76 000; 12 — 100 000. (До 5 ур. совпадает с 5e, дальше — своя кривая под 12 уровней.)
- ХП: максимум кости на 1-м уровне, далее фиксированное среднее + CON-мод (d6=4, d8=5, d10=6, d12=7).
- PB: +2 (1–4), +3 (5–8), +4 (9–12).
- **Черты/ASI:** на 4, 8, 12 уровне класса (Fighter ещё 6, Rogue 10) → 3–4 черты за игру.

## 5. Мультикласс

- **Без требований к характеристикам** (в 5e/2024 — 13+). На Explorer мультикласс отключён.
- Кап 12 — суммарный. Каждый новый класс — с 1 уровня, частичные владения (никогда — спасброски; тяжёлая броня — никогда).
  Пример: Fighter даёт лёгкую/среднюю броню, щиты, оружие; Rogue — лёгкую броню + 1 навык; Wizard/Sorcerer — ничего.
- Ячейки: **Effective Spellcaster Level** — полные кастеры = уровень, половинные = уровень/2, трёхчетвертные (EK/AT) = /3;
  в мультиклассе дроби суммируются и округляются вниз. Warlock-ячейки отдельно.
- Заклинательная характеристика для свитков/предметов — от **последнего взятого** класса (баг-фича, часто критикуют).
- Популярные «сплэши»: Fighter 2 (Action Surge), Warlock 2 (Eldritch Blast + Agonizing), Cleric 1 (тяжёлая броня у War/Tempest/Life),
  Rogue 3–4 (второе бонусное действие у Thief). Это ведёт к «доминированию сплэшей» — см. pitfalls в README.

## 6. Черты (Feats) — 41 вариант

| Группа | Черты |
|---|---|
| Характеристики | Ability Improvement (+2 или +1/+1, до 20); половинчатые: Actor, Athlete, Durable, Heavily Armoured, Heavy Armour Master, Lightly/Moderately Armoured, Performer, Resilient, Tavern Brawler, Weapon Master |
| Атака | Great Weapon Master (−5/+10 «All In», доп. атака после крита/убийства), Sharpshooter (−5/+10, без штрафа низины), Savage Attacker, Dual Wielder, Polearm Master, Crossbow Expert, Charger, Tavern Brawler |
| Защита | Alert (+5 инициативы, иммунитет к Surprise), Tough (+2 HP/ур.), Durable, Shield Master, Defensive Duellist, Heavy Armour Master, Medium Armour Master, Mobile |
| Контроль/реакции | Sentinel, Mage Slayer, War Caster, Polearm Master |
| Магия | Spell Sniper (кантрип + порог крита −1), Elemental Adept, Magic Initiate ×6 (Bard/Cleric/Druid/Sorcerer/Warlock/Wizard), Ritual Caster, Martial Adept |
| Утилиты | Skilled (3 навыка), Lucky (3 очка), Dungeon Delver, Athlete |

GWM и Sharpshooter в BG3 — **переключатели** (toggle «All In» во вкладке Passives) — удобный UX-паттерн для «рискованных» режимов.

## 7. Предыстории и вдохновение

- 12 предысторий: Acolyte, Charlatan, Criminal, Entertainer, Folk Hero, Guild Artisan, Haunted One (только Dark Urge), Noble,
  Outlander, Sage, Soldier, Urchin. «Не влияют на диалоги и квесты» — только навыки и цели.
- **Цели вдохновения:** поступки в духе предыстории (Criminal — кражи/побег из тюрьмы, Acolyte — воскрешение «Fate Must Wait»,
  Sage — знания) → +1 Inspiration в общий пул (макс. 4) и 15–275 XP **только этому персонажу**. Многие цели взаимоисключающие.

💡 Для нашего проекта: механика «цели предыстории → вдохновение» хорошо ложится на 2024 Heroic Inspiration. Предлагаем
«Цели характера» (Ideals/Bonds) с наградой Heroic Inspiration. Слабость BG3 — предыстории не влияют на диалоги; у нас стоит
давать **теги предыстории** в диалогах (как расовые/классовые теги) — дёшево и сильно повышает реиграбельность.

## 8. Альтернативная ветка силы: иллитидские силы (как паттерн)

- **Открытие:** сюжет (Акт 1) + первый поглощённый головастик (tadpole). Ресурс развития — **паразиты** (1 сила = 1 паразит),
  находимые/отбираемые у культистов (6/7/8 носителей в актах 1/2/3, тайники по 2–6).
- **Дерево-«мозг»:** 3 кольца — внутреннее (5 базовых: Psionic Overload, Favourable Beginnings, Force Tunnel, Concentrated Blast,
  Transfuse Health), среднее (10: каждая базовая ветвится на 2), внешнее «элитное» (8; требует частичного цереморфоза в Акте 3).
  Плюс Illithid Persuasion (бесплатно), Mind Blast, сюжетные Survival Instinct, Awakened (все силы — бонусным действием).
- **Ресурсы сил:** за ход / короткий / долгий отдых. Примеры: Psionic Overload (+1d4 психического к атакам, 1d4 себе каждый ход),
  Concentrated Blast (3d6, требует концентрации и рвёт её), Transfuse Health (½ своего HP цели), Luck of the Far Realms
  (попадание → крит, 1/долгий), Cull the Weak (добивание ниже N HP), Freecast (следующее заклинание бесплатно).
- **Цена:** моральная/сюжетная (одобрение спутников, уговоры DC 15–20), визуальная (тёмные вены/глаза при частичном
  цереморфозе), финальный выбор — полная трансформация с усиленными версиями.
- Наёмники и некоторые спутники к ветке доступа не имеют.

💡 Для нашего проекта: это готовый шаблон «второй оси прогрессии вне класса» — для манхва-сюжета идеальна аналогия
**«ядро маны / наследие рода / запретная техника академии»**: ресурс-«ключи» находятся в мире (а не за уровень), дерево
с кольцами, сюжетная цена и визуальная трансформация. Обязательно: сила должна давать *новые глаголы* (как Force Tunnel,
Displace), а не только +урон.

## 9. Повышение уровня (Level Up flow)

1. При достаточном XP на портрете/в меню появляется индикатор повышения; на контроллере — пункт в главном радиале.
2. Экран Level Up: выбор класса (текущий или **Add Class** для мультикласса) → прирост HP и список новых особенностей уровня
   → пошаговые экраны выбора (подкласс, заклинания с фильтром по уровню/школе, черта или ASI, навыки/экспертиза, стиль боя,
   манёвры, воззвания, метамагия) → итоговое подтверждение.
3. Нельзя пропустить обязательный выбор; есть «рекомендованные» варианты для новичков.
4. Респек — только у Withers (полный сброс до 1 ур.).

💡 Для нашего проекта: делаем level-up как **мастер с превью «до/после»** (дельта AC/HP/урона, новые кнопки хотбара) —
в BG3 этого не хватает, игроки сравнивают в голове.

## Источники

- https://bg3.wiki/wiki/Character_creation ; https://bg3.wiki/wiki/Races ; https://bg3.wiki/wiki/Classes
- https://bg3.wiki/wiki/Experience ; https://bg3.wiki/wiki/Feats ; https://bg3.wiki/wiki/Inspiration
- https://bg3.wiki/wiki/Spells (ESL) ; https://bg3.wiki/wiki/Armour (мультикласс и броня)
- https://bg3.wiki/wiki/Illithid_powers ; https://bg3.wiki/wiki/Hirelings ; https://bg3.wiki/wiki/Withers
- https://bg3.wiki/wiki/Patch_notes/Patch_8 (новые подклассы)
- PlayStation Blog (радиал с level-up и деревом иллитидских сил): https://blog.playstation.com/2023/09/05/how-baldurs-gate-3-adapts-its-expansive-rpg-gameplay-for-your-dualsense-controller/
