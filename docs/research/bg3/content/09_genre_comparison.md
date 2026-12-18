# 09. Краткое сравнение с жанром: DOS2, Pathfinder (Kingmaker/WotR), Solasta, Pillars of Eternity

> Цель — понять, **где BG3 на карте жанра**, что соседи делали лучше/хуже, и особенно — как **Solasta легально
> использовала SRD** (это наш правовой путь: SRD 5.2 под CC-BY-4.0).

---

## 1. Сводная таблица

| | **BG3** (2023) | **Divinity: Original Sin 2** (2017) | **Pathfinder: WotR** (2021) | **Solasta** (2021) / **Solasta II** (EA 2026) | **Pillars of Eternity 1/2** (2015/2018) |
|---|---|---|---|---|---|
| Студия | Larian (~450) | Larian (~150) | Owlcat | Tactical Adventures (малая, краудфандинг) | Obsidian |
| Правила | D&D 5e (полная лицензия + Forgotten Realms), хоумрулы | своя система (физ./маг. броня, стихии) | Pathfinder 1e (очень сложная) | **SRD 5.1** (лицензия WotC только на SRD) → Solasta II — **SRD 5.2 (2024)** | своя система |
| Бой | пошаговый | пошаговый | RTwP **+ переключаемый** пошаговый | пошаговый, верный 5e | RTwP; пошаговый добавлен в Deadfire позже (2019), в PoE1 — бета 2025 |
| Партия | 4; 10 компаньонов + наёмники; origin | 4; 6 origin-персонажей | 6; много компаньонов | 4 **своих** героя, без сюжетных компаньонов | 6 (PoE1) / 5 (PoE2) |
| Кооп | 4 + сплит-скрин | 4 + сплит-скрин; **GM-режим**; **Арена PvP** | нет | кооп добавлен позже | нет |
| Подача | кинематографичные диалоги, 100% озвучка + мокап | изометрия, озвучено почти всё | текст + частичная озвучка | озвучено, но слабая режиссура/лица | много текста, частичная озвучка |
| Уникальная фишка | реактивность, кинематография | стихийные поверхности, теги, origin | мифические пути, крестовый поход | верность 5e, вертикаль/полёт, свет/тьма, **Dungeon Maker** | глубокий лор, крепость, корабль (Deadfire) |
| Продажи | 20+ млн | ~7,5 млн (оценка: BG3 «почти вдвое больше») | 1+ млн | нет точных публичных данных | Deadfire — «относительно низкие» |
| Слабое место | Акт 3, инвентарь, поздний баланс | **Акт 4 (Аркс) скомкан** | длина, крестовый поход, баги на старте | сюжет/диалоги/лица, «рельсы» | продажи сиквела, RTwP оттолкнул часть аудитории |

---

## 2. Divinity: Original Sin 2 — «черновик» BG3

Что BG3 унаследовал:
- **Origin-персонажи** (6 играбельных героев со своими квестами и уникальными тегами) → origin в BG3.
- **Теги** (Благородный, Учёный, Солдат, Шут, Варвар, Мистик, Изгой + раса + origin) открывают реплики; теги
  компаньонов тоже учитываются → теги раса/класс/фон/божество в BG3.
- **Принцип n+1** («игрок убьёт всех») введён ещё в Original Sin.
- **Стихийные поверхности, «бочкомантия», талант разговора с животными** (Pet Pal → Speak with Animals).
- **Кооп с «соревновательным» элементом** (у origin-игроков могут быть противоречащие цели).

Что было и исчезло в BG3:
- **Режим Мастера (GM mode)** — 5 игроков, один ведёт игру как настольный Мастер (не на консолях).
- **Режим Арены** — PvP до 4 игроков (Deathmatch, «Убей короля»), 16 готовых персонажей (Definitive Edition).
- **Пользовательские кампании** в редакторе — по словам Vincke, «не получили тяги, это слишком много работы».

Слабости, которые повторились в BG3:
- **Последний акт (город Аркс) — самый слабый**: «великолепно до Аркса, потом обрыв», «нет ясного пути»,
  «Аркс должен был быть 3-м актом, а остров — коротким финалом». Тот же паттерн, что и Акт 3 BG3 — системная
  проблема «финального города» у Larian.

💡 Для нашего проекта: (1) **режим битв** = наследник Арены DOS2 (BG3 эту нишу оставил пустой);
(2) GM-режим — долгосрочная open-source-фича для сообщества; (3) «финальный город» — главный риск жанра:
его объём режем первым.

---

## 3. Pathfinder: Kingmaker / Wrath of the Righteous (Owlcat)

- **Максимальная верность сложной системе** (PF1e): сотни классов/архетипов/фитов — рай для билдостроителей,
  стена для новичков.
