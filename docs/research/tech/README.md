# Технический ресерч: движок, мультиплеер, визуальный стиль, ассеты, инструменты

> Дата: 2026-12-18. Версии и факты проверены через веб-поиск, `npm view` и `brew info` в этот день.
> Контекст: `docs/VISION.md` (open-source мультиплеерная партийная CRPG по D&D 2024, тактика в духе BG3,
> максимум платформ включая браузер, мобильные и Steam Deck; весь код пишут ИИ-агенты).

## Файлы

| Файл | О чём |
|---|---|
| [01_engines.md](01_engines.md) | Сравнение движков по 13 критериям, ранжирование, предлагаемый стек |
| [02_multiplayer.md](02_multiplayer.md) | Детерминированное ядро правил, авторитетный сервер, Colyseus и альтернативы, сейвы, переподключение, тесты |
| [03_visual_styles.md](03_visual_styles.md) | 11 визуальных стилей: референсы, стоимость при ИИ-производстве, топ-3 для демо |
| [04_assets_and_licenses.md](04_assets_and_licenses.md) | Конкретные CC0/CC-BY-паки со ссылками (персонажи, анимации, подземелья, UI, иконки, шрифты, аудио), лицензионная политика |
| [05_tooling.md](05_tooling.md) | Что поставить на macOS (Blender CLI, Playwright, текстуры, аудио, Godot), команды и бюджет диска |

## Короткий вывод

### Движок (ранжирование)
1. **TypeScript + Three.js r187 (WebGPURenderer с откатом на WebGL2) + UI на HTML/CSS.** Браузер нативно, Electron для Steam и Steam Deck, Capacitor/PWA для мобильных. Один язык для ядра правил, сервера, клиента и тестов. Самый большой корпус обучающих данных у LLM; агент видит результат через Vite и Playwright. Риски: нестабильный API WebGPU/TSL (закрепляем версию) и отсутствие редактора (уровни собираем в Blender CLI и glTF `extras`).
2. **TypeScript + Babylon.js 9.** Почти равноценен: стабильный обратно совместимый API и «батарейки» (инспектор, навигация, физика, GUI), но меньше данных и экосистемы (VRM/аниме).
3. **Godot 4.8 (GDScript).** Лучший нативный open-source движок (мобильные, Steam Deck, консоли бесплатно с 2027), но веб остаётся вторым сортом: только WebGL2, wasm 35+ МБ, C# в веб не экспортируется. Ядро правил нельзя разделить с Node-сервером. Выбирать, если браузер окажется не важен.
4. PlayCanvas → 5. Bevy → 6. Defold → 7. Unity 6 → 8. UE5 (веба нет).

### Мультиплеер
- **Общее детерминированное ядро правил на TS** (`packages/rules`): команда → валидация → события → редукция состояния. Сидированный RNG хранится в состоянии, целочисленная арифметика, геометрия в WASM (recast-navigation-js детерминирован в Node и в браузере). `project(event, viewer)` фильтрует скрытую информацию.
- **Авторитетный сервер** в трёх вариантах развёртывания: локально (Web Worker / Electron) для одиночной игры, хост-игрок для co-op без облака, выделенный Docker-сервер для браузера, мобильных и PvP.
- **Colyseus 0.18** (MIT, TS): комнаты, лобби, `QueueRoom`, автопереподключение, `@colyseus/testing`. Сами игровые события гоняем своим протоколом поверх WebSocket, Schema для них не используем.
- Позже, если понадобятся аккаунты, друзья и облачные сейвы: Nakama 3.42. Резерв для бессерверного хостинга: PartyServer на Cloudflare. Не брать: boardgame.io (заморожен), SpacetimeDB (BSL), WebRTC/UDP (не нужен), проприетарный хостинг (Hathora закрылся в мае 2026).

### Визуальный стиль: топ-3 для демо-срезов
Все три демо используют один движок, одно ядро и одни карты, меняется только слой рендера и UI-скин.
1. **Cel-shaded «манхва-3D»**: toon-рамп, чернильная обводка, аниме-портреты, сюжетные **вебтун-панели**. Лучше всего попадает в сюжет про академию, а ИИ сильнее всего именно в аниме-2D. Риск: 3D-персонажи (VRM/VRoid или Quaternius base + toon).
2. **Стилизованный low-poly 3D + диорама** (KayKit + Quaternius, CC0, анимации в комплекте). Самый дешёвый и надёжный путь к полноценной 3D-тактике с высотами и укрытиями. На нём проверяем механики.
3. **Классическая изометрия pre-rendered** (Diablo 2 / BG2 / Pillars): 8-направленные спрайты, отрендеренные Blender CLI из тех же 3D-моделей, и рисованные фоны. Отвечает на прямой запрос владельца «как старые Diablo».

Бонус, если хватит времени: HD-2D (пиксельные спрайты в 3D-диораме, как Triangle Strategy) на картах демо 2.
Не рекомендую: реалистичное 3D как BG3 (без художников дорого и проигрышно), воксели, чистое top-down 2D.

