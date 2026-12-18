#!/bin/zsh
# usage: ingest_batch.sh <marker-file> <aspect> <dir/name> ...
# Takes the Gemini downloads newer than <marker-file> (oldest first), pairs them with the names in generation order.
# Aborts before touching anything if the count differs. Preview sheet: .playwright-mcp/sheet.png
set -euo pipefail
root=${0:A:h:h:h}
[[ $# -ge 3 ]] || { echo "usage: ingest_batch.sh <marker-file> <aspect> <dir/name> ..." >&2; exit 2; }
marker=$1; asp=$2; shift 2
files=("${(@f)$(python3 "$root/tools/ai/dl_list.py" "$marker" $#)}")
[[ ${#files} -eq $# ]] || { echo "ingest_batch.sh: ${#files} files vs $# names" >&2; exit 1; }
i=1
for k in "$@"; do
  python3 "$root/tools/ai/ingest.py" "${k%/*}" "${k#*/}" "$asp" "${files[$i]}"
  i=$((i+1))
done
cd "$root/assets/src/ai/generated"
magick "${(@)^@/%/.png}" -resize 450x450 +append "$root/.playwright-mcp/sheet.png"