- **Мифические пути** (9 + секретные) меняют всю игру — сильная идея «второй оси прогрессии», но неравномерная
  реализация (часть путей «слабые», PC Gamer).
- **Крестовый поход** (стратегический слой) — общий консенсус: «быстро становится рутиной», «мелкий»,
  «плохо объяснён». Kingmaker: **управление королевством с таймерами** — сильно критиковали; Owlcat так и не
  убрали таймеры (только «Непобедимое королевство», автоуправление и моды «заморозки времени»).
- **Пошаговый режим** в Kingmaker появился **из мода** (Owlcat публично поблагодарили моддера) и стал
  официальным в Definitive Edition; в WotR — переключение RTwP ↔ пошаговый **в любой момент**.
- **Гранулярная сложность**: от «сюжетного» до «нечестного», плюс десятки отдельных переключателей.
- Длина 80–120+ ч; лишь ~11% владельцев в Steam прошли WotR (по данным блог-обзора) — длина и крестовый поход.
- Тяжёлые баги на старте; долгое исправление патчами и «Enhanced Edition».

💡 Для нашего проекта: (1) **вторая ось прогрессии** (у нас — ранг в академии/«пробуждение» манхва-героя)
может быть мощной, если каждая ветка равноценна; (2) **никаких стратегических мини-игр «для галочки»** и
глобальных таймеров; (3) моды как R&D: лучшие моды сообщества — кандидаты в официальные фичи (open-source
делает это естественным).

---

## 4. Solasta: Crown of the Magister → Solasta II

### Как Solasta использовала SRD легально
- Tactical Adventures получили от WotC **лицензию на SRD 5.1** — «не полную лицензию D&D: мы можем использовать
  только то, что есть в SRD 5.1» (цитата разработчиков). Без Forgotten Realms, без персонажей и монстров вне SRD.
- В SRD по **одному подклассу на класс** (Берсерк, Знания, Жизнь, Земля, Чемпион, Открытая ладонь, Преданность,
  Охотник, Вор, Драконья кровь, Исчадие, Воплощение) → остальные подклассы, фоны, фиты, расы
  **придуманы студией** (в сумме ~42 подкласса к концу поддержки, включая DLC и «комьюнити»-подклассы).
- Мир, сюжет, персонажи, бестиарий за пределами SRD — **свои** (мир Solasta).
- Отсутствие части классов в базовой игре (монах, бард, колдун и др.) было **решением студии**, а не ограничением
  лицензии; позже добавлены DLC/обновлениями (DLC Inner Strength: колдун, бард, монах). Изобретателя (Artificer)
  нет в SRD — недоступен в принципе.
- После перехода SRD 5.1 под Creative Commons (2023) ограничение «спецлицензии» стало неактуальным.
- **Solasta II** (EA с 12.03.2026, Unreal Engine 5) в 06.2025 **перешла на SRD 5.2** (правила 2024: мастерство
  оружия, упрощённые классы); студия подчёркивает: «мы используем не правила D&D как бренд, а SRD, который WotC
  предоставляет всем создателям». В EA — часть Акта I, кап 4-го уровня, ~10–15 ч; гекс-карта мира с правилами
  путешествий; кооп, классы, крафт — в планах EA.

### Сильные стороны
- **Самая верная реализация 5e** («вернее, чем BG3» — мнение части игроков).
- **Вертикаль и полёт**, **свет и тьма** (тёмное зрение, источники света реально влияют на бой и обзор).
- **Dungeon Maker**: встроенный редактор подземелий из готовых комнат, обмен простым .json-файлом, позже —
  полноценные пользовательские кампании (Steam Workshop, mod.io, Nexus).
- Партия из 4 **собственных** героев — ближе к настольной игре.

### Чего не хватало (критика)
- **Сюжет, диалоги, лица**: «диалоги ужасны», «рельсы», «зловещая долина» в крупных планах; «как Мастер, который
  тщательно готовит бои, но импровизирует сюжет вокруг макгаффина».
- **Личности героев игнорируются**: выбранные при создании фон и черты почти не влияют на социальные сцены;
  бантер распределяется «по порядку в партии».
- Скромный продакшн, пустые города, ограниченный редактор внешности.

💡 Для нашего проекта: Solasta — **ближайший правовой и механический аналог** нам (SRD 5.2, малая команда).
Берём: правовую модель (только SRD + свой контент, атрибуция CC-BY-4.0, без бренда «D&D»), свет/тьму и
вертикаль, простой редактор приключений. Избегаем её главной ошибки: **сюжет и персонажи — наш главный
дифференциатор** (столп 4 VISION — манхва-кампания), а реактивность личности героя должна быть реальной.

---

## 5. Pillars of Eternity 1 & 2: Deadfire (Obsidian)

