# 05. Инструменты для ИИ-разработки на macOS (M1 Pro, 16 ГБ, ~56 ГБ свободно)

> Подготовлено 2026-12-18. Версии взяты из `brew info` и `npm view` в этот день.
> **Ничего из этого пока не установлено**, ниже только план и команды.
> Уже есть на машине: Homebrew, Node **v26.0.0**, npm 11.15, Python 3.11 (miniforge), git,
> Xcode Command Line Tools. Нет: pnpm, Blender, Godot.

## 0. Принципы

- Всё, что агент запускает, должно работать **из CLI без GUI** (`blender -b`, `godot --headless`, `inkscape --export-*`, `tiled --export-map`, Playwright headless).
- JS-инструменты ставим **локально в проект** (`devDependencies`), а не глобально. Версии фиксируются в `package.json` и lockfile, агенты запускают их через `pnpm exec` или `pnpm dlx`.
- Каждый пайплайн оформляем как скрипт в `tools/` с README и примером вызова, чтобы любой агент повторил шаг без контекста.
- Тяжёлые SDK (Xcode, Android Studio) откладываем до этапа мобильных сборок: они съедят 30+ ГБ из 56.

## 1. Бюджет диска

| Группа | Примерный объём | Когда |
|---|---|---|
| Ядро JS (pnpm, node_modules проекта, Playwright Chromium + WebKit) | ~2–3 ГБ | сразу |
| Blender 5.3 | ~1–1,5 ГБ | сразу |
| CLI-утилиты (ImageMagick, vips, ffmpeg, sox, pngquant, oxipng, basisu, KTX) | ~1 ГБ | сразу |
| GUI-редакторы для ручных правок (Krita, Inkscape, Tiled, Audacity) | ~2 ГБ | по необходимости |
| Godot 4.8 (только для сравнительного прототипа) | ~0,3 ГБ | опционально |
| Скачанные ассет-паки (KayKit, Quaternius, Kenney, Poly Haven выборочно) | ~3–6 ГБ | сразу (по мере нужды) |
| Локальные ИИ-модели (rembg, Upscayl/Real-ESRGAN) | ~1 ГБ | по необходимости |
| Xcode + iOS-симулятор | **~25–40 ГБ** | только для сборки iOS (Capacitor) |
| Android Studio + SDK + эмулятор | **~10–15 ГБ** | только для сборки Android |

**Итого на старте ≈ 10–15 ГБ.** Под мобильные сборки потом придётся освободить место или собирать в CI (GitHub Actions macOS-раннеры).

## 2. Базовый JS/TS-стек

```bash
# менеджер пакетов (Node 26 уже стоит)
brew install pnpm            # pnpm 12.29.0
# опционально: менеджер версий Node, чтобы закрепить версию в .node-version
brew install fnm             # fnm 1.39.0

# внутри репозитория (после инициализации монорепо):
pnpm add -D typescript@7 vite@8 vitest@5 fast-check@5 @playwright/test@1.66 zod@4
pnpm add three@0.187.0 @recast-navigation/core @recast-navigation/three three-mesh-bvh postprocessing
pnpm add colyseus@0.18 @colyseus/sdk@0.18 && pnpm add -D @colyseus/testing@0.18
pnpm exec playwright install chromium webkit   # ~0,5–1 ГБ; firefox по желанию
```

Актуальные версии на 2026-12-18: `three` 0.187.0, `vite` 8.4.4, `vitest` 5.1.2, `typescript` 7.1.2, `@playwright/test` 1.66.1, `fast-check` 5.0.1, `colyseus` 0.18.12, `@colyseus/sdk` 0.18.10, `recast-navigation` 0.44.0, `three-mesh-bvh` 0.10.1, `postprocessing` 6.39.6, `@pixiv/three-vrm` 3.6.1, `three.quarks` 0.18.0, `troika-three-text` 0.54.0, `electron` 45.8.1, `@capacitor/core` 9.2.0, `zod` 4.6.7, `react` 19.3.1, `preact` 11.3.0.

## 3. 3D-пайплайн: Blender (headless) + glTF

```bash
brew install --cask blender          # Blender 5.3.1 (или blender@lts → 5.2.6 LTS, поддержка до 07.2028)
# Бинарник для CLI:
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
$BLENDER --version
```

**Запуск скриптов без GUI:**
```bash
$BLENDER -b -P tools/blender/fbx_to_glb.py -- --in assets/vendor/kaykit/Knight.fbx --out build/Knight.glb
$BLENDER -b scenes/tavern.blend -P tools/blender/render_iso_sprites.py -- --dirs 8 --size 256
$BLENDER -b -P tools/blender/make_icon.py -- --model sword.glb --out icons/sword.png   # иконка предмета из 3D
```
Альтернатива: модуль `bpy` из PyPI (`bpy` 5.3.1, **требует Python 3.13**). Удобно для тестов на pytest без запуска приложения:
```bash
brew install uv                       # uv 0.13.x
uv venv --python 3.13 tools/.venv && uv pip install --python tools/.venv bpy==5.3.1
```

