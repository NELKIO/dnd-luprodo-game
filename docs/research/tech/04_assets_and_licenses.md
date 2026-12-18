# 04. Ассеты и лицензии

> Подготовлено 2026-12-18. Доступность страниц (HTTP 200) и лицензии проверены в этот день.
> Где написано «проверено на странице», лицензия прочитана прямо со страницы пака.
> **Перед загрузкой в репозиторий каждый пак заносим в `assets/LICENSES.md` (см. §9).**

## 0. Лицензионная политика проекта (предложение)

Проект open-source, ассеты лежат в публичном репозитории. Поэтому лицензия должна разрешать **распространение сырых файлов**.

| Лицензия | Можно? | Условия |
|---|---|---|
| **CC0 / Public Domain** | Да, предпочтительно | Ничего. Атрибуцию всё равно ведём для порядка |
| **CC-BY 3.0 / 4.0** | Да | Указать автора в `CREDITS.md` и в титрах игры |
| **OFL 1.1** (шрифты) | Да | Не продавать шрифт отдельно; при модификации переименовать |
| **CC-BY-SA 3.0/4.0, GPL** (арт) | Осторожно | Производные ассеты наследуют SA. Допустимо для отдельных файлов, но лучше избегать, чтобы не «заражать» весь арт-пакет |
| **CC-BY-NC, «free for non-commercial»** | **Нет** | Несовместимо с open-source (запрещает коммерческое использование форками) |
| **Mixamo** (Adobe) | **Нет** | Бесплатно для игр, но **сырые файлы распространять нельзя**, а в открытом репозитории они будут лежать именно сырыми ([разбор](https://forum.freegamedev.net/viewtopic.php?f=82&t=4235), [вопрос на форуме Adobe](https://community.adobe.com/questions-617/can-i-use-mixamo-in-open-source-game-448304), [Adobe FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html)). Замена: Quaternius UAL, KayKit Animations, Mesh2Motion (CC0) |
| **Sonniss #GameAudioGDC** | **Нет** (в репо) | Роялти-фри для игр, но перезаливать сами звуки запрещено ([страница](https://gdc.sonniss.com/), лицензия v2.0 от 27.08.2026) |
| **Unity/Unreal Asset Store, Fab** | **Нет** | Лицензии магазинов запрещают распространение исходников |
| ИИ-генерированное (наше) | Да | Публикуем как CC0 или CC-BY (в ряде юрисдикций авторское право на чисто ИИ-вывод не возникает). Помечаем в манифесте `ai_generated: true` и указываем модель, ради Steam-раскрытия |
| Meshy (free) / Tripo (free) | Meshy free — с атрибуцией; **Tripo free — некоммерческая** | Только платные тарифы дают нормальные права ([сравнение](https://threejsresources.com/compare/meshy-vs-tripo)) |

## 1. 3D-персонажи (с ригом и анимациями)

| Пак | Автор | Лицензия | Что внутри | Ссылка |
|---|---|---|---|---|
| **KayKit Character Pack: Adventurers** | Kay Lousberg | CC0 (проверено на странице) | 4 героя (Knight, Mage, Barbarian, Rogue) + 2 в EXTRA, полностью ригнуты, **75 анимаций**, 25+ аксессуаров (мечи, щиты, топоры, арбалет, посох, жезл); 1 градиентный атлас 1024²; FBX/glTF | https://kaylousberg.itch.io/kaykit-adventurers · GitHub: https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 |
| **KayKit Skeletons** | Kay Lousberg | CC0 (проверено) | Скелеты-воины/маги/лучники, совместимы с KayKit Character Animations | https://kaylousberg.itch.io/kaykit-skeletons |
| **Quaternius Universal Base Characters** | Quaternius | CC0 (проверено) | 26 моделей, разные тела и цвета кожи, сотни комбинаций; совместимы с UAL | https://quaternius.com/packs/universalbasecharacters.html |
| **Quaternius Modular Character Outfits – Fantasy** | Quaternius | CC0 (проверено) | 74 модели одежды и брони для Universal Base Characters | https://quaternius.com/packs/modularcharacteroutfitsfantasy.html |
| **Quaternius Ultimate Monsters** | Quaternius | CC0 (проверено) | 50 анимированных монстров (орк, демон, слаймы и др.) | https://quaternius.com/packs/ultimatemonsters.html |
| Quaternius RPG Character Pack | Quaternius | CC0 (проверено) | 6 анимированных RPG-персонажей (старый, но рабочий) | https://quaternius.com/packs/rpgcharacters.html |
| Kenney Animated Characters (Protagonists и др.) | Kenney | CC0 | 10 анимированных персонажей (v1.2 от 30.11.2026) | https://kenney.nl/assets (поиск «Animated Characters») |
| Аниме-персонажи VRM | VRoid Studio (pixiv) | Модели, созданные пользователем, можно использовать коммерчески; базовые ассеты pixiv **не CC0** | GUI-редактор аниме-аватаров, экспорт VRM 0.x/1.0; загрузка в Three.js через `@pixiv/three-vrm` (MIT) | https://vroid.com/en/studio |

## 2. Анимации

| Библиотека | Лицензия | Что внутри | Ссылка |
|---|---|---|---|
| **Quaternius Universal Animation Library 1** | CC0 | 120+ анимаций (в бесплатной Standard-версии 45): локомоция в 8 направлениях, бег, спринт, плавание, смерти, сидение; есть варианты с root motion и без; совместим с Mixamo-ригом; FBX/GLB/Blend | https://quaternius.com/packs/universalanimationlibrary.html · https://quaternius.itch.io/universal-animation-library |
| **Quaternius Universal Animation Library 2** (январь 2026) | CC0 | 130+ анимаций: **комбо в ближнем бою и с оружием**, паркур, фермерство, зомби и др. | https://quaternius.com/packs/universalanimationlibrary2.html · https://opengameart.org/content/universal-animation-library-2 |
| **KayKit Character Animations** | CC0 (проверено) | Гуманоидные анимации для всех персонажей KayKit (name-your-price) | https://kaylousberg.itch.io/kaykit-character-animations |
| **Mesh2Motion** | Код MIT, анимации и риги **CC0** | Браузерный **авторигинг** (гуманоиды, а также лиса, лошадь, птица, дракон, паук, рыба, змея); 170+ CC0-анимаций; Update 14 (19.11.2026): пропсы, weight painting, импорт Mixamo-совместимых анимаций; можно запустить локально через Vite/Docker | https://mesh2motion.org/ |
| Просмотрщик Quaternius | — | Превью всех анимаций UAL 1+2 | https://quaternius.com/animviewer.html |

## 3. Окружение: подземелья, города, природа, пропсы

| Пак | Лицензия | Что внутри | Ссылка |
|---|---|---|---|
| **KayKit Dungeon Remastered** | CC0 (проверено) | 200+ пропсов подземелья: стены, полы, лестницы, двери, сундуки, бочки, ловушки, знамёна | https://kaylousberg.itch.io/kaykit-dungeon-remastered |
| KayKit Medieval Hexagon | CC0 (проверено) | Гекс-тайлы, здания, природа (под гекс-арены режима битвы) | https://kaylousberg.itch.io/kaykit-medieval-hexagon |
| KayKit Forest | CC0 (проверено) | Деревья, камни, модульный террейн | https://kaylousberg.itch.io/kaykit-forest |
| **Quaternius Medieval Village MegaKit** | CC0 | 300+ модульных элементов на сетке (Standard бесплатно — 176): стены с интерьером и экстерьером, крыши, лестницы | https://quaternius.com/packs/medievalvillagemegakit.html · https://quaternius.itch.io/medieval-village-megakit |
| **Quaternius Fantasy Props MegaKit** | CC0 (проверено) | 211 стилизованных средневековых пропсов | https://quaternius.com/packs/fantasypropsmegakit.html |
| Quaternius Ultimate Modular Ruins | CC0 (проверено) | 90 элементов руин и подземелий | https://quaternius.com/packs/ultimatemodularruins.html |
| Kenney Fantasy Town Kit | CC0 | 160 элементов средневекового города | https://kenney.nl/assets/fantasy-town-kit |
| Kenney Castle Kit | CC0 | 75 элементов замка | https://kenney.nl/assets/castle-kit |
| Kenney Graveyard Kit | CC0 | 90 элементов (кладбище, склепы) | https://kenney.nl/assets/graveyard-kit |
| Kenney Nature Kit | CC0 | 330 элементов природы | https://kenney.nl/assets/nature-kit |
| Kenney Modular Dungeon Kit | CC0 | 40 модулей подземелья | https://kenney.nl/assets/modular-dungeon-kit |
| Kenney Mini Dungeon (v2.0, февраль 2026) | CC0 | 30 элементов, с анимацией | https://kenney.nl/assets/mini-dungeon |
| Kenney Retro Fantasy Kit | CC0 | 100 элементов | https://kenney.nl/assets/retro-fantasy-kit |
| Kenney Isometric Miniature Dungeon | CC0 | 70 изометрических элементов | https://kenney.nl/assets/isometric-miniature-dungeon |
| **Poly Pizza** | CC0 **или** CC-BY по каждой модели (фильтр по лицензии) | ~10 700 low-poly моделей, есть API | https://poly.pizza/ |

## 4. Текстуры, материалы, HDRI

| Источник | Лицензия | Что внутри | Ссылка |
|---|---|---|---|
| **Poly Haven** | CC0 | ~1000 HDRI, ~870 текстур, ~520 моделей (октябрь 2026), открытый API | https://polyhaven.com/license |
| **ambientCG** | CC0 | 2000+ PBR-материалов, декали, атласы | https://docs.ambientcg.com/license/ |
| Kenney Retro Textures Fantasy (ноябрь 2026) | CC0 | 115 текстур в стиле PS1 (для HD-2D/ретро) | https://kenney.nl/assets/retro-textures-fantasy |
| Kenney Particle Pack | CC0 | 80 текстур частиц 512² (огонь, дым, искры, магия) | https://kenney.nl/assets/particle-pack |

## 5. 2D: спрайты и тайлы (для изо/top-down/HD-2D)

| Пак | Лицензия | Что внутри | Ссылка |
|---|---|---|---|
| **0x72 DungeonTileset II** | Ассеты CC0, код MIT (проверено) | Пиксельные тайлы подземелья 16×16, герои, монстры | https://0x72.itch.io/dungeontileset-ii |
| Kenney Roguelike/RPG Pack | CC0 | 1700 тайлов 16×16 | https://kenney.nl/assets/roguelike-rpg-pack |
| Kenney Tiny Dungeon | CC0 | 130 тайлов 16×16 | https://kenney.nl/assets/tiny-dungeon |
| Flare: Isometric Hero and Heroine | CC-BY 3.0 (именно эти файлы); остальной арт Flare в основном **CC-BY-SA 3.0** | 8 направлений × 32 кадра, **.blend-исходники + Python-скрипт рендера** (полезен как референс пайплайна pre-render) | https://opengameart.org/content/isometric-hero-and-heroine · https://github.com/flareteam/flare-game |
| Universal LPC Spritesheet Generator | CC-BY-SA 3.0 / GPL 3 / OGA-BY (смешанно, атрибуция всех авторов) | Генератор top-down персонажей с экипировкой | https://liberatedpixelcup.github.io/Universal-LPC-Spritesheet-Character-Generator/ |

## 6. UI, иконки, курсоры

| Пак | Лицензия | Что внутри | Ссылка |
|---|---|---|---|
| **Kenney Fantasy UI Borders** | CC0 | 140 элементов: рамки, панели, 9-slice (PNG + SVG) | https://kenney.nl/assets/fantasy-ui-borders |
| **Kenney UI Pack: Adventure** | CC0 | 130 элементов: дерево, пергамент, металл, баннеры, полосы, рамки миникарты | https://kenney.nl/assets/ui-pack-adventure |
| Kenney UI Pack: RPG Expansion | CC0 | 85 элементов: панели, полосы, кнопки, курсоры | https://kenney.nl/assets/ui-pack-rpg-expansion |
| Kenney Cursor Pack | CC0 | 180 курсоров | https://kenney.nl/assets/cursor-pack |
| Kenney Input Prompts | CC0 | 1500 иконок клавиш и геймпадов (Xbox/PS/Switch/**Steam Deck**) | https://kenney.nl/assets/input-prompts |
| Kenney Board Game Icons | CC0 | 250 иконок (кубики, токены) | https://kenney.nl/assets/board-game-icons |
| **game-icons.net** | **CC-BY 3.0** (атрибуция автора каждой иконки) | ~4100+ SVG-иконок: оружие, заклинания, зелья, состояния, существа. Основные авторы — Lorc, Delapouite | https://game-icons.net/ · https://github.com/game-icons/icons |

## 7. Шрифты (с кириллицей!)

| Шрифт | Лицензия | Назначение | Ссылка |
|---|---|---|---|
| **Cormorant / Cormorant Garamond** | OFL | Заголовки, «благородный» фэнтези-стиль; кириллица + расширенная | https://fonts.google.com/specimen/Cormorant |
| **Alegreya / Alegreya Sans** | OFL | Основной текст диалогов и описаний; кириллица | https://fonts.google.com/specimen/Alegreya |
| Kurale | OFL | Мягкий книжный текст; кириллица | https://fonts.google.com/specimen/Kurale |
| Ruslan Display | OFL | Декоративные заголовки в стиле древнерусского устава (проверить нужные глифы) | https://fonts.google.com/specimen/Ruslan+Display |
| EB Garamond, Old Standard TT, Forum, Philosopher, Yeseva One | OFL | Альтернативы с кириллицей (Google Fonts) | https://fonts.google.com/ |
| **monogram** | CC0 (проверено) | Пиксельный моноширинный (для HD-2D); набор кириллицы проверить | https://datagoblin.itch.io/monogram |
| **Silver** | CC-BY 4.0 (проверено) | Пиксельный, Latin/**Cyrillic**/CJK/руны | https://poppyworks.itch.io/silver |

Самохостинг: скачивать woff2 с нужными подмножествами (`latin`, `cyrillic`) через google-webfonts-helper (https://gwfh.mranftl.com/), без запросов к Google CDN в рантайме.

## 8. Аудио

| Источник | Лицензия | Что внутри | Ссылка |
|---|---|---|---|
| **Kenney RPG Audio** | CC0 | 50 звуков: шаги, оружие, монеты, двери, книги | https://kenney.nl/assets/rpg-audio |
| Kenney Interface Sounds | CC0 | 100 UI-звуков (клики, подтверждения) | https://kenney.nl/assets/interface-sounds |
| Kenney Impact Sounds | CC0 | 130 ударов и столкновений | https://kenney.nl/assets/impact-sounds |
| **OpenGameArt: CC0 Fantasy Music & Sounds** | CC0 | Курированная коллекция фэнтези-RPG-музыки (Battle Theme, Town Theme, Boss Battle, Old Tower Inn, Cave Theme…) | https://opengameart.org/content/cc0-fantasy-music-sounds |
| OpenGameArt: CC0 Cinematic Music | CC0 | Драматическая и кинематографичная музыка (Victory Theme, Boss Encounter, Epic Endgame) | https://opengameart.org/content/cc0-cinematic-music |
| **Kevin MacLeod / incompetech** | CC-BY 4.0 (проверено) | Тысячи треков, есть фэнтези и оркестр | https://incompetech.com/music/royalty-free/ |
| **Scott Buckley** | CC-BY 4.0 (проверено) | Кинематографичная и оркестровая музыка высокого качества | https://www.scottbuckley.com.au/library/ |
| Freesound | **по файлу**: CC0 / CC-BY / CC-BY-NC — фильтровать только CC0 и CC-BY | Огромная база звуков | https://freesound.org/ |
| sfxr.me / jsfxr | Сгенерированные звуки — наши (CC0) | Генератор ретро-SFX; `jsfxr` 1.4.1 есть в npm, генерацию можно встроить в пайплайн | https://sfxr.me/ |
| Bfxr / ChipTone | наши | Генераторы SFX | https://www.bfxr.net/ · https://sfbgames.itch.io/chiptone |
| Sonniss GDC 2026 (7,47 ГБ) | Роялти-фри, но **без права перезаливки** | Высококачественные звуки; **не класть в публичный репо** | https://gdc.sonniss.com/ |

Генеративная музыка (Suno, Udio и т.п.): права зависят от тарифа, плюс требуется раскрытие в Steam. Для открытого репо безопаснее CC0/CC-BY-треки, оркестровка в MuseScore или LMMS (агент может писать MusicXML/MIDI кодом) или явно лицензированный ИИ-вывод.

## 9. Учёт лицензий в репозитории (как сделать правильно с первого дня)

1. **Манифест на каждый пак:** `assets/vendor/<pack>/SOURCE.yaml`
   ```yaml
   name: KayKit Character Pack Adventures
   author: Kay Lousberg
   url: https://kaylousberg.itch.io/kaykit-adventurers
   license: CC0-1.0
   version: "1.0"
   downloaded: 2026-12-18
   modified: false
   ```
2. **SPDX/REUSE:** инструмент `reuse` (brew `reuse` 6.3.0, https://reuse.software/) проверяет, что у каждого файла есть лицензия (`REUSE.toml` с glob-правилами для папок паков). Агент запускает `reuse lint` в CI.
3. **`CREDITS.md` генерируется** скриптом из манифестов. Он же формирует экран титров в игре. Для CC-BY это обязательно.
4. **ИИ-ассеты:** `assets/generated/<id>.yaml` с промптом, моделью, сидом, датой и `ai_generated: true`. Нужно для воспроизводимости и для формы раскрытия в Steam.
5. **Запрещённые источники** (Mixamo, Sonniss, Fab/Asset Store, NC) — в `.gitignore`-подобный denylist плюс проверка в CI по `SOURCE.yaml`.

## 10. Генеративные 3D-сервисы (справочно)

| Сервис | Версия (ноябрь–декабрь 2026) | Риг | Лицензия вывода | Для нас |
|---|---|---|---|---|
| Tripo | 3.1 / H3.1 / P2.0 (квады) | Авторигинг, включая не-гуманоидов (с февраля 2026) | Free — некоммерческая; Pro (~$20/мес) — коммерческая | Лучший для пропсов и монстров по слепым тестам; есть API (~$0.10–0.20 за модель) |
| Meshy | 7.1 / 7.5 | Бипеды (и квадропеды по ряду источников), 600+ пресетов движений | Free — коммерция с атрибуцией | Хорош для текстурирования |
| Hunyuan3D | открытые веса 2.1, закрытая 3.6 | Авторигинг в API | Tencent Community License: **не действует в ЕС, Великобритании и Южной Корее** | С осторожностью |
| TRELLIS.2 (Microsoft) | — | нет | MIT | Нужна NVIDIA ≥24 ГБ; на M1 **не запустить** |

Источники: https://app.cinevva.com/guides/ai-asset-generators-games · https://threejsresources.com/compare/meshy-vs-tripo · https://github.com/microsoft/TRELLIS.2 · https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1

**Рекомендация:** персонажей и анимации брать из CC0-паков. Text-to-3D использовать точечно: уникальные боссы, ключевые пропсы для сюжета, а финальную стилизацию (ретопология через decimate, перекраска в атлас-палитру, toon-материал) делать Blender-скриптом.
