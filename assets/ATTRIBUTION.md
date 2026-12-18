# Атрибуция сторонних ассетов

Сторонние ассеты из таблицы ниже — CC0 1.0 (Public Domain; атрибуция не обязательна, но ведётся), кроме волка CoinCoin — CC-BY 4.0 (кредит в титрах игры обязателен). ИИ-арт проекта — отдельный раздел внизу (CC0 1.0). Тексты лицензий (проверены на страницах паков 2026-12-18) — в `assets/LICENSES/<пак>.txt`.
Колонка «Файлы» — маски путей относительно `apps/web/public/assets/`; `tools/assets/catalog.ts` падает, если рантайм-файл не подходит ни под одну маску.
Исходные архивы лежат в `assets/vendor/` (в git не входят), рецепт загрузки — `tools/assets/fetch_packs.sh`.

| Пак | Автор | URL | Лицензия | Файлы |
|---|---|---|---|---|
| KayKit Character Pack: Adventurers 1.0 | Kay Lousberg | https://kaylousberg.itch.io/kaykit-adventurers · https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 | CC0-1.0 | `kaykit-adventurers/characters/*.glb`, `kaykit-adventurers/items/*.glb` |
| KayKit Character Pack: Skeletons 1.0 | Kay Lousberg | https://kaylousberg.itch.io/kaykit-skeletons · https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 | CC0-1.0 | `kaykit-skeletons/characters/*.glb` (набор анимаций урезан), `kaykit-skeletons/items/*.glb` |
| KayKit Character Animations 1.1 (Rig_Medium) | Kay Lousberg | https://kaylousberg.itch.io/kaykit-character-animations | CC0-1.0 | `kaykit-animations/*.glb` |
| KayKit Dungeon Remastered 1.0 | Kay Lousberg | https://kaylousberg.itch.io/kaykit-dungeon-remastered · https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 | CC0-1.0 | `kaykit-dungeon/*.glb` |
| Universal Animation Library [Standard] | Quaternius | https://quaternius.itch.io/universal-animation-library | CC0-1.0 | `quaternius-ual/*.glb` |
| Fantasy Props MegaKit [Standard] | Quaternius | https://quaternius.itch.io/fantasy-props-megakit | CC0-1.0 | `quaternius-fantasy-props/*.glb` |
| Medieval Village MegaKit [Standard] (подмножество: Wall/Floor/Stairs/Door/Window/Corner/Balcony/Prop) | Quaternius | https://quaternius.itch.io/medieval-village-megakit | CC0-1.0 | `quaternius-medieval-village/*.glb` |
| Fantasy UI Borders 1.0 | Kenney | https://kenney.nl/assets/fantasy-ui-borders | CC0-1.0 | `kenney-fantasy-ui-borders/**` |
| UI Pack: Adventure 1.1 | Kenney | https://kenney.nl/assets/ui-pack-adventure | CC0-1.0 | `kenney-ui-pack-adventure/**` |
| [Animated] Wolf (low-poly-wolf; FBX -> GLB, клипы переименованы) | CoinCoin | https://opengameart.org/content/animated-wolf | CC-BY-4.0 (нужна атрибуция в титрах) | `oga-animated-wolf/*.glb` |
| Poly Haven HDRI: Kloofendal Overcast (Pure Sky), 2k | Greg Zaal | https://polyhaven.com/a/kloofendal_overcast_puresky | CC0-1.0 | `polyhaven/hdri/kloofendal_overcast_puresky_2k.hdr` |
| Poly Haven HDRI: Qwantani Dusk 2 (Pure Sky), 2k | Greg Zaal, Jarod Guest | https://polyhaven.com/a/qwantani_dusk_2_puresky | CC0-1.0 | `polyhaven/hdri/qwantani_dusk_2_puresky_2k.hdr` |
| Poly Haven texture: Cobblestone 01, 1k | Rob Tuytel | https://polyhaven.com/a/cobblestone_01 | CC0-1.0 | `polyhaven/textures/cobblestone_01/*.jpg` |
| Poly Haven texture: Monastery Stone Floor, 1k | Amal Kumar | https://polyhaven.com/a/monastery_stone_floor | CC0-1.0 | `polyhaven/textures/monastery_stone_floor/*.jpg` |
| Poly Haven texture: Castle Wall Slates, 1k | Rob Tuytel | https://polyhaven.com/a/castle_wall_slates | CC0-1.0 | `polyhaven/textures/castle_wall_slates/*.jpg` |
| Poly Haven texture: Castle Brick 07, 1k | Rob Tuytel | https://polyhaven.com/a/castle_brick_07 | CC0-1.0 | `polyhaven/textures/castle_brick_07/*.jpg` |
| Poly Haven texture: Mossy Brick, 1k | Amal Kumar | https://polyhaven.com/a/mossy_brick | CC0-1.0 | `polyhaven/textures/mossy_brick/*.jpg` |
| Poly Haven texture: Brown Planks 03, 1k | Rob Tuytel | https://polyhaven.com/a/brown_planks_03 | CC0-1.0 | `polyhaven/textures/brown_planks_03/*.jpg` |
| Poly Haven texture: Dirt, 1k | Charlotte Baglioni | https://polyhaven.com/a/dirt | CC0-1.0 | `polyhaven/textures/dirt/*.jpg` |
| Poly Haven texture: White Plaster Rough 01, 1k | Rob Tuytel | https://polyhaven.com/a/white_plaster_rough_01 | CC0-1.0 | `polyhaven/textures/white_plaster_rough_01/*.jpg` |

