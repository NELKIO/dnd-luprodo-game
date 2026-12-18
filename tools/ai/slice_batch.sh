#!/bin/zsh
# usage: slice_batch.sh grid-NN ...  (in generation order); writes .playwright-mcp/sheet.png preview (4 icons per row)
root=${0:A:h:h:h}
files=(${(f)"$(ls -tr ~/Downloads/Gemini_Generated_Image*)"})
[[ ${#files} -eq $# ]] || { echo "mismatch ${#files} vs $#"; exit 1; }
i=1; names=(); for g in "$@"; do names+=($(python3 $root/tools/ai/slice_grid.py $g $files[$i] | python3 -c "import sys,ast;print(' '.join(ast.literal_eval(sys.stdin.read())))")); i=$((i+1)); done
cd $root/assets/src/ai/generated/icons
magick ${^names/%/.png} -resize 200x200 -background black miff:- | magick montage - -tile 8x -geometry +2+2 $root/.playwright-mcp/sheet.png
