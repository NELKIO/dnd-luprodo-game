#!/bin/zsh
# usage: ingest_batch.sh <aspect> <dir/name> ...   (names in the order they were generated; downloads taken oldest-first)
root=${0:A:h:h:h}; asp=$1; shift
files=(${(f)"$(ls -tr ~/Downloads/Gemini_Generated_Image* )"})
[[ ${#files} -eq $# ]] || { echo "mismatch: ${#files} downloads vs $# names"; exit 1; }
i=1; for k in "$@"; do python3 $root/tools/ai/ingest.py ${k%/*} ${k#*/} $asp $files[$i] >/dev/null; i=$((i+1)); done
cd $root/assets/src/ai/generated
magick ${^@/%/.png} -resize 450x450 +append $root/.playwright-mcp/sheet.png
