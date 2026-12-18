# Скрипты генерации индексов (ресерч 2026-12-18)

Одноразовые Python-скрипты, которыми построены CSV-индексы в `docs/research/rules/`. Сохранены для воспроизводимости;
это не продакшен-импортёр (его пишем в `tools/rules-import` на TypeScript — см. `../../README.md` §3).
Часть скриптов содержит абсолютные пути (`/tmp/luprodo_rules_scripts/...`, `/Users/...`) — перед запуском поправить.
Запуск: `python3 -I <script> ...` (без сторонних пакетов), `pdf2md.py` — через `uv run --with pymupdf4llm`.

| Скрипт | Что делает | Результат |
|---|---|---|
| `pdf2md.py` | PDF SRD → Markdown (pymupdf4llm) | `../srd_5.2.1_markdown/SRD_CC_v5.2.1.pymupdf4llm.clean.md` (после удаления колонтитулов) |
| `monsters_csv.py` | парсит стат-блоки из your5e Markdown, сверяет с 5e-bits/Open5e (args: md, 5e-bits Monsters.json, Open5e Creature.json, out.csv) | `../../08_monsters_index.csv` (затем пост-обработка HP призывов) |
| `spells_parse.py`, `spells_build.py`, `summ_*.json` | парсинг заклинаний из SRD Markdown, сверка с 5e-bits/Open5e, извлечение урона/спасбросков/зон; `summ_*.json` — собственные краткие пересказы | `../../spells_index.csv`; отчёты `spells_build_report.txt`, `spells_crosscheck.txt` |
| `parse_magic_items.py`, `dump_mi.py`, `build_mi_csv.py`, `mi_ru.py`, `cmp_mi.py` | парсинг магпредметов, собственные RU-пересказы, сверка с датасетами | `../../magic_items_index.csv` |
| `cmp_origins.py`, `cmp_weapons.py` | сверка видов/предысторий/feats и оружия/доспехов/мастерства между SRD и датасетами | отчёты в `05`/`06` |
| `foundry_spells.py` | сверка `spells24` Foundry со SRD (нашёл лишнее Arcane Vigor — не SRD) | отчёт в `07` |
| `catalog/build_catalog.py`, `catalog/compact_supp.py`, `catalog/sum_*.py` | сборка каталога полного контента 2024: метаданные next.dnd.su (кэш в `/tmp`, не сохранён) + SRD 5.2.1 (5e-bits) + bg3.wiki; `sum_*.py` — наши краткие пересказы | `../../11_full_content_catalog.md` §8, `../../{spells_full,feats,subclasses,species,backgrounds}_index.csv` |
