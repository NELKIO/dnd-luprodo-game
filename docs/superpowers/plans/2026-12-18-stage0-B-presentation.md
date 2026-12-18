# Этап 0, план B: подача — UI-кит, render-core, общая 3D-сцена, веб-хаб, ассеты

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Всё, что нужно скинам: тематизируемый React-UI со всеми слотами, утилиты рендера Three.js, эталонная 3D-сцена
среза из CC0-ассетов, веб-хаб с переключением стилей и пайплайн ассетов с атрибуцией.

**Architecture:** UI и рендер — только потребители `GameSession` (контракты §5, §7, §8). До готовности плана A они работают
на `MockSession` — заранее записанной последовательности состояний и событий (`packages/game/test/fixtures/recorded/*.json`,
создаётся в B0). После A7 подменяются на настоящую сессию без изменения кода UI и рендера.

**Tech Stack:** React 19.3, Three.js 0.187 (WebGLRenderer, WebGL2), postprocessing 6.39, three-mesh-bvh 0.10, Vite 8.4,
Playwright 1.66, @gltf-transform/cli 4.5, Blender 5.3 (headless), ImageMagick.

**Spec:** `docs/superpowers/specs/2026-12-18-stage0-mvp-design.md`, контракты `…-stage0-contracts.md` (§5, §7, §8, §10),
UX-справочник BG3 `docs/research/bg3/systems/09_ui_ux.md`, стили `docs/research/tech/03_visual_styles.md`,
ассеты и лицензии `docs/research/tech/04_assets_and_licenses.md`.

## Global Constraints

- Всё из Global Constraints плана A (TS strict, i18n-ключи, локальные коммиты без атрибуции ИИ, точные версии).
- UI-компоненты не содержат «зашитых» цветов, шрифтов и размеров рамок — только CSS-переменные темы и классы раскладки.
- Рендер не меняет `GameState` и не вызывает `rules` напрямую: только `session.send`, `session.input`, `session.vm`, `session.live`.
- Ассеты: только CC0 / CC-BY / OFL. Каждый файл записан в `assets/ATTRIBUTION.md`. Запрещены Mixamo, Sonniss, NC/ND, ассеты BG3.
- Готовые ассеты для рантайма лежат в `apps/web/public/assets/<pack>/…`, оптимизированные glb ≤ 2 МБ на модель, текстуры ≤ 2048².
- Производительность: 60 FPS на M1 в 1080p в бою со всеми юнитами (проверка `renderer.info` + счётчик FPS в dev-оверлее).

---

### Task B0: MockSession и записанные фикстуры

**Files:** Create `packages/game/src/mock/mockSession.ts`, `packages/game/test/fixtures/recorded/{exploration,dialogue,roll,combat,aoe,inventory,end}.json`, `packages/game/test/mock.test.ts`

**Interfaces:**
- Produces: `createMockSession(cp: CheckpointId): GameSession` — полная реализация интерфейса `GameSession` поверх статического
  снапшота: `send` возвращает заранее записанные события для типовых команд (moveTo, useAction Fire Bolt, endTurn), `vm.*` считает
  по снапшоту (упрощённо), `input` и `live` — рабочие. Снапшоты — валидный `GameState` для карты `trialCourtyard`
  (4 героя, 7 врагов, экзаменатор), 1-я сцена боя — раунд 1, ход волшебника.
- [ ] Тест: каждая фикстура проходит zod-проверку схемы `GameState` (схему экспортирует `rules`), `createMockSession('combat').vm.hotbar(wizardId)` не пуст.
- [ ] Commit `test(game): MockSession и записанные фикстуры для UI и рендера`

### Task B1: UI-кит (`@luprodo/ui`) — исполнитель Codex (gpt-6.3-astra)

**Files:** `packages/ui/src/{App.tsx, layout/*.tsx, slots/*.tsx, tooltip/*.tsx, dnd/*.ts, i18n/useT.ts, theme/base.css, theme/layouts/{bg3,diablo,webtoon,pixel,tabletop}.css}` + `apps/web/src/gallery/UiGallery.tsx`

**Interfaces:**
- Consumes: `GameSession` (MockSession), `OverlayState`, `ViewModels` (контракты §5.1).
- Produces: `<GameUI session={…} layout={UiLayoutId} overrides={Partial<UiOverrides>} worldToScreen={fn} />`;
  `type UiOverrides = Record<SlotName, React.ComponentType<SlotProps>>`; CSS-переменные темы (полный список — `theme/base.css`,
  минимум: `--ui-bg, --ui-bg-2, --ui-text, --ui-text-dim, --ui-accent, --ui-danger, --ui-ok, --ui-frame-image, --ui-frame-slice,
  --ui-font-body, --ui-font-title, --ui-radius, --ui-shadow, --dmg-<type>` для 13 типов урона, `--rarity-<tier>` для 6 редкостей).