### Корневая отличительная идея (из ресерча)
**Сюжет подаётся как манхва**: ключевые сцены и флешбеки идут вертикальными вебтун-панелями с баблами и SFX-надписями, а сражения — в 3D с чернильной обводкой и скринтоном. Это сразу отличает проект от BG3-подобных CRPG и опирается на сильнейшую сторону ИИ-генерации (статичные аниме-иллюстрации).

### Ассеты и лицензии
- Берём **только CC0 / CC-BY / OFL**. Mixamo, Sonniss GDC, ассет-сторы и NC-лицензии в публичный репозиторий не кладём.
- Основа 3D: KayKit (Adventurers, Skeletons, Dungeon Remastered), Quaternius (Universal Base Characters, Outfits Fantasy, Ultimate Monsters, Medieval Village MegaKit, Fantasy Props MegaKit), Kenney (Fantasy Town, Castle, Graveyard, Nature).
- Анимации: Quaternius UAL 1+2 (250+ CC0), KayKit Character Animations, Mesh2Motion (авторигинг, CC0-клипы).
- UI: Kenney Fantasy UI Borders / UI Pack Adventure / RPG Expansion / Input Prompts. Иконки: game-icons.net (CC-BY 3.0). Шрифты с кириллицей: Cormorant, Alegreya, Kurale, Ruslan Display (OFL), Silver (пиксельный, CC-BY 4.0).
- Аудио: Kenney RPG/Interface/Impact (CC0), OpenGameArt CC0 Fantasy и Cinematic music, Scott Buckley и Kevin MacLeod (CC-BY 4.0), jsfxr.
- Учёт: `SOURCE.yaml` на каждый пак, `reuse lint` в CI, автогенерируемый `CREDITS.md`, метка `ai_generated` для ИИ-ассетов (раскрытие в Steam обязательно для видимого игроку ИИ-контента с января 2026).

### Инструменты (минимум сразу, ~6–8 ГБ)
```bash
brew install pnpm uv imagemagick vips pngquant oxipng ffmpeg sox basis_universal reuse just
brew install --cask blender tiled inkscape
# в репо: pnpm install && pnpm exec playwright install chromium webkit
```
Xcode и Android Studio (30–50 ГБ) откладываем до мобильных сборок.

## Вопросы владельцу (влияют на технические решения)

1. **Браузер или консоли?** Насколько критичны консоли (Switch/PS/Xbox)? Если критичны, Godot поднимается на первое место. Если браузер и мобильные важнее, остаётся Three.js.
2. **Движение по сетке или свободное?** В BG3 движение свободное, в Solasta по клеткам. От этого зависит сложность детерминизма и ИИ ботов.
3. **Какой из трёх стилей ближе** после демо? Подходит ли идея «сюжет как вебтун-панели»?
4. **Готов ли владелец** вручную сделать 4–6 аниме-персонажей в VRoid Studio (GUI, агенты им не управляют) или идём полностью кодовым путём?
5. **Хостинг**: допустим ли платный VPS (~5–15 €/мес) для онлайн-режима, или нужен вариант «только хост-игрок или LAN»?
6. **Аккаунты и рейтинги PvP** нужны в первой версии или позже?
7. **Раскрытие ИИ-контента в Steam** и ИИ-арт в целом: приемлемо ли публично?

## Ключевые источники
- Движки: [Godot 4.8](https://godotengine.org/releases/4.8/), [Godot web export docs](https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html), [W4 → Godot Foundation](https://www.invenglobal.com/articles/29595/w4-games-donates-console-porting-tech-to-godot-foundation-making-console-exports-free), [Three.js 2026](https://www.utsubo.com/blog/threejs-2026-what-changed), [Babylon 9.0](https://forum.babylonjs.com/t/welcome-to-babylon-js-9-0/62940), [Unity EOL](https://endoflife.date/unity), [State of Unreal 2026](https://gamedev.net/news/4002/), [Bevy news](https://bevy.org/news/), [движки для ИИ-агентов](https://pita.sh/blog/best-game-engines-for-claude-code-and-cursor), [gamesbyai](https://gamesbyai.win/compare/best-game-engine-for-vibe-coding/), [WebGPU support](https://caniuse.com/webgpu), [Electron vs Tauri для игр](https://www.deskifier.com/blog/electron-vs-tauri-vs-nwjs-for-html5-games)
- Мультиплеер: [Colyseus 0.17](https://colyseus.io/blog/colyseus-017-is-here/), [Colyseus StateView](https://docs.colyseus.io/state/view), [Nakama release notes](https://heroiclabs.com/docs/nakama/getting-started/release-notes/), [PartyKit → PartyServer](https://www.kimdontdoit.com/articles/partykit-is-dead-long-live-partyserver), [закрытие Hathora](https://gameye.com/blog/game-server-shake-up-2026/), [SpacetimeDB license](https://github.com/clockworklabs/spacetimedb/blob/master/LICENSE.txt)
- Ассеты: [KayKit](https://kaylousberg.itch.io/), [Quaternius](https://quaternius.com/), [Kenney](https://kenney.nl/assets), [Mesh2Motion](https://mesh2motion.org/), [Poly Haven](https://polyhaven.com/license), [ambientCG](https://docs.ambientcg.com/license/), [game-icons.net](https://game-icons.net/), [Steam AI disclosure 2026](https://ai-game.dev/blog/steam-ai-generated-content-disclosure)
