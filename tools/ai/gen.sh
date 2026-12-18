#!/bin/zsh
# usage: gen.sh <acct> <dir> <name> <prompt>   (one image per call, agy-hydro)
acct=$1; dir=$2; name=$3; prompt=$4
root=${0:A:h:h:h}
cd "$root/assets/src/ai/generated/$dir" || exit 1
agy-pool run $acct -m hydro --dangerously-skip-permissions --print-timeout 300s -p "Generate ONE image with your image generation tool: $prompt. Save it in the current directory as $name.png. Then print the absolute path and pixel size." 2>&1 | tail -5
