# Загруженные источники правил и их лицензии

Состояние на 2026-12-18. Общий объём папки ≈ 83 МБ. Повторная загрузка: `bash fetch_sources.sh` (закреплённые коммиты)
или `bash fetch_sources.sh latest`. Вложенные `.git` удалены (чтобы не мешать будущему репозиторию проекта);
коммит каждого источника записан в `<папка>/.source_commit`.

> Факты о лицензиях, не юридическая консультация. Подробный разбор — `../00_legal_and_sources.md`.

| Папка | Что это | Размер | Версия / коммит | Лицензия кода | Лицензия контента | Можно ли поставлять в игре |
|---|---|---|---|---|---|---|
| `srd_5.2.1_official/SRD_CC_v5.2.1.pdf` | Официальный SRD 5.2.1 (WotC), 364 стр. | 6,0 МБ | v5.2.1 (опубл. 01.05.2025; PDF от 30.04.2025) | — | **CC-BY-4.0** | да, с атрибуцией |
| `srd_5.2.1_official/converting-to-srd-5.2.1.pdf` | Официальный гайд WotC «Converting to SRD 5.2.1» (5.1 → 5.2.1), 15 стр. | 2,5 МБ | май 2025 | — | © WotC, «Permission granted to print and photocopy this page for personal use» — **не CC** | нет (только справочно) |
| `srd_5.2.1_markdown/` | **Наши** конверсии PDF: `*.raw.txt`, `*.layout.txt` (pdftotext/poppler), `*.pymupdf4llm.clean.md` (pymupdf4llm + удаление колонтитулов) | 4,9 МБ | из PDF выше | — | CC-BY-4.0 (производное SRD) | да, с атрибуцией |
| `your5e_5e-srd-markdown/` | Community Markdown SRD 5.2.1 (github.com/your5e/5e-srd-markdown): `dnd/521/SRD_CC_v5.2.1.md` (чистый, 1 файл), `*.untouched.md`, `markdown/` (1290 файлов по разделам), `obsidian_vault/`; скрипты конвертации | 16 МБ | `f1f5060f…` (2025-10-29) | лицензия на скрипты **не указана** (GitHub: none) | CC-BY-4.0 (текст SRD, атрибуция в README) | текст — да (это SRD); скрипты — не копировать в проект без разрешения автора |
| `5e-bits_5e-srd-api/packages/5e-database/src/2024/en/` | 5e-bits: 25 JSON (Classes, Levels, Features, Subclasses, Spells 339, Monsters 341, Magic-Items, Equipment, Feats, Species, Traits, Backgrounds, Weapon-Mastery-Properties…) | 11 МБ | `eb25d7e5…` (5e-database v7.12.0, 2026-12-17) | **MIT** | SRD 5.2 → CC-BY-4.0 (README 5e-database всё ещё упоминает OGL 1.0a — устаревшая формулировка, относится к 2014-данным) | да (MIT + атрибуция SRD) |
| `open5e_open5e-api/data/v2/wizards-of-the-coast/srd-2024/` | Open5e v2: 33 JSON-фикстуры Django (Spell 339 + SpellCastingOption, Creature 331 + CreatureAction/Attack/Trait, MagicItem, Item, Weapon, Armor, CharacterClass, ClassFeature, Species, Background, Feat, Rule, ConditionDescription…) | 5,1 МБ | `50dbe598…` (ветка staging, v2.3.0+, 2026-12-04) | **Modified MIT** (исключая арт-изображения и SRD-контент третьих лиц) | Document `srd-2024` → license `cc-by-40` | да (код MIT; данные — SRD CC-BY) |
| `foundryvtt_dnd5e/` | Foundry VTT dnd5e system (ветка 6.2.x): `packs/_source/*24` (classes24, spells24, equipment24, feats24, origins24, actors24, monsterfeatures24, content24, tables24) + `rules`, `effects`; код Activities (`module/data/activity`, `module/documents/activity`), Active Effects (`module/data/active-effect`, `module/documents/active-effect.mjs`), `module/data/item`, `module/data/shared`, `config.mjs`, `lang/en.json` | 40 МБ | `be6699bc…` (release 6.1.x → 6.2.x, 2026-12-17) | **MIT** (© Andrew Clayton) | SRD 5.1 и SRD 5.2 — CC-BY-4.0 (README); изображения/ассеты — по отдельным LICENSE | данные SRD — да; код (идеи Activities) — MIT, можно; **иконки/арт — нет** без проверки их лицензий |