Типичные Blender-скрипты для агентов:
- конвертация FBX/OBJ → glTF/GLB с нормализацией масштаба (1 юнит = 1 м) и именованием костей;
- **пре-рендер 8-направленных спрайтов** для изометрии (ортокамера 2:1, фиксированный свет, прозрачный фон, проход глубины для окклюзии);
- рендер портретов-заглушек и иконок предметов из 3D;
- сборка уровней: расстановка модулей KayKit/Quaternius по JSON-описанию → экспорт glTF с `extras` (укрытия, спавны, поверхности);
- запекание AO и света в вершинные цвета или лайтмапы, decimate/LOD;
- ретаргет анимаций (Quaternius UAL → риг персонажа) и упаковка клипов в один GLB.

**Оптимизация glTF:**
```bash
pnpm add -D @gltf-transform/cli gltfpack gltf-validator
pnpm exec gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress webp
pnpm exec gltf-transform inspect out.glb
# KTX2/Basis (лучшее для GPU-памяти на мобильных) требует toktx из KTX-Software:
#   скачать .pkg для macOS arm64: https://github.com/KhronosGroup/KTX-Software/releases
pnpm exec gltf-transform optimize in.glb out.glb --texture-compress ktx2
brew install basis_universal draco assimp   # basisu 2.50, draco 1.5.9, assimp 6.0.6 (конвертеры, по необходимости)
```
Ссылки: https://gltf-transform.dev/ · https://github.com/zeux/meshoptimizer · https://github.com/KhronosGroup/glTF-Validator

**Опциональные 3D-редакторы:**
```bash
brew install --cask blockbench       # 5.2.4 — low-poly/блочные модели, формат .bbmodel = JSON (агент может писать)
brew install --cask magicavoxel      # 0.99.6.2 — воксели (GUI)
brew install --cask material-maker   # 1.8 — процедурные материалы (GUI)
```

## 4. 2D: текстуры, спрайты, UI, карты