- Требования к слотам (UX — по `09_ui_ux.md`): хотбар с вкладками и номерами клавиш; пиктограммы ресурсов (действие ●, бонус ▲,
  движение-полоса, реакция ◆, ячейки по уровням, кости превосходства); портреты с HP, временными хитами, состояниями и
  индикатором концентрации; полоса инициативы с портретами и подсветкой текущего; журнал боя с раскрываемой строкой
  `RollBreakdown`; **вложенные тултипы** (ключевые слова в описании подчёркнуты, наведение открывает вложенный тултип,
  `T` закрепляет, `Esc` закрывает цепочку); диалог (портрет говорящего, реплика, варианты с метками `[Убеждение, Сл 15]`);
  экран броска (d20 крупно, анимация, бонусы списком, Сл, кнопка вдохновения); лист персонажа; инвентарь с куклой
  экипировки и drag & drop; реакция-промпт; всплывающий урон через `worldToScreen`; главное меню, пауза, настройки
  (язык, громкость, домашние правила), экран итогов, превью повышения уровня.
- [ ] Галерея `apps/web/?gallery=1` показывает все слоты во всех 5 раскладках на MockSession (переключатель сверху).
- [ ] Playwright: скриншоты галереи для каждой раскладки без ошибок в консоли; ручная проверка главным агентом.
- [ ] Commit `feat(ui): тематизируемый UI-кит со всеми слотами и пятью раскладками`

### Task B2: render-core

**Files:** `packages/render-core/src/{types.ts, bootstrap.ts, cameras/{orbit,tactical,isoFixed,tabletop}.ts, picking.ts, overlay/{path,aoe,rings,highlights,markers}.ts, worldToScreen.ts, loop.ts, index.ts}`

**Interfaces:**
- Consumes: `CompiledMap`, `OverlayState`, `GameSession.live`.
- Produces: типы `SkinModule`, `Renderer`, `RendererContext` (контракты §7) + утилиты:
```ts
export function createThreeContext(container: HTMLElement, opts: { antialias: boolean; pixelRatio?: number }): ThreeCtx; // renderer, scene, resize, dispose
export function createOrbitRig(ctx: ThreeCtx, opts: { minDist: number; maxDist: number; minPolar: number; maxPolar: number; rotateStepDeg?: number }): CameraRig;
export function createIsoFixedRig(ctx: ThreeCtx, opts: { angleDeg: 30 | 35.264; zoomRange: [number, number] }): CameraRig;
export function pickMap(ctx: ThreeCtx, map: CompiledMap, x: number, y: number, entityColliders: Map<EntityId, THREE.Object3D>): PickResult;
export function createOverlayLayer(ctx: ThreeCtx, map: CompiledMap, style: OverlayStyle): { set(o: OverlayState): void; update(dt: number): void; dispose(): void };
```
`OverlayStyle` — цвета и толщины, которые задаёт скин (путь: достижимая часть сплошная, недостижимая — пунктир/красная;
AoE — декаль по рельефу; кольца дальности; контуры союзник/враг/нейтрал/интерактив).
- [ ] Тесты (Vitest + `jsdom` не нужен: чистая математика) для пикинга по heightfield и `worldToScreen`; визуальная проверка в Task B4.
- [ ] Commit `feat(render-core): камеры, пикинг, оверлеи тактики, цикл рендера`

### Task B3: Ассеты — CC0-паки, оптимизация, атрибуция, генерация 2D

**Files:** `assets/ATTRIBUTION.md`, `assets/LICENSES/*`, `tools/assets/{fetch_packs.sh, optimize_glb.sh, catalog.ts}`, `assets/src/ai/{style_guide.md, prompts/*.yaml}`, `apps/web/public/assets/**`

- [ ] Скачать (только CC0): KayKit Adventurers, KayKit Skeletons, KayKit Dungeon Remastered, KayKit Character Animations, Quaternius
  Universal Animation Library 1+2, Quaternius Fantasy Props MegaKit, Quaternius Medieval Village MegaKit, Kenney Fantasy UI Borders,
  Kenney UI Pack Adventure, 2–3 HDRI и 6–8 PBR-текстур Poly Haven (камень, булыжник, мох, дерево, земля). URL и лицензии — из
  `04_assets_and_licenses.md`. Исходники — в `assets/vendor/` (gitignore для >50 МБ), оптимизированные glb — в `apps/web/public/assets/`.