## Чего здесь сознательно НЕТ

- **PHB 2024 (рус. PDF, dungeonsanddragons.ru)** — не скачан: текст защищён авторским правом WotC (и переводчика); используем только как справочник терминов. См. `../00_legal_and_sources.md`, `../glossary_ru_en.md`.
- **5etools (5etools-mirror-3/5etools-src)** — код MIT, но данные включают полный непубличный контент PHB/MM/DMG и других книг: **не загружать в проект и не импортировать**.
- **Тексты next.dnd.su / dnd.su** — не копировать (только термины/названия).

## Известные дефекты источников (найдено при работе)

- your5e `SRD_CC_v5.2.1.md` (cleaned): опечатка «wwizareapon» в свойстве Thrown (в PDF и `*.untouched.md` верно).
- Официальный PDF SRD 5.2.1: у **Goblin Boss** не напечатана строка Initiative (ожидаемо +2 (12)).
- 5e-bits 2024: нет стат-блока **Octopus**; формы Vampire/оборотней разнесены на 18 записей; нет Giant Fly (Figurine of Wondrous Power); у Shield пустое время надевания; открытый issue #1592 (Creation, Divine Word, Figurine).
- Open5e srd-2024: нет 5 встроенных стат-блоков (Animated Object, Draconic Spirit, Giant Insect, Otherworldly Steed, Avatar of Death — issue #1017); фильтр `document__key` в API не работает для items/magicitems; условия (conditions) в API — тексты 2014 (документ `core`), брать из SRD 5.2.1 Rules Glossary.

## Own conversions (как получены наши Markdown/текст)

```bash
pdftotext -layout SRD_CC_v5.2.1.pdf SRD_CC_v5.2.1.layout.txt     # poppler: сохраняет колонки
pdftotext        SRD_CC_v5.2.1.pdf SRD_CC_v5.2.1.raw.txt        # поток текста
uv run --with pymupdf4llm python -c "import pymupdf4llm,sys;open('out.md','w').write(pymupdf4llm.to_markdown(sys.argv[1]))" SRD_CC_v5.2.1.pdf
# затем удалены колонтитулы вида "**122** System Reference Document 5.2.1"
```

Сравнение качества:

| Вариант | Заголовки | Таблицы | Стат-блоки | Колонтитулы/переносы | Вердикт |
|---|---|---|---|---|---|
| `pdftotext -raw` | нет | разваливаются | разорваны | есть | только для grep/проверки опечаток PDF |
| `pdftotext -layout` | нет | читаемы глазами | 2 колонки рядом | есть | справочно |
| `pymupdf4llm` (наш) | да (####/#####, без чёткой иерархии) | частично Markdown | средне | убраны | неплохо, но без ручной правки |
| **your5e (community)** | **чёткая иерархия # / ## / ###** | **Markdown-таблицы** | **нормализованы** (таблица характеристик, списки AC/HP/CR) | нет; исправлены мелкие ошибки PDF (список задокументирован) | **лучший; используем как основной текст** |
| oldmanumby/dnd.srd.5.2.1 (не загружен) | по главам/файлам (Obsidian) | да | да | — | альтернатива, лицензия не указана |
| springbov/dndsrd5.2_markdown (не загружен) | marker-конверсия SRD 5.2 (не 5.2.1) | «needs work» | — | — | устарел |
| downfallx/dnd-5e-srd-markdown (не загружен) | SRD 5.2.1 | — | — | — | «NOASSERTION» лицензия на репо |

Атрибуция для любого распространяемого производного (обязательна, дословно, из PDF стр. 1):

> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
