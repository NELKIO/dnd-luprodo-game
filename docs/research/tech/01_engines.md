# 01. Выбор движка (состояние на декабрь 2026)

> Подготовлено 2026-12-18. Версии проверены через WebSearch и `npm view` / `brew info`
> в этот день. Помеченное «(3rd-party)» взято из сторонних обзоров и требует перепроверки
> перед тем, как на это опираться.

## 0. Что важно именно для нас

Требования из `docs/VISION.md`, которые реально влияют на выбор движка:

| # | Требование | Что из этого следует для движка |
|---|---|---|
| R1 | Максимум устройств: ПК, Mac, Linux, **браузер**, **мобильные**, **Steam Deck** | Браузер должен быть целевой платформой с первого дня, а не «экспортом с оговорками» |
| R2 | Пошаговая тактика как в BG3: высота, укрытия, поверхности, много юнитов | Настоящее 3D (или 2.5D с 3D-логикой), навмеш, рейкасты линии обзора, но без жёстких требований к FPS |
| R3 | Мультиплеер: co-op кампания + PvP/PvE «режим битвы» | Общее детерминированное ядро правил, которое работает и **на сервере**, и **на клиенте** |
| R4 | **Весь код пишут ИИ-агенты** | Текстовые форматы, никаких бинарных сцен и обязательного GUI-редактора, headless-тесты, быстрый цикл «правка → результат», много обучающих данных у LLM |
| R5 | Богатый RPG-интерфейс в стиле Diablo / BG3 (инвентарь, лист персонажа, книга заклинаний, диалоги, тултипы) | Нужна мощная UI-технология. HTML/CSS здесь сильнее любого движкового UI, и агенты лучше всего пишут именно его |
| R6 | Open source | Лицензия движка MIT/Apache, без роялти и без закрытого рантайма |
| R7 | Моддинг | Данные в JSON/YAML, скрипты, хот-релоад контента |
| R8 | Машина разработки: MacBook M1 Pro, 16 ГБ RAM, ~56 ГБ свободного диска | Тяжёлые редакторы (UE5 ~100+ ГБ, Unity + модули) нежелательны |

## 1. Кандидаты: актуальные версии