- [ ] `catalog.ts` генерирует `apps/web/public/assets/catalog.json` (ключ модели → файл, анимации, размер, лицензия) и проверяет,
  что у каждого файла есть строка в `ATTRIBUTION.md`.
- [ ] 2D-генерация (agy image gen на trial/hydro и Gemini в браузере): по единому `style_guide.md` — 4 портрета отряда, экзаменатор,
  главарь, 3 типовых врага (по 2 стиля: «живописный тёмный» для S1/S2 и «манхва» для S3/S5), 24 иконки способностей,
  12 иконок предметов. Промпты и даты — в `prompts/*.yaml`. Отбраковка и повторная генерация главным агентом.
- [ ] Commit `chore(assets): CC0-паки, оптимизация, атрибуция, первые ИИ-портреты и иконки`

### Task B4: Общая 3D-сцена (`@luprodo/scene3d`) — эталон для S2/S3/S4

**Files:** `packages/scene3d/src/{buildMap.ts, kitMapping.ts, props.ts, characters/{loadCharacter,animator,equipmentVisuals}.ts, vfx/{projectile,impact,fire,grease,heal,buff}.ts, present.ts, materials/palette.ts, index.ts}`

**Interfaces:**
- Consumes: render-core (B2), catalog.json (B3), `CompiledMap`, `GameEvent`.
- Produces: `createScene3D(ctx: RendererContext, opts: { materialMode: 'pbr' | 'toon' | 'flat'; outline?: boolean; decorDensity: number }): Scene3D`,
  где `Scene3D implements Renderer` и даёт хуки для скинов: `scene3d.hooks.postprocess(composer)`, `hooks.material(kind, mat)`,
  `hooks.presentOverride(event)`.
- Требования: `buildMap` превращает `brushes` в модульные куски KayKit Dungeon (пол, стены, колонны, лестницы) с выравниванием по
  сетке 2 м (масштабирование допустимо в пределах ±10%), расставляет пропсы по `props.kind`, добавляет декор (обломки, мох, факелы)
  с плотностью `decorDensity` в непроходимых местах и вдоль стен. Персонажи: KayKit Adventurers (рыцарь, плут, маг, «жрец» = рыцарь
  с перекраской), Skeletons, бандиты = перекрашенные Adventurers + Quaternius; аниматор с состояниями
  `idle | walk | run | attack_melee | attack_ranged | cast | hit | dodge | downed | death | jump`. `present()` проигрывает
  события контрактов §4 (движение по пути, атаки с ожиданием «удара», снаряды, урон, статусы, поверхности, взрыв бочки).
- [ ] Playwright-скриншоты (`apps/web/?skin=s2-stylized-3d&cp=…`) в 7 контрольных точках на MockSession — без ошибок консоли, FPS ≥ 60.
- [ ] Commit `feat(scene3d): эталонная 3D-сцена среза с персонажами, анимациями и VFX`

### Task B5: Веб-хаб (`apps/web`)

**Files:** `apps/web/src/{main.tsx, Hub.tsx, GameHost.tsx, skins.ts, devOverlay.tsx, url.ts}`, `tools/e2e/{playwright.config.ts, slice.spec.ts, screenshots.spec.ts}`

- [ ] Хаб: карточки 5 стилей (название, одна фраза, превью-картинка), «Играть», язык RU/EN. `GameHost` монтирует рендер скина и
  `GameUI`, обрабатывает `F9` (следующий стиль без потери состояния: `renderer.dispose()` → новый `init()` + `sync(state)`),
  URL-параметры `?skin&seed&cp&lang&ui&gallery` (контракты §10), `window.__luprodo`.
- [ ] Dev-оверлей (`` ` ``): FPS, draw calls, seq, режим, текущий ход, кнопки контрольных точек.
- [ ] `screenshots.spec.ts` для каждого скина и каждой из 7 контрольных точек пишет `docs/stage0/screens/<skin>/<cp>.png`.
- [ ] Commit `feat(web): хаб стилей, F9-переключение, debug API, e2e и скриншоты`

## Порядок и параллелизм

B0 сразу после A0 (по типам контрактов). Затем параллельно: B1 (Codex) ∥ B2 → B4 ∥ B3 (ассеты) ∥ B5.
Интеграция с настоящей сессией — после A7: замена `createMockSession` на `createSession` в `GameHost`.
