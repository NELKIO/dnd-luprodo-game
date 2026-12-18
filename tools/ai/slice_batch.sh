#!/bin/zsh
# usage: slice_batch.sh <marker-file> grid-NN ...   (in generation order). Preview: .playwright-mcp/sheet.png
set -euo pipefail
root=${0:A:h:h:h}
[[ $# -ge 2 ]] || { echo "usage: slice_batch.sh <marker-file> grid-NN ..." >&2; exit 2; }
marker=$1; shift
files=("${(@f)$(python3 "$root/tools/ai/dl_list.py" "$marker" $#)}")
[[ ${#files} -eq $# ]] || { echo "slice_batch.sh: ${#files} files vs $# grids" >&2; exit 1; }
i=1; names=()
for g in "$@"; do
  out=$(python3 "$root/tools/ai/slice_grid.py" "$g" "${files[$i]}")
  names+=(${(f)"$(python3 -c 'import sys,ast;print("\n".join(ast.literal_eval(sys.stdin.read())))' <<<"$out")"})
  i=$((i+1))
done
cd "$root/assets/src/ai/generated/icons"
magick "${(@)^names/%/.png}" -resize 200x200 +append "$root/.playwright-mcp/sheet.png"
