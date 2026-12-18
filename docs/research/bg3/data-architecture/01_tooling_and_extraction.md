# 01. Инструменты и экстракция данных BG3

> Цель: воспроизводимо и **только на чтение** достать из установленной BG3 небольшой текстовый срез
> данных механик и UI для изучения. Сырые данные лежат вне репозитория:
> `/Users/luka/proga/projects/games/_reference/` (см. `_reference/README.md`, «local reference only»).

## 1. Выбор инструмента

| Вариант | Итог |
|---|---|
| **LSLib / Divine** (Norbyte, .NET) | Склонирован как **спецификация форматов** (`_reference/tools/lslib_src`, коммит `6f5f698`, 2026‑03‑31). Собрать Divine на macOS arm64 «как есть» нельзя: `LSLib.csproj` ссылается на `LSLibNative.vcxproj` — это C++/CLI (`<CLRSupport>true</CLRSupport>`, toolset MSVC v145), т.е. Windows-only; плюс `PlatformTarget=x64`. Патчить можно (нативная часть нужна только для LZ4-frame в solid-архивах и Granny), но не понадобилось. |
| **Свой минимальный ридер на Python** | Выбран. `_reference/tools/bg3pak/bg3tool.py` (~500 строк, написан с нуля по исходникам LSLib: `PackageFormat.cs`, `PackageReader.cs`, `Compression.cs`, `LSFReader.cs`, `LSFCommon.cs`, `Localization.cs`). Зависимости: `lz4`, `zstandard` (есть в conda-env `ds`). Pak открываются только `open(path, "rb")`. |

### Кратко о форматах (что реализовано)

- **LSPK v18** (`.pak`): сигнатура `LSPK` в начале файла; заголовок `Version u32=18, FileListOffset u64,
  FileListSize u32, Flags u8, Priority u8, MD5[16], NumParts u16`. Таблица файлов по `FileListOffset`:
  `u32 NumFiles, u32 CompressedSize`, затем LZ4-block со структурами по 272 байта
  (`Name[256], OffsetLo u32, OffsetHi u16, ArchivePart u8, Flags u8, SizeOnDisk u32, UncompressedSize u32`).
  Нижний полубайт `Flags`: 0 none / 1 zlib / 2 LZ4 / 3 zstd. Части многотомных архивов — `Name_N.pak`.
  Маркер удалённого файла: `Offset & 0xFFFFFFFFFFFF == 0xBEEFDEADBEEF`. Solid-архивы (флаг 0x04) в BG3 не встретились.
- **LSF** (`LSOF`, версии 1–7; в игре — v7, «BG3 Patch3»): бинарная форма ресурсного дерева.
  Секции: хэш-таблица имён → узлы (`parent, firstAttribute`) → атрибуты (`type:6 бит, length:26 бит, next, offset`)
  → блок значений → ключи узлов. 33 типа атрибутов (`uint8…int64, fvec*, mat*, FixedString, LSString, guid,
  TranslatedString{handle,version}, TranslatedFSString`). GUID хранятся с перестановкой байт 8–15 (LSLib `bswap_guids`).
  Конвертер пишет LSX (XML) в том же виде, что Divine.
- **LOCA** (`english.loca`): `LOCA, NumEntries, TextsOffset`, записи `Key[64], Version u16, Length u32`, далее UTF‑8 тексты.

### Валидация ридера

- 1126 LSF → LSX сконвертированы, 0 ошибок.
- GUID-перестановка проверена: имя файла тега `Tags/7132eb74-…lsf` совпадает с атрибутом `UUID` внутри.
- Перекрёстная ссылка: `RootTemplate` из `Object.txt` находится как `MapKey` в сконвертированном `RootTemplates/_merged.lsf.lsx`.

## 2. Инвентарь pak-файлов (BG3, сборка с патчами 2026)

Каталог: `…/Baldurs Gate 3/Baldur's Gate 3.app/Contents/Data` (145 GB).

| Pak | Размер | Файлов | Что внутри (для нас) |
|---|---:|---:|---|
| `Shared.pak` | 159 MB | 10 328 | **Ядро механик**: `Public/Shared[Dev]/Stats`, Progressions, ClassDescriptions, Races, Feats, Lists, ActionResourceDefinitions, RootTemplates, Tags, thoth-скрипты условий, общие Osiris-цели и диалоги |
| `Gustav.pak` | 13.1 GB | 136 038 | Кампания (GustavDev = основная игра): уровни, диалоги (≈350 MB lsj), Osiris, таймлайны; stats/шаблоны кампании |
| `GustavX.pak` | 185 MB | 5 013 | Поздние патчи: правки stats, прогрессий, интерраптов (`Public/GustavX`, `HonourX`) |
| `Game.pak` | 1.1 GB | 29 293 | **UI**: 345 XAML (NoesisGUI) + 2.1 GB текстур DDS, thoth/anubis скрипты (AI) |
| `Engine.pak` | 6 MB | 815 | Движковые ассеты, профили ввода (`PlayerProfiles/*.json`) |
| `Localization/English.pak` | 14 MB | 9 | `english.loca` (31 MB текста) |
| `Models/Textures*/VirtualTextures*/SharedSounds/Voice/…` | ~120 GB | — | Ассеты — **не трогали** |

