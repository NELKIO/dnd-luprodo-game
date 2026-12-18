# 00. Правовая база и источники правил D&D 2024

> **Это сводка фактов, а не юридическая консультация.** Перед публичным релизом (особенно коммерческим) нужна
> проверка юристом, знакомым с авторским правом РФ/ЕС/США и лицензиями Creative Commons.
> Дата среза: 2026-12-18.

---

## 0. Коротко (TL;DR)

1. **Единственная открытая основа правил D&D 2024 — SRD 5.2.1** (Wizards of the Coast, **CC-BY-4.0**). Новее версии нет: на https://www.dndbeyond.com/srd на декабрь 2026 доступны только 5.2.1 (EN — 01.05.2025; DE/ES/FR/IT — 08.12.2025) и предыдущая 5.2.0 (22.04.2025). 5.2.2/5.3 упоминаются в FAQ лишь как гипотетические будущие версии.
2. CC-BY-4.0 **безотзывна**, разрешает коммерческое использование, модификацию, перевод и open source при одном условии — **атрибуции** (точный текст ниже). WotC прямо пишет в FAQ, что не может отозвать или изменить SRD 5.2.
3. **Всё, что вне SRD** (36 из 48 подклассов PHB 2024, Aasimar, 12 из 16 предысторий, большинство feats, ≈ 50 заклинаний PHB, весь лор, Forgotten Realms, большинство монстров MM 2025, арт — см. §3) — **защищено авторским правом/товарными знаками WotC**. Тексты нельзя копировать; названия брендовых сущностей нельзя использовать.
4. **Товарные знаки не лицензируются CC-BY** (п. 2(b)(2) лицензии): нельзя называть игру «D&D», «Dungeons & Dragons», использовать логотипы, «Baldur's Gate», «Forgotten Realms». Разрешённая формулировка от WotC: «**compatible with fifth edition**» или «**5E compatible**».
5. **dnd.su / next.dnd.su и русский PHB 2024** — переводы защищённых текстов без какой-либо лицензии (у next.dnd.su нет ToS, только «материалы представлены для ознакомления»; RU PHB 2024 — неофициальный фанатский перевод, Hobby World правила 2024 не издавала). Использовать **только как справочник терминов**, не копировать описания и не парсить списки в данные. См. §6.
6. Прецедент: **Solasta (SRD 5.1) и Solasta II (SRD 5.2, правила 2024)** — коммерческие CRPG на SRD без лицензии D&D, недостающие подклассы/расы/монстров сделали сами. Это наша модель.
7. Архитектура контента: **ядро SRD (CC-BY) и наш оригинальный контент — отдельными паками**, а всё, что выведено из PHB/DMG/MM за пределами SRD («extended»), — в отдельном паке, который по умолчанию **не входит в публичные сборки** (§8).

## 1. SRD 5.2.1 — лицензия и атрибуция

### 1.1. Факты

| Параметр | Значение | Источник |
|---|---|---|
| Документ | System Reference Document 5.2.1, 364 стр., PDF | `sources/srd_5.2.1_official/SRD_CC_v5.2.1.pdf` |
| Лицензия | Creative Commons Attribution 4.0 International (CC-BY-4.0) | PDF стр. 1 «Legal Information» |
| Отзыв | «Wizards of the Coast cannot revoke or alter SRD 5.2 or remove it from Creative Commons» | FAQ https://www.dndbeyond.com/srd |
| Коммерция | разрешена («including for crowdfunding») | FAQ |
| Будущие версии | только CC (OGL для новых SRD не используется); каждая версия лицензируется отдельно | FAQ |
| Видеоигры | в FAQ отдельно не упоминаются; CC-BY не ограничивает носитель («all media and formats», п. 2(a)(4)) | CC-BY-4.0 legalcode |
| Прецедент видеоигры | Solasta II (Tactical Adventures/Kepler, EA март 2026) построена на SRD 5.2 | https://www.solasta-game.com/news/208-solasta-ii-is-switching-to-the-2024-ruleset |

### 1.2. Обязательный текст атрибуции (дословно, PDF стр. 1)

```
This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the
Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
```