- Kickstarter-возрождение игр на Infinity Engine (BG1/BG2): **RTwP**, много текста и лора, частичная озвучка.
- Крепость (PoE1), корабль и морские бои-«текстовые» (Deadfire), фракции архипелага.
- **Deadfire продалась «относительно слабо»** при хороших оценках; Josh Sawyer: «если делать ещё одну Pillars
  в этом стиле, придётся пересмотреть весь формат». Позже уточнил, что RTwP на продажи не повлиял.
- Пошаговый режим добавлен в Deadfire через 8 месяцев после релиза (бета 4.1, 01.2019); Sawyer: «всегда
  предпочитал пошаговый», «рад, что пошаговость побеждает»; без краудфандинга сделал бы Deadfire пошаговой.
  В 2025 открылась бета пошагового режима и для PoE1 (с переключением в настройках).
- Obsidian готовы делать PoE3 только с бюджетом уровня BG3.

💡 Для нашего проекта: (1) **пошаговость — правильный выбор** (рынок это подтвердил: BG3 vs Deadfire); (2) много
текста без подачи (портреты, камеры, анимации) не продаётся сегодня — нужна «кинематографичность лайт»
(портреты-эмоции в стиле манхвы, панели, камера диалога) вместо стен текста; (3) «крепость/база» — хороший
gold-sink и хаб (у нас — родовое поместье/общежитие).

---

## 6. Что SRD 5.2 даёт и чего не даёт по сравнению с BG3

| Категория | BG3 (полная лицензия D&D) | SRD 5.2 (CC-BY-4.0, апрель 2025) | Следствие для нас |
|---|---|---|---|
| Классы | 12 | 12 | ✅ паритет |
| Подклассы | 46 → 58 | **1 на класс** (12) | ⚠️ нужны свои подклассы (как Solasta), баланс — на нас |
| Виды/расы | 11 (+31 подраса) | 9 | ⚠️ свои виды под мир манхвы |
| Предыстории | 11 + Haunted One | **4** | ⚠️ свои предыстории (Дворянин дома X, Стипендиат и т.п.) |
| Черты (feats) | много | 17 (включая 4 боевых стиля) | ⚠️ дописывать |
| Заклинания | сотни, но только до 6-го круга (из-за капа 12) | 339 (все круги 0–9) | ✅ с запасом |
| Существа | весь бестиарий FR, включая иллитидов, гитьянки, бехолдеров | 330 существ, **без** «фирменных» монстров WotC | ⚠️ «звёздные» враги — свои |
| Маг. предметы | много | 258 | ✅ |
| Сеттинг, персонажи, имена | Forgotten Realms | **нет** | ✅ всё своё — это и так наш план |
| Бренд | «Dungeons & Dragons» | **товарные знаки не лицензируются**; допустимо «совместимо с 5E» | ⚠️ не использовать «D&D» в названии/брендинге |

---

## 7. Итог: что мы комбинируем

| Берём у | Что |
|---|---|
| **BG3** | реактивность через теги, n+1, origin, лагерь-хаб, модульные финалы, реестр союзников, кооп-ходы, Custom/Honour |
| **DOS2** | Арена PvP (→ режим битв), GM-режим (позже), теги компаньонов в диалогах |
| **Pathfinder** | гранулярная сложность, переключаемые режимы, вторая ось прогрессии (осторожно) |
| **Solasta** | правовая модель SRD, свет/тьма, вертикаль, простой редактор приключений |
| **Pillars** | урок: пошаговый бой и «подача» важнее объёма текста; база-крепость как хаб |

---