```bash
brew install imagemagick vips pngquant oxipng   # IM 7.1.2, libvips 8.19, pngquant 3.0.3, oxipng 10.2.1
brew install --cask inkscape    # 1.4.4 — SVG→PNG из CLI: inkscape icon.svg --export-type=png -w 128
brew install --cask krita       # 5.3.5 — ручная доводка, рисование (GUI)
brew install --cask pixelorama  # 1.2.1 — бесплатный пиксель-арт-редактор (GUI)
brew install --cask tiled       # 1.12.2 — тайловые карты (TMJ/JSON); CLI: tiled --export-map json in.tmx out.tmj
brew install --cask upscayl     # 2.15.0 — локальный ИИ-апскейл (Real-ESRGAN) для ИИ-текстур/портретов
```
- **Атласы спрайтов** собираем своим скриптом на `sharp` или `vips` (Node), а не через TexturePacker: так проще и скрипт агент контролирует сам.
- **Aseprite** (https://www.aseprite.org/) платный ($19.99) или собирается из исходников, но его CLI (`aseprite -b --sheet`) — эталон для пиксельных анимаций. Бесплатные альтернативы: Pixelorama, LibreSprite (https://github.com/LibreSprite/LibreSprite, GPL, в brew нет).
- **LDtk** (https://ldtk.io/) — редактор уровней с JSON-форматом, в brew нет, скачивается с сайта. Нужен только для 2D-стилей.
- **Удаление фона у ИИ-спрайтов:** `rembg` (https://github.com/danielgatis/rembg, MIT):
  `uv tool install "rembg[cli]"` → `rembg i in.png out.png` (модель ~170 МБ скачается при первом запуске).
- **Генерация изображений:** основной канал — облачные модели из VISION (Codex `gpt-6.3-astra`, agy-pool). Локальный Stable Diffusion/Flux на 16 ГБ M1 медленный и занимает 10+ ГБ, **не рекомендую**. Для пиксельных спрайтов с 8 направлениями: PixelLab (API и MCP-сервер, платно), https://www.pixellab.ai/.

## 5. Аудио

```bash
brew install ffmpeg sox            # ffmpeg 9.1, sox 14.4.2 — конвертация, нормализация, нарезка
brew install --cask audacity       # 4.0.2 — ручная правка (GUI)
brew install --cask musescore      # 4.7.8 — нотация; агент может писать MusicXML и рендерить: mscore -o out.mp3 in.musicxml
brew install --cask lmms           # 1.2.2 — DAW (GUI)
pnpm add -D jsfxr                  # 1.4.1 — генерация SFX из пресетов в коде (sfxr)
```
- Веб-форматы: **Opus (`.webm`/`.ogg`) + AAC (`.m4a`) или MP3** как запасной вариант для старых Safari. Конвертация: `ffmpeg -i in.wav -c:a libopus -b:a 96k out.webm`. Громкость выравниваем: `ffmpeg -af loudnorm`.
- Онлайн-генераторы SFX для ручной работы: https://sfxr.me/ · https://www.bfxr.net/ · https://sfbgames.itch.io/chiptone
- TTS-заглушки озвучки (опционально): Piper (https://github.com/OHF-Voice/piper1-gpl, GPL-3; лицензии голосов разные, русские голоса есть). Запуск через `uv tool install piper-tts`. В релиз без проверки лицензии голоса не включать.

## 6. Визуальное и функциональное тестирование

- **Playwright** (`@playwright/test` 1.66.1): e2e и скриншот-тесты (`expect(page).toHaveScreenshot()`), https://playwright.dev/docs/test-snapshots
  - Для **детерминированных скриншотов WebGL** запускать Chromium с программным рендером: `launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader'] }`, фиксировать `deviceScaleFactor: 1`, размер вьюпорта, seed RNG и время (`page.clock`), выключать анимации частиц в тестовом режиме (`?test=1`).
  - Для перф-замеров, наоборот, использовать GPU (headed или `--use-angle=metal`) и снимать FPS и время кадра через `page.evaluate`.
  - Несколько игроков: 2–4 `browserContext` в одном тесте против локального Colyseus.
- **Playwright MCP** уже подключён в окружении агентов: агент может открыть `localhost`, кликнуть, сделать скриншот и **посмотреть на него**. Это главный способ «увидеть» игру. https://github.com/microsoft/playwright-mcp
- **Vitest 5 + fast-check 5**: ядро правил, property-based-тесты, золотые реплеи.
- **Spector.js** (расширение браузера) для отладки WebGL-кадров; `stats-gl` для FPS-оверлея; `?debug=1` → lil-gui-панель.
- **gltf-validator** в CI для всех GLB.
- **`reuse lint`** в CI для лицензий (`brew install reuse`, 6.3.0).

## 7. Godot (опционально, для сравнительного прототипа)

```bash
brew install --cask godot          # 4.8 (GDScript); godot-mono 4.8 — C# (в веб не экспортируется!)
GODOT=/Applications/Godot.app/Contents/MacOS/Godot
$GODOT --headless --path game --import                                   # импорт ассетов без GUI
$GODOT --headless --path game --export-release "Web" build/web/index.html # нужны export templates 4.8
# GdUnit4 в headless требует флаг:
./addons/gdUnit4/runtest.sh --godot_binary "$GODOT" --headless --ignoreHeadlessMode -a res://test
```
MCP-серверы для Godot: https://github.com/Coding-Solo/godot-mcp, https://github.com/tugcantopaloglu/godot-mcp (162 инструмента, headless-тесты GUT/GdUnit4).

## 8. Сборки под платформы (позже)

```bash
# Десктоп/Steam: Electron (локально в проект)
pnpm add -D electron@45 electron-builder
pnpm add steamworks-ffi-node          # Steamworks через FFI, без нативной компиляции
# Мобильные: Capacitor 9
pnpm add @capacitor/core@9 @capacitor/ios@9 @capacitor/android@9 && pnpm add -D @capacitor/cli@9
# Только когда дойдём до мобильных (тяжело!):
brew install --cask xcodes            # менеджер версий Xcode → установить Xcode 26.x
brew install --cask android-studio    # 2026.2.3 + SDK
```
- Steam Deck: Linux-сборка Electron (AppImage или директория) с тестами на Deck или в Proton. Kenney Input Prompts содержит иконки кнопок Deck.
- Ссылки: https://www.electronjs.org/ · https://capacitorjs.com/ · https://github.com/ArtyProf/steamworks-ffi-node

## 9. Прочее полезное

```bash
brew install just gh fonttools     # just — task runner (Justfile с командами для агентов), gh — GitHub CLI, fonttools — subsetting шрифтов (pyftsubset)
```
- `pyftsubset font.ttf --unicodes="U+0000-00FF,U+0400-04FF" --flavor=woff2` — урезать шрифт до латиницы и кириллицы.
- `Justfile` в корне: `just dev`, `just test`, `just e2e`, `just assets`, `just sprites`, `just lint-licenses`. Агентам проще помнить одну точку входа.

## 10. Минимальный набор «установить сразу» (одной командой)

```bash
brew install pnpm uv imagemagick vips pngquant oxipng ffmpeg sox basis_universal reuse just
brew install --cask blender tiled inkscape
# + в репо: pnpm install && pnpm exec playwright install chromium webkit
# + вручную: KTX-Software .pkg с GitHub Releases (для KTX2)
```
Ориентировочно ~6–8 ГБ вместе с браузерами Playwright и Blender.