Дополнительные условия из того же раздела PDF:
- «**Please do not include any other attribution to Wizards** or its parent or affiliates other than that provided above.» — не писать «спасибо WotC», «по лицензии Hasbro» и т.п.
- «You may, however, include a statement on your work indicating that it is **“compatible with fifth edition”** or **“5E compatible.”**»
- Раздел 5 CC-BY-4.0 — отказ от гарантий.

Требования самой CC-BY-4.0 (п. 3(a)): сохранить указание автора и ссылку на лицензию; **указать, что материал изменён** (мы адаптируем/переводим — нужно написать «adapted/translated from SRD 5.2.1»); не создавать впечатления одобрения со стороны WotC (п. 2(a)(6)). Где размещать в игре: экран Credits/About + файл `LICENSES/SRD-5.2.1.txt` в сборке + шапка датасетов. Для русского перевода SRD-текста — та же атрибуция + пометка «переведено и адаптировано».

### 1.3. Что не покрывает CC-BY

- **Товарные знаки и патенты** (п. 2(b)(2)): Dungeons & Dragons, D&D, амперсанд-дракон, Wizards of the Coast, названия продуктов и сеттингов.
- **Моральные права/публичность** (п. 2(b)(1)).
- Материалы, которых **нет в тексте SRD** (даже если они из той же книги).

## 2. Охрана механик vs охрана текста (контекст)

- США: идеи, процедуры, системы, методы не охраняются авторским правом (17 U.S.C. §102(b)); охраняется **конкретное выражение** (текст, арт, оригинальные имена/персонажи/сеттинг). Игровые правила как таковые — серая зона, которую WotC исторически не оспаривала для «клонов», но оспаривала копирование текста/PI. Товарные знаки — отдельный режим.
- РФ: ГК РФ ст. 1259 п. 5 — авторские права **не распространяются на идеи, концепции, принципы, методы, процессы, системы, способы решения задач**. Перевод — производное произведение (ст. 1260), у переводчика собственное право, при этом для перевода нужны права на оригинал.
- Практический вывод (консервативный): **публично поставляем только SRD + своё**. Механики PHB вне SRD можно переосмыслять своими словами и под своими именами, но это зона риска («похоже до степени смешения» + исторически агрессивная позиция WotC к PI); решение принимается отдельно и только после юридической оценки (§8).

## 3. Что входит в SRD 5.2.1, а что — только в книгах 2024