Порядок загрузки модулей stats (поздний перекрывает ранний):
`Shared → SharedDev → Gustav → GustavDev → GustavX`; `Honour/HonourX` — оверрайды только для режима Honour
(в анализе исключены).

## 3. Что извлечено (итого ≈146 MB, из них 18 MB — списки файлов)

| Категория | Источник | Объём |
|---|---|---:|
| Stats `.txt` (157 файлов) + схема `Structure/Modifiers.txt`, `ValueLists.txt` | Shared, Gustav, GustavX | ~12 MB |
| Определения `.lsx/.lsf` (Progressions, ClassDescriptions, Races, Feats, Lists, ActionResource*, DefaultValues, Backgrounds, Origins, Gods, DifficultyClasses, EquipmentTypes, Ruleset, TooltipExtras, ErrorDescriptions, Levelmaps, Shapeshift, Tags, AI…) | те же | ~20 MB |
| RootTemplates `_merged.lsf` → LSX (предметы, персонажи, **поверхности**) | Shared, SharedDev, Gustav, GustavDev | ~74 MB LSX |
| thoth-скрипты условий (`CommonConditions.khn` и др.) | Shared, Game | <1 MB |
| Osiris goals: общие системы (Shared/SharedDev, 135 шт.) + 2 примера кампании | Shared, Gustav | 2.6 MB |
| Диалоги-примеры `.lsj`: 3 из кампании (в т.ч. с проверкой навыка) + 1 общий, `DialogVariables.lsx` | Gustav, Shared | 0.3 MB |
| UI: все XAML (кроме PhotoMode), `GUI/metadata.lsf` | Game | 23 MB |
| Локализация: только строки, на которые ссылаются извлечённые данные (33 890 строк) | English.pak (в памяти) | 3 MB |

Не извлекалось: текстуры, модели, звук, видео, уровни, таймлайны, основная масса диалогов и флагов кампании.

## 4. Команды для повторной экстракции

```bash
# 0) окружение: python3 c пакетами lz4 и zstandard
python3 -c "import lz4, zstandard"           # проверка
cd /Users/luka/proga/projects/games/_reference/tools/bg3pak

# 1) списки файлов любого pak (TSV: размер, размер_на_диске, флаги, путь)
D="/Users/luka/Library/Application Support/Steam/steamapps/common/Baldurs Gate 3/Baldur's Gate 3.app/Contents/Data"
python3 -I bg3tool.py list "$D/Shared.pak" --sizes > ../../bg3_unpacked/_filelists/Shared.tsv

# 2) вся выборочная экстракция (dry-run покажет объём по каждому pak)
bash extract_reference.sh --dry-run
bash extract_reference.sh            # extract + LSF->LSX (--delete-lsf) + фильтрованная локализация

# 3) аналитика
cd /Users/luka/proga/projects/games/_reference
python3 -I tools/bg3pak/analyze_stats.py bg3_unpacked analysis   # stats_report.txt, stats_resolved.json
python3 -I tools/bg3pak/analyze_ui.py bg3_unpacked/Game analysis/ui_report.txt

# 4) точечный просмотр записи с цепочкой using
python3 -I tools/bg3pak/show_entry.py analysis/stats_resolved.json Projectile_Fireball HOLD_PERSON
python3 -I tools/bg3pak/show_entry.py analysis/stats_resolved.json --grep 'NAME=^Interrupt_Smite' 20
python3 -I tools/bg3pak/show_entry.py analysis/stats_resolved.json --grep 'Boosts=UnlockInterrupt' 20   # поиск по полю

# 5) отдельные операции
python3 -I bg3tool.py extract "$D/Gustav.pak" ../../bg3_unpacked/Gustav --glob 'Mods/Gustav/Story/Dialogs/Act1/Goblin/*.lsj' --max-bytes 50000000
python3 -I bg3tool.py lsf2lsx path/to/file_or_dir [--delete-lsf]
python3 -I bg3tool.py loca2tsv english.loca out.tsv
```

Особенности: `--glob` — fnmatch по полному пути внутри pak (`*` матчит и `/`); `--max-bytes` — защитный лимит;
пути с `..` отклоняются. Переменные `BG3_DATA`/`BG3_OUT` переопределяют каталоги.

## 5. Раскладка результата

```
_reference/
  README.md                      ← «local reference only, do not redistribute»
  tools/bg3pak/*.py|*.sh         ← наши скрипты
  tools/lslib_src/               ← LSLib (MIT) как справка по форматам
  bg3_unpacked/<Pak>/<путь в pak>  ← Shared/, Gustav/, GustavX/, Game/, Engine/
  bg3_unpacked/Localization/english_referenced.tsv
  analysis/stats_report.txt, stats_resolved.json, ui_report.txt
```

## 6. Правовая гигиена

- Игра куплена владельцем; данные используются только как локальный референс архитектуры.
- В репозиторий проекта попадают только наши выводы, типы и короткие цитаты (по несколько строк) для иллюстрации.
- Имена, тексты, числа баланса Larian в контент нашей игры **не переносим**; механики D&D берём из SRD 5.2 (CC‑BY‑4.0).
