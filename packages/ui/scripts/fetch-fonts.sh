#!/usr/bin/env bash
# Скачивает шрифты UI-кита (SIL OFL 1.1, с кириллицей) в apps/web/public/assets/fonts/<slug>/:
# подмножества latin и cyrillic (woff2) из Google Fonts и текст лицензии OFL.txt из github.com/google/fonts.
# Подключение — packages/ui/src/theme/fonts.css; атрибуция — assets/ATTRIBUTION.md.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
OUT="$ROOT/apps/web/public/assets/fonts"
UA="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"

# slug | запрос css2 | каталог в google/fonts/ofl
FONTS=(
  "golos-text|Golos+Text:wght@400..900|golostext"
  "cormorant-garamond|Cormorant+Garamond:wght@500..700|cormorantgaramond"
  "forum|Forum|forum"
  "alegreya|Alegreya:wght@400..900|alegreya"
  "russo-one|Russo+One|russoone"
  "rubik|Rubik:wght@300..900|rubik"
  "press-start-2p|Press+Start+2P|pressstart2p"
  "pixelify-sans|Pixelify+Sans:wght@400..700|pixelifysans"
  "caveat|Caveat:wght@400..700|caveat"
  "literata|Literata:opsz,wght@7..72,400..700|literata"
)

# Аргументы — slug'и, которые нужно (пере)скачать; без аргументов — все.
for spec in "${FONTS[@]}"; do
  if [[ $# -gt 0 && ! " $* " == *" ${spec%%|*} "* ]]; then continue; fi
  IFS='|' read -r slug query ofl <<<"$spec"
  mkdir -p "$OUT/$slug"
  css="$(curl -fsS -A "$UA" "https://fonts.googleapis.com/css2?family=$query&display=swap")"
  for subset in latin cyrillic; do
    url="$(printf '%s\n' "$css" | awk -v s="/* $subset */" '$0==s{f=1;next} f&&/src: url/{match($0,/https:[^)]*/);print substr($0,RSTART,RLENGTH);exit}')"
    if [[ -z "$url" ]]; then echo "no $subset subset for $slug" >&2; exit 1; fi
    curl -fsS -o "$OUT/$slug/$slug-$subset.woff2" "$url"
  done
  curl -fsS -o "$OUT/$slug/OFL.txt" "https://raw.githubusercontent.com/google/fonts/main/ofl/$ofl/OFL.txt"
  echo "ok $slug"
done

# У Pixelify Sans нет кириллических «О» и «П»: кириллическое подмножество пересобирается из полного шрифта.
if [[ $# -eq 0 || " $* " == *" pixelify-sans "* ]]; then python3 "$ROOT/packages/ui/scripts/patch-pixelify.py"; fi