## Источники
- Kickstarter — Solasta получила лицензию SRD 5.1: https://www.kickstarter.com/projects/tacticaladventures/solasta-crown-of-the-magister/posts/2630193
- Beamdog Forums — цитата разработчиков Solasta о границах SRD: https://forums.beamdog.com/discussion/76023/solasta-crown-of-the-magister-d-d-5e-ogl-crpg/p5
- Steam — пределы лицензии SRD в Solasta: https://steamcommunity.com/app/1096530/discussions/0/3008927444642329611/
- Fextralife — подклассы Solasta: https://solastacrownofthemagister.wiki.fextralife.com/Subclasses
- RPG Site — DLC Inner Strength: https://www.rpgsite.net/news/13420-solasta-crown-of-the-magister-inner-strength-dlc-adds-warlock-bard-monk-classes-on-november-14
- Bell of Lost Souls — Solasta на SRD vs BG3 на полной лицензии: https://www.belloflostsouls.net/2024/05/dd-solasta-crown-of-the-magister-goes-tabletop-with-new-5e-campaign-rulebook.html
- Steam — негативные отзывы Solasta: https://steamcommunity.com/app/1096530/negativereviews/?l=english&browsefilter=toprated
- Metacritic — отзывы Solasta: https://www.metacritic.com/game/solasta-crown-of-the-magister/user-reviews/
- Wikipedia — Solasta: Crown of the Magister: https://en.wikipedia.org/wiki/Solasta:_Crown_of_the_Magister
- Kickstarter — Dungeon Maker: https://www.kickstarter.com/projects/tacticaladventures/solasta-crown-of-the-magister/posts/3115901
- RPGamer — Solasta II переходит на правила 2024: https://rpgamer.com/2025/06/solasta-ii-switching-to-2024-dungeons-dragons-ruleset/
- Steam — Solasta II: https://store.steampowered.com/app/2975950/Solasta_II/ ; новости: https://store.steampowered.com/news/app/2975950/view/505078875556940423
- Wikipedia — Solasta II: https://en.wikipedia.org/wiki/Solasta_II
- SRD 5.2 (официальный PDF, CC-BY-4.0): https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.pdf
- Roll20 — D&D SRD 5.2: https://pages.roll20.net/dnd-srd
- dd2024.fr — состав SRD 5.2.1: https://dd2024.fr/about-the-srd
- GitHub (Tackgnol/constancia) — атрибуция и товарные знаки SRD 5.2: https://github.com/Tackgnol/constancia/issues/21
- RPG Site / PC Gamer / TheSixthAxis / Game Rant — обзоры WotR: https://www.rpgsite.net/review/11864-pathfinder-wrath-of-the-righteous-review ; https://www.pcgamer.com/pathfinder-wrath-of-the-righteous-review/ ; https://www.thesixthaxis.com/2022/11/01/pathfinder-wrath-of-the-righteous-review/ ; https://gamerant.com/pathfinder-wrath-of-the-righteous-review/
- ENWorld — WotR 1 млн копий: https://www.enworld.org/threads/paizo-news-pathfinder-wrath-of-the-righteous-hits-one-million-copies-sold.694658/page-4
- Kickstarter (Owlcat) — пошаговый режим Kingmaker из мода: https://www.kickstarter.com/projects/owlcatgames/pathfinder-wrath-of-the-righteous/posts/2862275
- RPG Site — пошаговый режим WotR: https://www.rpgsite.net/news/9453-pathfinder-wrath-of-the-righteous-will-include-a-turn-based-combat-mode
- Steam / GOG — таймеры Kingmaker: https://steamcommunity.com/app/640820/discussions/0/1730963192548458565 ; https://www.gog.com/forum/pathfinder_kingmaker/spoilers_ongoing_feedback_for_developers/post4
- Блог-обзор WotR (11% прошли): https://cameronmoviesandtv.wordpress.com/2025/04/26/pathfinder-wrath-of-the-righteous-a-compelling-and-great-game-with-one-bad-game-mechanic/
- Steam — DOS2: Аркс/Акт 4: https://steamcommunity.com/app/435150/discussions/0/3807281160977238688/ ; https://steamcommunity.com/app/435150/discussions/0/1495615865210465738/
- Fextralife — теги DOS2: https://divinityoriginalsin2.wiki.fextralife.com/Tags
- Co-Optimus — DOS2 co-op/GM: https://www.co-optimus.com/article/15250/divinity-original-sin-ii-co-op-faq.html
- PlayStation LifeStyle — Арена DOS2 DE: https://www.playstationlifestyle.net/2018/08/01/divinity-original-sin-2-definitive-edition-arena-mode
- GameSpot (через exputer) — продажи BG3 vs DOS2: https://exputer.com/news/games/baldurs-gate-3-sold-15-million-copies/
- PC Gamer — пошаговый режим Deadfire: https://www.pcgamer.com/pillars-of-eternity-2-deadfire-is-getting-turn-based-combat-later-this-week/
- GamingBolt — продажи Deadfire «относительно низкие»: https://gamingbolt.com/pillars-of-eternity-2-deadfire-sales-relatively-low-sequel-would-have-to-re-examine-entire-format
- Yahoo/PC Gamer — Sawyer о пошаговости и Larian: https://tech.yahoo.com/gaming/articles/despite-always-preferring-turn-based-175020370.html
- Obsidian — бета пошагового режима PoE1: https://eternity.obsidian.net/news/eternity/public-beta-for-turn-based-mode
- FandomWire — PoE3 только с бюджетом BG3: https://fandomwire.com/obsidians-studio-director-pillars-of-eternity-3/
- PC Gamer — Vincke: пользовательские кампании DOS2 не взлетели: https://www.pcgamer.com/games/baldurs-gate/it-only-took-two-days-for-someone-to-unlock-a-developer-mode-in-baldur-s-gate-3-s-mod-toolset-opening-up-the-possibility-of-custom-levels-and-campaigns/