| Категория | В SRD 5.2.1 | Только в PHB 2024 / DMG 2024 / MM 2025 (не использовать текст/названия-PI) |
|---|---|---|
| **Классы** | все 12: Barbarian, Bard, Cleric, Druid, Fighter, Monk, Paladin, Ranger, Rogue, Sorcerer, Warlock, Wizard — полностью 1–20 | Artificer (не входит ни в SRD, ни в PHB; Eberron-книга) |
| **Подклассы** | **12** (по одному): Path of the Berserker, College of Lore, Life Domain, Circle of the Land, Champion, Warrior of the Open Hand, Oath of Devotion, Hunter, Thief, Draconic Sorcery, Fiend Patron, Evoker | **36** остальных подклассов PHB 2024 (по 3 на класс: например, Wild Heart, World Tree, Zealot; Dance, Glamour, Valor; Light, Trickery, War; Moon, Sea, Stars; Battle Master, Eldritch Knight, Psi Warrior; Mercy, Shadow, Elements; Ancients, Glory, Vengeance; Beast Master, Fey Wanderer, Gloom Stalker; Arcane Trickster, Assassin, Soulknife; Aberrant, Clockwork, Wild Magic; Archfey, Celestial, Great Old One; Abjurer, Diviner, Illusionist) + подклассы из дополнений — список в `11_full_content_catalog.md` |
| **Виды (species)** | **9**: Dragonborn, Dwarf, Elf, Gnome, Goliath, Halfling, Human, Orc, Tiefling | **Aasimar** (прямо назван в FAQ как исключённый) + виды дополнений |
| **Предыстории** | **4**: Acolyte, Criminal, Sage, Soldier | 12 остальных PHB (Artisan, Charlatan, Entertainer, Farmer, Guard, Guide, Hermit, Merchant, Noble, Sailor, Scribe, Wayfarer) |
| **Feats** | **17**: Origin — Alert, Magic Initiate, Savage Attacker, Skilled; General — Ability Score Improvement, Grappler; Fighting Style — Archery, Defense, Great Weapon Fighting, Two-Weapon Fighting; Epic Boon — Combat Prowess, Dimensional Travel, Fate, Irresistible Offense, Spell Recall, the Night Spirit, Truesight | остальные feats PHB 2024 (Lucky, Tough, Great Weapon Master, Sharpshooter, Sentinel, War Caster, Polearm Master, Crossbow Expert, Resilient, Tavern Brawler, Healer, Musician, Crafter, Fey/Shadow Touched, Elemental Adept, Mage Slayer, Lightly/Moderately/Heavily Armored, Actor, Athlete, Charger, Chef, Defensive Duelist, Dual Wielder, Durable, Inspiring Leader, Keen Mind, Mounted Combatant, Observant, Piercer/Crusher/Slasher, Poisoner, Ritual Caster, Shield Master, Skill Expert, Skulker, Speedy, Spell Sniper, Telekinetic, Telepathic, Weapon Master, прочие Fighting Styles и Epic Boons…) |
| **Заклинания** | **339** | ≈ 50 заклинаний PHB 2024 сверх SRD + заклинания дополнений. Заклинания с именами волшебников (Bigby's, Tasha's, Melf's, Mordenkainen's, Otiluke's, Rary's, Leomund's, Evard's, Drawmij's, Nystul's…) в SRD переименованы (Arcane Hand, Hideous Laughter, Acid Arrow, Arcane Sword, Resilient Sphere, Telepathic Bond, Tiny Hut, Black Tentacles, Instant Summons, Arcanist's Magic Aura…) — **использовать только SRD-имена** |
| **Магические предметы** | ≈ 258 записей (включая группы вариантов) | остальные предметы DMG 2024; **Deck of Many Things → в SRD «Mysterious Deck»**, **Orb of Dragonkind → «Dragon Orb»** |
| **Монстры** | **330** стат-блоков (+6 внутри заклинаний/предметов) | ≈ 200+ стат-блоков MM 2025 вне SRD; брендовые существа: **Beholder**, **Mind Flayer**, **Githyanki/Githzerai**, **Displacer Beast**, **Carrion Crawler**, **Umber Hulk**, **Yuan-ti**, **Kuo-toa**, **Slaadi** и др.; имена **Strahd, Orcus, Tiamat** (FAQ: «won't appear in SRD 5.2») |
| **Правила ГМ** | Gameplay Toolbox: путешествия, проклятия/заразы, окружение, страх/стресс, яды, ловушки, построение боёв; правила магпредметов | остальной DMG 2024 (бастионы, создание кампаний, лор планов, большинство таблиц) |
| **Лор/сеттинг** | почти нет (Pantheons и Planes of Existence убраны как «не несущие правил») | Forgotten Realms (по FAQ — доступен только через DMsGuild), Greyhawk, Eberron, планарные космологии, божества |

## 4. Красные флаги — чего нельзя

| Нельзя | Почему | Чем заменить |
|---|---|---|
| Копировать текст PHB/DMG/MM 2024 (EN или RU), в т.ч. описания заклинаний/подклассов вне SRD | авторское право WotC (+ переводчиков для RU) | SRD-текст или собственные формулировки |
| Названия «Dungeons & Dragons», «D&D», логотипы, «Baldur's Gate», «Forgotten Realms», «Faerûn», «Waterdeep», имена божеств/персонажей FR (Mystra, Bane, Elminster, Drizzt…) | товарные знаки / охраняемые персонажи и сеттинг | свой мир, свои боги; фраза «compatible with fifth edition» |
| Брендовые монстры (Beholder, Mind Flayer, Githyanki, Displacer Beast…) и имена (Strahd, Tiamat, Orcus) | исключены из SRD «based on brand identity protection» | собственные аналоги с оригинальным дизайном и именем |
| Заклинания/предметы с именами (Bigby's Hand, Tasha's Hideous Laughter, Deck of Many Things) | имена — PI | SRD-имена (Arcane Hand, Hideous Laughter, Mysterious Deck) |
| Ассеты, тексты, диалоги, персонажи, сюжет, данные (файлы статов) **BG3/Larian** | авторское право Larian; лицензионный контент WotC внутри BG3 | изучать как референс UX/баланса, реализовать своё |
| Данные **5etools** (полные книги) | неавторизованные копии защищённого контента | 5e-bits / Open5e / Foundry (SRD) |
| Тексты dnd.su / next.dnd.su, RU PHB 2024 PDF | перевод защищённого произведения (§6) | термины — можно; тексты — свой перевод SRD |
| Атрибуция «при поддержке WotC», упоминание WotC где-либо, кроме обязательной фразы | прямой запрет в Legal Information SRD | только обязательная фраза |
| Иконки/арт из Foundry dnd5e, Open5e (CC-BY-NC арт!) | отдельные лицензии, часто NC | свой арт |
| Контент кроссоверов (D&D: World of Warcraft — IP Blizzard; Lorwyn: First Light — IP MTG) и сеттинговых книг (Eberron, Ravenloft, Forgotten Realms) из `11_full_content_catalog.md` | чужие/брендовые IP (Universes Beyond), имена фракций и мест — PI; ни строки не в SRD | только как вдохновение для `original/`; даже во внутренний `extended-2024` не тянуть WoW-контент |

## 5. Датасеты и их лицензии (подробно — `sources/SOURCES_AND_LICENSES.md`)

| Датасет | Лицензия кода | Лицензия данных | 2024-полнота (SRD 5.2.1) | Формат | Активность | Оценка |
|---|---|---|---|---|---|---|
| **5e-bits/5e-srd-api** (`packages/5e-database/src/2024/en`; старый репо 5e-database архивирован) | MIT | SRD 5.2 CC-BY | полный: 339 spells, 341 monsters (формы оборотней разнесены; **нет Octopus**), 262 magic items, 12 classes + levels/features, subclasses, species/traits, backgrounds, feats, weapon mastery | JSON (Mongo-стиль, ссылки `index/url`), REST+GraphQL API `/api/2024` | очень активен (релиз 7.12.0 от 17.12.2026; свежие issues о расхождениях с PDF) | **основной источник для классов/уровней/заклинаний** |
| **Open5e v2** (`data/v2/wizards-of-the-coast/srd-2024`) | Modified MIT | SRD CC-BY (`cc-by-40`) | 339 spells (+ SpellCastingOption по уровням ячейки), 331 creatures (нет 5 призывов), items/magic items (фильтр по document в API глючит), classes/features, species, backgrounds, feats, rules | Django fixtures JSON, нормализованные таблицы (CreatureAction/Attack…) | активен (v2.3.0, 04.12.2026) | **лучший для монстров** (атаки разобраны), хорош для перекрёстной проверки |
| **Foundry VTT dnd5e** (`packs/_source/*24`) | MIT | SRD 5.1 + 5.2 CC-BY; арт — отдельно | 2024-паки SRD (классы, заклинания, снаряжение, feats, origins, monsterfeatures; бестиарий 2024 — в основном платный MM у Foundry) | YAML/JSON документы Foundry с **Activities** и **Active Effects** — машинно-исполняемая модель эффектов | очень активен (6.2.x, 17.12.2026) | **лучший референс модели эффектов** (как превратить текст в исполняемые данные) |
| **your5e/5e-srd-markdown** | не указана | SRD CC-BY | полный текст 5.2.1 | Markdown (1 файл / 1290 файлов / Obsidian) | 2025-10 | **лучший чистый текст** для чтения, поиска и парсинга |
| oldmanumby/dnd.srd.5.2.1, Baldrico fork | не указана | SRD CC-BY | полный | Markdown (Obsidian, по главам) | 2026-06 | альтернатива |
| downfallx/dnd-5e-srd-markdown | NOASSERTION | SRD | заявлено полное | Markdown | 2026-01 | не загружен |
| mischief-dev/opendm-engine (бывш. pshouse/agent-srd-2024) | MIT | SRD 5.2 | данные 5e-bits + SQLite/FTS5, MCP | SQLite, Markdown-карточки | активен (12.2026), 2★ | идея «resolved bundle»; см. `12_libraries_and_engines.md` |
| **Open5e — сторонние открытые книги** | — | Black Flag SRD (Kobold Press, **CC-BY-4.0**), A5e (EN Publishing, CC-BY/OGL), Tome of Beasts 1–3, Deep Magic (OGL 1.0a), Spells That Don't Suck (CC-BY) | правила 2014/A5e, требуют конверсии | те же фикстуры | — | **резерв для расширения бестиария/заклинаний** легально (OGL требует включить текст лицензии и соблюдать PI; Tal'Dorei — PI Critical Role, избегать) |
| 5etools | MIT (код) | **нелегальные копии книг** | всё | JSON | — | **не использовать** |

## 6. Русскоязычные источники

> Детальный разбор терминов и источников — `glossary_ru_en.md` (исследование 2026-12-18). Ниже — правовой статус.

| Источник | Что это | Правовой статус (факты) | Как используем |
|---|---|---|---|
| **next.dnd.su** | раздел dnd.su с правилами 2024 (переводы PHB 2024 и др.); в списках встроен JSON `window.LIST` с RU/EN названиями (514 заклинаний, 206 feats, 752 существа, 602 магпредмета) | **ToS и лицензии нет**; весь правовой текст в футере: «© 2017 - 2026. Материалы представлены для ознакомления. Права на материалы Wizards of the Coast принадлежат Wizards of the Coast.» (https://next.dnd.su/) | **канон русских терминов** (де-факто стандарт сообщества); тексты не копируем, **не парсим** в игровые данные |
| **dnd.su** (2014) | то же для 5e 2014 | то же | варианты терминов 2014 — как алиасы |
| **RU PHB 2024 PDF** (dungeonsanddragons.ru, 112 МБ, 388 стр.) | **неофициальный фанатский перевод** команды dungeonsanddragons.ru (Dungeons_ru), среди переводчиков — участники dnd.su (https://dndvault.ru/book-phb-2024) | лицензии нет; футер сайта просит ссылку при перепечатке, но прав не даёт. **Hobby World правила 2024 не издавала** (единственный лицензированный русский 5e — PHB 2014) | **не скачиваем**; только сверка терминов (совпадают с next.dnd.su, например все 17 SRD-feats) |
| Foundry ru-ru (Phenomen, https://github.com/phenomen/foundry-vtt-ru) | Babele-JSON переводы SRD 5.2-компендиев (термины Hobby World / Adventure Guys + альтернатива Dungeons.ru) | **лицензии нет** | не использовать как данные; только сравнение вариантов терминов |
| TTG Club (`core-app`) | русский справочник; код Apache-2.0 (с 2025-03-20) | данные без лицензии; публичного API нет | не использовать как данные |
| Adventure Guys, Koroz | фанатские переводы PHB 2024 (Boosty) | без лицензии | только термины-алиасы |
| Русский перевод SRD 5.2.1 | официального нет (WotC выпустила только DE/ES/FR/IT) | CC-BY позволяет **нам** перевести SRD; наш перевод = Adapted Material (пометка об изменениях + атрибуция) | **делаем свой перевод SRD-текстов** для локализации игры |

Отдельные термины («Преимущество», «Спасбросок», «Класс Доспеха») — короткие словосочетания, не объекты авторского права; пользоваться устоявшейся терминологией сообщества нормально и полезно для игроков. **Но:** массовое копирование списков названий с одного сайта (сотни заклинаний/монстров) ближе к извлечению базы данных — в публичном репозитории и в игровых данных так не делать; переводить названия самостоятельно, сверяясь с сообществом точечно. Приложения A–F в `glossary_ru_en.md` (≈1400 названий из next.dnd.su / Foundry ru-ru) помечены как внутренний справочник переводчика и **должны быть удалены/сокращены до публикации репозитория** (решение владельца).

Опасные коллизии терминов (нужен lint локализации): «Воплощение» = Evocation на next.dnd.su, но Conjuration у Hobby World/Adventure Guys; «Маленький» = Small на next.dnd.su, но Tiny у HW/AG; «Перезарядка» на next.dnd.su — и свойство оружия Loading, и Recharge монстров. Foundry ru-ru (вариант AG) возвращает в названия заклинаний «Мелфа», «Бигби» — для нас только SRD-имена без персонажей.

## 7. Как это сделали другие

| Проект | База | Что делали с недостающим | Урок |
|---|---|---|---|
| **Baldur's Gate 3** (Larian, 2023) | полная коммерческая лицензия WotC (бренд D&D, Forgotten Realms, PHB/MM) + собственные хоумрулы (база 5e 2014) | — | Нам недоступно; заимствуем только идеи/UX/баланс |
| **Solasta: Crown of the Magister** (Tactical Adventures, 2021) | SRD 5.1 под OGL | «homebrew ancestries and races and then classes and subclasses»: собственные подклассы (2 своих + SRD на класс при релизе, позже 4 на класс в DLC с метками SRD/Solasta/Community), у Wizard — вообще без SRD-подкласса; свой мир; свет как механика | Модель для нас; собственные подклассы — это норма |
| **Solasta II** (EA март 2026) | **SRD 5.2** («not using the D&D ruleset per se — we are using the System Reference Document»); ждали SRD 5.2, т.к. без него «could not legally implement the new ruleset» | свои подклассы (например, Aether Warden, Commander для Fighter) | Прямое подтверждение: правила 2024 в коммерческой видеоигре на SRD 5.2 без лицензии |
| **Foundry VTT dnd5e** | код MIT, контент SRD 5.1/5.2 CC-BY в бесплатной системе | PHB/DMG/MM 2024 продаются как официальные лицензированные премиум-модули (отдельно, не в open-source репо) | Разделение «открытое ядро SRD» и «платный/лицензированный контент» — та же схема паков, что §8 |
| **Open5e / 5e-bits** | только SRD (+ сторонние OGL/CC книги у Open5e, каждая с меткой лицензии на уровне документа) | — | Хранить `document/license` у каждой записи |

Источники: Shacknews (интервью CEO Tactical Adventures), Bell of Lost Souls (2020, 2026), solasta-game.com news/208, README foundryvtt/dnd5e, D&D Beyond SRD FAQ.

## 8. Структура контент-паков (чтобы SRD-ядро можно было отгрузить отдельно)

Требование владельца: ориентир — полный контент 2024 и BG3, но архитектура должна позволять в любой момент собрать **публичный релиз только из чистого контента**.

### 8.1. Паки

| Пак | Содержимое | Лицензия пака | В публичной сборке |
|---|---|---|---|
| `engine/` (код) | движок правил, без игрового контента | наша (MIT/Apache-2.0/GPL — решить отдельно) | да |
| `packs/core-srd521/` | данные, извлечённые из SRD 5.2.1 (классы, 12 подклассов, 9 видов, 4 предыстории, 17 feats, 339 заклинаний, предметы, 330 монстров, правила); EN-текст SRD и **наш** RU-перевод | **CC-BY-4.0** + обязательная атрибуция + пометка о модификации | да |
| `packs/original/` | всё наше: мир, сюжет, персонажи, свои подклассы/виды/монстры/предметы/заклинания, арт, тексты | наша (например, CC-BY-SA или проприетарная для арта) | да |
| `packs/open-thirdparty/` (опц.) | отобранный контент Black Flag SRD (CC-BY), A5e (CC-BY), Tome of Beasts (OGL 1.0a) и т.п. — каждая запись с `license` | по исходной лицензии (OGL требует включать текст OGL и не использовать PI) | да, если прошло ревью |
| `packs/extended-2024/` | **внутренний** пак механик из PHB 2024/DMG 2024/MM 2025 и дополнений вне SRD (подклассы, feats, заклинания, виды по `11_full_content_catalog.md`) — **без текстов WotC**, только структурированные параметры + наши краткие описания; имена с PI-риском заменены нейтральными | не публикуется | **нет** (по умолчанию); включение — только после юридического решения |
| `packs/homerules-bg3style/` | хоумрулы адаптации (высота ±2, поверхности, 2 Short Rest, припасы…) — наше | наша | да |

### 8.2. Правила для данных (обязательные поля)

Каждая запись данных (заклинание, особенность, монстр, предмет, feat, вид, предыстория, правило):

```yaml
id: spell.fireball
pack: core-srd521            # core-srd521 | original | open-thirdparty | extended-2024 | homerules-bg3style
source: SRD5.2.1             # SRD5.2.1 | XPHB | XDMG | XMM | FRHoF | EFA | original | BFRD | A5E | TOB ...
license: CC-BY-4.0           # CC-BY-4.0 | OGL-1.0a | proprietary-internal | project
srd_ref: "Spells → Fireball (p.?)"
name: { en: "Fireball", ru: "Огненный шар" }
name_pi_risk: false          # true, если имя содержит бренд/PI (Bigby's, Beholder, FR-названия)
text_origin: srd_verbatim    # srd_verbatim | srd_translated | own_words | none
```

### 8.3. Сборка и контроль

1. Конфиг сборки перечисляет разрешённые паки: `public = [engine, core-srd521, original, homerules-bg3style]`; `internal = public + [extended-2024]`.
2. **CI-проверки:** (а) в публичной сборке нет записей с `license: proprietary-internal` или `pack: extended-2024`; (б) нет `name_pi_risk: true`; (в) grep по стоп-листу имён (Beholder, Mind Flayer, Illithid, Githyanki, Displacer, Faerûn, Waterdeep, Baldur's Gate, Mystra, Bigby, Tasha, Mordenkainen, Melf, Strahd, Tiamat, Orcus, «Dungeons & Dragons», «D&D», Warcraft/Azeroth, Dragonmark/Eberron, Harper/Zhentarim…; полный список PI-эвристик — `11_full_content_catalog.md` §1 п.4); (г) зависимости: запись публичного пака не может ссылаться на запись `extended-2024` (например, feat из PHB как пререквизит).
3. **Автогенерация CREDITS/LICENSES** из полей `license` и `source` (атрибуция SRD 5.2.1, тексты OGL, CC-BY для сторонних).
4. **Механики не зависят от пака:** движок исполняет любую запись одинаково, поэтому «расширенный» контент можно в любой момент заменить оригинальными аналогами (`original/`) без изменений кода.
5. **Сейвы и мультиплеер:** сохранения/лобби хранят список паков; при отсутствии пака у клиента — несовместимость (как DLC). Режим битвы показывает, какие паки нужны для конфигурации отряда.

### 8.4. Порядок наполнения

`core-srd521` (готово к импорту из датасетов) → `homerules-bg3style` → `original` (свои подклассы взамен PHB, своя кампания) → `extended-2024` только для внутренних прототипов/плейтестов BG3-паритета.

## 9. Источники

- SRD 5.2.1 PDF и страница: https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf , https://www.dndbeyond.com/srd (FAQ, версии, исключения).
- Гайд конверсии 5.1 → 5.2.1: https://media.dndbeyond.com/compendium-images/srd/guide/converting-to-srd-5.2.1.pdf
- CC-BY-4.0 legalcode: https://creativecommons.org/licenses/by/4.0/legalcode
- Fan Content Policy WotC: https://company.wizards.com/en/legal/fancontentpolicy (только бесплатно, плашка «unofficial», без механик вне OGL/SRD без разрешения — не подходит для игры).
- Roll20 SRD FAQ: https://pages.roll20.net/dnd-srd
- Solasta II и SRD 5.2: https://www.solasta-game.com/news/208-solasta-ii-is-switching-to-the-2024-ruleset , https://rpgamer.com/2025/06/solasta-ii-switching-to-2024-dungeons-dragons-ruleset/
- Solasta и SRD 5.1: https://www.shacknews.com/article/121042/solasta-crown-of-the-magister-devs-discuss-crafting-a-new-dd-adventure , https://www.belloflostsouls.net/2020/12/dd-solasta-crown-of-the-magisters-major-winter-update.html
- Foundry dnd5e README (лицензии): https://github.com/foundryvtt/dnd5e
- Open5e documents/licenses: https://api.open5e.com/v2/documents/
- 5e-bits: https://github.com/5e-bits/5e-srd-api (issue #1592 о расхождениях 2024-данных с PDF).