Модификации: glb прогнаны через `@gltf-transform/cli` 4.5.1 (`optimize`: meshopt, webp-текстуры ≤1024 px); у KayKit Skeletons оставлены только боевые/общие клипы. Геометрия и материалы не менялись.

## Обязательные кредиты (CC-BY)

Формат строки: `название — автор — лицензия — URL` (для экрана титров).

- [Animated] Wolf — CoinCoin — CC-BY-4.0 — https://opengameart.org/content/animated-wolf
- System Reference Document 5.2.1 (SRD 5.2.1) — Wizards of the Coast LLC — CC-BY-4.0 — https://www.dndbeyond.com/srd

## AI-generated art (ИИ-арт проекта)

- Лицензия: CC0 1.0 Universal — проект посвящает ИИ-арт общественному достоянию в той мере, в какой на него вообще существуют какие-либо права.
- Файлы: `art/portraits/**`, `art/standees/**`, `art/panels/**`, `art/icons/**`, `art/index.json` (относительно `apps/web/public/assets/`); исходники — `assets/src/ai/generated/` (в git не входят).
- Генераторы: Google Gemini (веб-приложение, генерация изображений) и agy-pool hydro. Дата генерации: 2026-12-18.
- Происхождение каждого изображения (промпт, инструмент, модель, число попыток, дата, sha256 исходника): `assets/src/ai/prompts/accepted.json`; воспроизведение — `tools/ai/README.md`.
- Условия использования выходных данных у провайдеров (Google Gemini, agy) владельцу ещё предстоит подтвердить; до этого статус остаётся предварительным.

## UI-кит (`@luprodo/ui`): шрифты и пиксельные рамки

Шрифты — SIL Open Font License 1.1; подмножества latin + cyrillic в woff2 из Google Fonts, текст лицензии лежит рядом с файлами (`fonts/<семейство>/OFL.txt`). Загрузка — `packages/ui/scripts/fetch-fonts.sh`. Файлы шрифтов не менялись, кроме кириллического подмножества Pixelify Sans (см. ниже).

| Шрифт | Автор | URL | Лицензия | Файлы |
|---|---|---|---|---|
| Golos Text | Alexandra Korolkova, Vitaly Kuzmin (Paratype) | https://fonts.google.com/specimen/Golos+Text | OFL-1.1 | `fonts/golos-text/*` |
| Cormorant Garamond | Christian Thalmann (Catharsis Fonts) | https://fonts.google.com/specimen/Cormorant+Garamond | OFL-1.1 | `fonts/cormorant-garamond/*` |
| Forum | Denis Masharov | https://fonts.google.com/specimen/Forum | OFL-1.1 | `fonts/forum/*` |
| Alegreya | Juan Pablo del Peral (Huerta Tipográfica) | https://fonts.google.com/specimen/Alegreya | OFL-1.1 | `fonts/alegreya/*` |
| Russo One | Jovanny Lemonad | https://fonts.google.com/specimen/Russo+One | OFL-1.1 | `fonts/russo-one/*` |
| Rubik | Hubert & Fischer; кириллица — Cyreal | https://fonts.google.com/specimen/Rubik | OFL-1.1 | `fonts/rubik/*` |
| Press Start 2P | CodeMan38 | https://fonts.google.com/specimen/Press+Start+2P | OFL-1.1 | `fonts/press-start-2p/*` |
| Pixelify Sans | Stefie Justprince | https://fonts.google.com/specimen/Pixelify+Sans | OFL-1.1 | `fonts/pixelify-sans/*` |
| Caveat | Impallari Type | https://fonts.google.com/specimen/Caveat | OFL-1.1 | `fonts/caveat/*` |
| Literata | TypeTogether | https://fonts.google.com/specimen/Literata | OFL-1.1 | `fonts/literata/*` |

Пиксельные рамки раскладки `pixel` (`packages/ui/src/theme/assets/pixel-frame-fill.png`, `pixel-frame-active-fill.png`, `pixel-tip-fill.png`) — производные от Kenney Fantasy UI Borders 1.0 (CC0-1.0, строка в таблице выше): `Border/panel-border-014.png` и `Border/panel-border-011.png`, перекрашены (#FFF0CE, #B9ED73) и с залитой серединой (#221D36). Остальные рамки и текстуры UI-кита (камень, кожа, пергамент, бронза, латунь) — собственные SVG проекта в CSS-переменных раскладок, CC0.

Pixelify Sans: в шрифте нет кириллических «О» (U+041E) и «П» (U+041F), поэтому `fonts/pixelify-sans/pixelify-sans-cyrillic.woff2` пересобран из полного шрифта google/fonts. В cmap добавлены ссылки на совпадающие по форме глифы «O» и «Π». Скрипт: `packages/ui/scripts/patch-pixelify.py`. Это разрешено OFL 1.1: у шрифта нет Reserved Font Name.