| Движок | Актуальная версия (дек. 2026) | Лицензия | Источник |
|---|---|---|---|
| **Three.js** | r187 (`three@0.187.0`, 30.10.2026). WebGPURenderer с автоматическим откатом на WebGL2 (`three/webgpu`) | MIT | [releases](https://github.com/mrdoob/three.js/releases), [utsubo: что изменилось в 2026](https://www.utsubo.com/blog/threejs-2026-what-changed) |
| React Three Fiber | 9.8.2 стабильная; v10 в alpha (WebGPU по умолчанию) | MIT | [R3F v10 migration](https://r3f.docs.pmnd.rs/next/migration/v10) |
| **Babylon.js** | 9.x (9.0 вышла 26.03.2026; npm `@babylonjs/core@9.40.0`) | Apache-2.0 | [анонс 9.0](https://forum.babylonjs.com/t/welcome-to-babylon-js-9-0/62940) |
| **PlayCanvas** | engine 2.25.0 (npm) | MIT (engine); фронтенд редактора открыт, но сам редактор работает как облачный сервис | [GitHub engine](https://github.com/playcanvas/engine) |
| **Godot** | **4.8** stable (10.12.2026); 4.7 вышла в июне 2026 | MIT | [Godot 4.8](https://godotengine.org/releases/4.8/), [обзор 4.7](https://app.cinevva.com/news/2026-06-19-godot-4-7-released) |
| **Unity** | 6.3 LTS (6000.3.x); 6.6 mainline; 6.7 beta; Unity 7 запланирована на 2027 | проприетарная | [endoflife.date/unity](https://endoflife.date/unity) |
| **Unreal Engine** | 5.8 (июнь 2026); 5.9 (10.12.2026, по Википедии); ранний доступ к UE6 обещан к концу 2027 | проприетарная (5% роялти) | [State of Unreal 2026](https://gamedev.net/news/4002/) |
| **Bevy** | 0.20 (08.10.2026); минорный релиз примерно раз в квартал, каждый ломает API | MIT/Apache-2.0 | [bevy.org/news](https://bevy.org/news/) |
| **Defold** | 1.14.1 (ноябрь 2026) | Defold License (бесплатная, исходники открыты) | [Defold H1 2026](https://defold.com/2026/06/30/Defold-H1-2026/) |
| Phaser / PixiJS (только 2D) | Phaser 4.3.0, PixiJS 8.23.0 | MIT | [Phaser 4](https://en.wikipedia.org/wiki/Phaser_(game_framework)) |

Поддержка в браузерах (важно для R1):
- **WebGPU** с января 2026 входит в Baseline: Chrome/Edge, Firefox (Windows, macOS на Apple Silicon), Safari 26+, включая **iOS 26**. На Android работает в Chrome 121+ (Android 12+, GPU Qualcomm/ARM). Linux-Firefox и часть Android-GPU пока не поддерживаются, поэтому откат на WebGL2 обязателен. ([caniuse](https://caniuse.com/webgpu), [threejsresources](https://threejsresources.com/webgpu/browser-support))
- **WebTransport** с Safari 26.4 (март 2026) тоже Baseline ([forasoft](https://www.forasoft.com/learn/video-streaming/articles-streaming/webtransport-whip)). Для пошаговой игры он не нужен, WebSocket хватает.

## 2. Сравнение по критериям

Оценки от 1 (плохо) до 5 (отлично) применительно к **этому** проекту.

| Критерий | Three.js | Babylon.js | PlayCanvas | Godot 4.8 | Unity 6 | UE5 | Bevy | Defold |
|---|---|---|---|---|---|---|---|---|
| Браузер (R1) | **5** родной | **5** родной | **5** родной | 3: только WebGL2 (Compatibility), без WebGPU, wasm ~35 МБ без сжатия, **C# в веб не экспортируется** | 3: тяжёлый билд, WebGPU с 6.6 | **0**: веб-экспорта нет | 4: WASM + WebGPU/WebGL2, но большой бинарник и долгая сборка | 4: лёгкий HTML5, но слабое 3D |
| Десктоп + Steam Deck | 4: Electron (Chromium на Linux предсказуем) | 4: Electron | 4: Electron | **5** нативно | 5 | 5 | 5 | 5 |
| Мобильные | 3–4: PWA или Capacitor (WebView; WebGPU на iOS 26) | 3–4 | 4 | **5** нативно | 5 | 3–4 (тяжело) | 3 | 5 |
| Консоли | 1: нужен нативный порт | 1 | 1 | 4: в 2027 станут бесплатными через Godot Foundation (донат W4 Games) | 5 | 5 | 2 | 4 |
| Производительность для тактики | 4: instancing/BatchedMesh, WebGPU | 4: clustered lighting, thin instances | 4 | 4 нативно / 3 в вебе | 5 | 5 | 5 | 3 (3D) |
| Удобство для ИИ-агентов (R4) | **5**: чистый TS, огромный корпус обучающих данных, Vite HMR, всё в коде | 4: TS, стабильный API, данных меньше | 3: сцены живут в облачном редакторе, код-онли путь хуже документирован | 4: текстовые .tscn и GDScript, headless, MCP; но в данных смешаны Godot 3 и 4, а .tscn с UID хрупки при ручной правке | 2: YAML-сцены с GUID, обязательный редактор, долгий импорт | 1: бинарные .uasset, Blueprints, тяжёлый редактор | 3: всё в коде, но API ломается каждые 3 месяца, данных мало | 2: Lua, меньше данных |
| Headless-тесты | **5**: Vitest на ядре + Playwright на клиенте | 5 | 4 | 4: GUT/GdUnit4 headless (у GdUnit4 нужен флаг `--ignoreHeadlessMode`) | 3 | 2 | 4 | 3 |
| Богатый RPG-UI (R5) | **5**: HTML/CSS поверх canvas | 5: HTML или Babylon GUI | 5: HTML | 4: Control-ноды сильные, но агенты пишут их хуже, чем CSS | 4 (UI Toolkit) | 4 (UMG, через GUI-редактор) | 2: UI в Bevy пока сырой | 3 |
| Общее ядро правил клиент + сервер (R3) | **5**: TS-ядро запускается в Node/Bun и в браузере | **5** | **5** | 3: GDScript на Node-сервере не запустить, нужен headless Godot-сервер или ядро на Rust через GDExtension | 3: C# работает на сервере, но веб-клиент тяжёлый | 2 | 4: Rust-ядро + WASM | 3 |
| Open source (R6) | 5 | 5 | 4 | 5 | 1 | 1 | 5 | 4 |
| Моддинг (R7) | 5: JSON + JS/TS-скрипты, хот-релоад | 5 | 4 | 4: PCK-моды, GDScript | 3 | 3 | 3 | 3 |
| Размер билда | 5: ~1–2 МБ JS + ассеты | 4: ~2–5 МБ | 5 | 3: ~9 МБ gzip / 35+ МБ сырого wasm | 2 | 0 | 3 | 5: пустой проект ~1 МБ |
| Инструменты на macOS M1 | 5: Node + браузер | 5 | 5 | 5: brew cask `godot` 4.8 | 4 | 2: десятки ГБ | 4 | 5 |
| **Сумма (без весов, диапазоны по нижней границе)** | **57** | **55** | 53 | 53 | 45 | 33 | 47 | 49 |

> Сумма без весов служит только ориентиром. Итоговое ранжирование в §3 взвешивает критерии
> по важности для проекта: браузер (R1), общее ядро клиент + сервер (R3), удобство для
> ИИ-агентов (R4) и богатый UI (R5) весят вдвое больше остальных. Поэтому Defold с хорошей
> суммой (лёгкий билд, мобильные, консоли) стоит ниже Bevy и PlayCanvas: в 3D-тактике и
> UI он слабее.

Ключевые факты, стоящие за оценками:

- **Godot в вебе.** Экспорт идёт только через Compatibility-рендерер (WebGL 2.0), WebGPU нет даже в 4.7/4.8. По умолчанию однопоточный. HDR в вебе не поддерживается. Проекты на **C# в веб официально не экспортируются**: в документации 4.7 прямо сказано «cannot be exported to the web», есть только экспериментальный форк сообщества ([docs 4.7](https://docs.godotengine.org/en/4.7/tutorials/export/exporting_for_web.html), [форк](https://github.com/ComplexRobot/godot-dotnet-web-export/releases/tag/4.7.2-stable)). Пустой билд весит от ~5 МБ brotli до ~35–38 МБ несжатого wasm ([obstudio](https://obstudio.org/blog/godot-web-export-size/)). На iOS Safari бывают перезагрузки страницы из-за памяти ([dev.to](https://dev.to/ziva/godot-4-fur-web-spiele-export-wasm-und-browser-performance-4315)).
- **Godot на консолях.** 04.12.2026 W4 Games передала свою технологию консольных портов Godot Foundation. Для лицензированных разработчиков PS5/Xbox она станет бесплатной с 2027 года, Switch позже ([Inven Global](https://www.invenglobal.com/articles/29595/w4-games-donates-console-porting-tech-to-godot-foundation-making-console-exports-free), [AUTOMATON](https://automaton-media.com/en/news/open-source-game-engine-godot-to-make-console-porting-tools-free-of-charge-eliminating-fees-of-at-least-800-per-year/)).
- **Godot и ИИ.** Есть десятки MCP-серверов, например [tugcantopaloglu/godot-mcp](https://github.com/tugcantopaloglu/godot-mcp) со 162 инструментами, протестирован на 4.7. GdUnit4 в headless требует `--ignoreHeadlessMode` ([обсуждение](https://github.com/hi-godot/godot-ai/issues/776)). С 30.06.2026 Godot не принимает PR в **сам движок**, написанные ИИ. На игры, сделанные агентами, это не распространяется.
- **Three.js.** API WebGPU/TSL всё ещё меняется: r185 сменил premultiplied alpha, r186 убрал PCFSoftShadowMap, r187 удалил код, помеченный устаревшим с r177 ([utsubo](https://www.utsubo.com/blog/threejs-2026-what-changed)). Поэтому **версию нужно жёстко закрепить** и записать её в `AGENTS.md`/`CLAUDE.md` ([pita.sh](https://pita.sh/blog/best-game-engines-for-claude-code-and-cursor)). Минус «конструктора»: нет редактора сцен и встроенного импорта, вторую половину движка (сцены, ассет-пайплайн, UI) пишем сами ([gamesbyai](https://gamesbyai.win/compare/best-game-engine-for-vibe-coding/)).
- **Babylon.js** официально держит обратную совместимость: код под Babylon 3 работает в 6+ ([блог](https://babylonjs.medium.com/there-and-back-again-a-tale-of-backwards-compatibility-in-babylon-js-47ffc4f7ed6f)). Для ИИ-агентов это ощутимый плюс. Из коробки есть инспектор, Havok-физика, GUI, Node Material Editor, Navigation Plugin V2 на recast-navigation-js ([форум](https://forum.babylonjs.com/t/navigation-plugin-v2-is-here/60751)) и clustered lighting в 9.0.
- **Статистика «ИИ + движки».** По данным gamesbyai.win, Three.js используют 322 из 588 известных ИИ-игр и 9 из топ-10 Vibe Jam 2026; победитель джема написан на Three.js с помощью Claude Code ([gamesbyai](https://gamesbyai.win/compare/best-game-engine-for-vibe-coding/)). Обзор 50+ игр ([vbgnt](https://vbgnt.com/blog/ai-coding-agent-game-development/)) советует Godot 4 для нативных игр и Three.js для браузерных.
- **Unity.** Плату за установки (Runtime Fee) отменили. WebGPU стал production-ready только в 6.6, и то с оговорками по браузерам ([simamdigital](https://www.simamdigital.com/blog-state-of-unity-webgl-2026.html)). Закрытая лицензия противоречит open-source-видению, а редактор обязателен.
- **UE5.** Веб-экспорта нет (HTML5 убрали ещё в UE 4.24), пакет весит десятки ГБ. Experimental MCP-плагин от Epic появился ([gamedev.net](https://gamedev.net/news/4002/)), но для наших ограничений UE не подходит.
- **Bevy** технологически красив (ECS, Rust, WASM + WebGPU), но API ломается каждые 3 месяца, UI сырой, у LLM мало обучающих данных ([dev.to](https://dev.to/pocker_head_6643b92bbabab/two-games-in-bevy-in-two-weeks-the-new-editor-is-a-wrong-turn-435k)).
- **Обёртки для десктопа.** Для Steam и Steam Deck рекомендуется **Electron**, а не Tauri: WebKitGTK на Linux заметно хуже по WebGL ([deskifier](https://www.deskifier.com/blog/electron-vs-tauri-vs-nwjs-for-html5-games), [pita.sh: упаковка Three.js-игры для Steam](https://pita.sh/blog/how-to-package-a-threejs-or-js-game-for-steam)). Steamworks из Electron подключается через [steamworks-ffi-node](https://github.com/ArtyProf/steamworks-ffi-node) (FFI, компилировать нативный модуль не нужно) или форки steamworks.js. Оригинальный `steamworks.js` не обновлялся с 2024 года.

## 3. Ранжированная рекомендация

### 1-е место: TypeScript + Three.js (WebGPURenderer с откатом на WebGL2) + HTML/CSS UI

**Почему именно это:**
1. **Браузер нативно**, а из того же кода собираются Electron (Win/Mac/Linux/Steam Deck) и Capacitor/PWA (iOS/Android). Один кодбейс на все платформы, кроме консолей.
2. **Один язык везде.** Ядро правил D&D (`packages/rules`), сервер (Node/Bun + Colyseus), клиент, инструменты, тесты, генераторы контента: всё на TypeScript (на npm сейчас `typescript@7.1.2`, нативный компилятор). Для R3 это решающий фактор: ядро правил физически одно и то же на сервере и на клиенте.
3. **Максимум для ИИ-агентов.** Самый большой корпус обучающих данных. Сцены описываются кодом и JSON, бинарных файлов нет. Vite HMR. Vitest и fast-check для ядра, Playwright (и уже подключённый Playwright MCP) для скриншот-тестов клиента. Агент сам видит результат.
4. **UI на HTML/CSS** даёт максимальную выразительность для интерфейса «под Diablo и BG3»: 9-slice рамки через `border-image`, тултипы, drag-and-drop инвентаря, книга заклинаний, диалоговые окна, локализация (кириллица без проблем с шрифтами). Codex (`gpt-6.3-astra`) из VISION сильнее всего именно в UI/GUI, и он тоже пишет HTML/CSS.
5. **Экосистема под наши задачи:** [recast-navigation-js](https://github.com/isaac-mason/recast-navigation-js) (навмеш, crowd, WASM, работает и в Node!) с пакетом `@recast-navigation/three` 0.44.0; [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) для быстрых рейкастов линии обзора и укрытий; [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) (outline, SSAO, bloom); [three.quarks](https://github.com/Alchemist0823/three.quarks) для частиц заклинаний; [troika-three-text](https://github.com/protectwise/troika) для текста в 3D; `@pixiv/three-vrm` 3.6.1 (MIT) с MToon-шейдером под **аниме/манхва-стиль**; Rapier (`@dimforge/rapier3d-compat`) для физики, если понадобится.
6. **Open source MIT**, без вендор-лока, билд весит мегабайты.

**Как снять риски:**
- *Нет редактора.* Уровни собираем в **Blender** (агент управляет им через `bpy` в CLI) → экспорт в glTF с custom properties (`extras`) для меток: спавны, укрытия, триггеры, поверхности. Плюс внутриигровой debug-редактор на lil-gui или собственный. Альтернатива: тайловые и гексовые карты в Tiled/LDtk для боевых арен.
- *Нестабильный API WebGPU/TSL.* Закрепляем `three@0.187.x`. Сначала пишем на классических материалах (MeshStandard/MeshToon) с WebGLRenderer, затем переходим на `three/webgpu`, когда понадобятся TSL и compute. Апгрейд движка — отдельная задача с прогоном скриншот-тестов.
- *Производительность на мобильных.* Ограничиваем DPR (≤1.5), запекаем свет, используем KTX2/Basis-текстуры, `BatchedMesh`/`InstancedMesh`, LOD. В пошаговой тактике кадр не критичен, на мобильных можно держать 30 FPS.
- *Нет консолей.* Сознательный компромисс: консоли в VISION не упомянуты. Архитектура «ядро правил на TS + авторитетный сервер + тонкий клиент» позволяет в будущем написать нативный клиент (например, на Godot), если он понадобится.

**Vanilla Three.js или R3F?** Рекомендуется **vanilla Three.js для 3D-сцены** (явный игровой цикл, никаких лишних ре-рендеров React в 60 FPS), а **UI-слой** делать на лёгком реактивном фреймворке поверх DOM. Кандидаты: Preact 11 / React 19 (больше всего данных у LLM) или Solid 2 / Svelte 5 (меньше runtime). Начинать с React или Preact, так агентам проще. R3F v10 пока в alpha, на ранний этап не берём.

### 2-е место: TypeScript + Babylon.js 9 + HTML/CSS UI

Почти равноценная альтернатива. Плюсы относительно Three.js: стабильный обратно совместимый API, «батарейки» в комплекте (инспектор, GUI, навигация, физика Havok, Node Material Editor, glTF-валидатор), clustered lighting. Минусы: меньше обучающих данных и примеров у LLM, тяжелее бандл, меньше экосистемы для аниме-стиля (VRM/MToon есть в основном под Three.js). **Выбрать Babylon, если** в прототипе окажется, что агенты тратят слишком много времени на написание инфраструктуры поверх Three.js.

### 3-е место: Godot 4.8 (GDScript) + отдельное ядро правил

Лучший нативный open-source движок: нативные мобильные, Steam Deck, консоли с 2027, редактор, анимационные деревья, Control-UI, навигация, высокоуровневый мультиплеер. Проигрывает нам по трём пунктам: (1) веб остаётся гражданином второго сорта (WebGL2, большой wasm, память в iOS Safari); (2) C# недоступен в вебе, значит ядро правил пришлось бы писать на GDScript (а тогда сервер — headless Godot) или на Rust через GDExtension и WASM; (3) агенты заметно лучше пишут HTML/CSS-интерфейсы, чем Control-деревья. **Выбрать Godot, если** владелец скажет, что браузер не важен, а важны консоли или нативные мобильные.

### Далее

4. **PlayCanvas.** Хороший веб-движок, но рабочий процесс завязан на облачный редактор. Код-онли путь возможен, но хуже документирован.
5. **Bevy.** Есть смысл, только если ядро правил пишется на Rust. Для клиента сейчас слишком нестабилен.
6. **Defold.** Отличен для 2D и мобильных, слаб для 3D-тактики.
7. **Unity 6.** Мощный, но закрытый, редактор обязателен, веб тяжёлый. Противоречит open-source-видению.
8. **UE5.** Нет веба, тяжёлый, бинарные ассеты. Не подходит.

Для **чисто 2D-стилей** (см. `03_visual_styles.md`) достаточно того же Three.js: спрайты, ортокамера, `InstancedMesh` для тайлов. Отдельный 2D-движок (Phaser 4 / PixiJS 8) не нужен. Мешать два рендер-движка в одном проекте не стоит.

## 4. Предлагаемый стек (сводно)

```
Язык:          TypeScript (strict), pnpm workspaces, Vite 8
Ядро правил:   packages/rules — чистый детерминированный TS (без DOM, без Date/Math.random)
Рендер:        three@0.187 (WebGLRenderer → позже three/webgpu), postprocessing, three-mesh-bvh
Навигация:     recast-navigation-js (@recast-navigation/core|three) — и в клиенте, и в Node
UI:            DOM-оверлей (React 19 или Preact 11) + CSS (border-image, CSS vars для тем)
Аниме-стиль:   @pixiv/three-vrm (MToon), кастомный toon/outline-шейдер
Частицы:       three.quarks
Звук:          WebAudio (howler.js или своя обёртка)
Тесты:         Vitest 5 + fast-check 5 (ядро), Playwright 1.66 (e2e/скриншоты), @colyseus/testing
Десктоп:       Electron (Steam / Steam Deck), steamworks-ffi-node
Мобильные:     PWA → Capacitor 9 (iOS/Android)
Сервер:        Node 26 (на машине стоит v26.0.0) / Bun + Colyseus 0.18 (см. 02_multiplayer.md)
```

## 5. Чем проверить выбор в прототипе (1–2 дня)

1. Изометрическая сцена 30×30 клеток с перепадами высот: 12 юнитов в бою, 200+ пропсов из KayKit/Quaternius. Цель: 60 FPS на M1 и ≥30 FPS на среднем Android и iPhone (через тестовый деплой).
2. Навмеш, превью пути с подсветкой стоимости движения, рейкаст линии обзора и укрытия (three-mesh-bvh).
3. HTML-UI: хотбар, портреты партии, тултип заклинания, инвентарь с drag-and-drop.
4. Ядро правил прогоняет одну и ту же атаку на клиенте и на сервере: одинаковый seed даёт одинаковый результат. Проверяется тестом.
5. Playwright-скриншот сцены совпадает с эталоном (детерминированный seed, фиксированный DPR).

Если пункт 1 не получается на мобильных, можно снизить детализацию, но смена движка не требуется: та же сцена на Babylon покажет сопоставимую производительность.
