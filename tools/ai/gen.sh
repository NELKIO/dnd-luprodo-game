#!/bin/zsh
# usage: gen.sh <acct> <dir> <name> <prompt>   (one image per call, agy-helium / gemini-helium-xhigh). Keeps the agy exit code; log in .playwright-mcp/agy-logs/.
set -euo pipefail
[[ $# -eq 4 ]] || { echo "usage: gen.sh <acct> <dir> <name> <prompt>" >&2; exit 2; }
acct=$1; dir=$2; name=$3; prompt=$4
root=${0:A:h:h:h}
out="$root/assets/src/ai/generated/$dir"
log="$root/.playwright-mcp/agy-logs/${dir}__${name}.log"
mkdir -p "$out" "${log:h}"
cd "$out"
set +e
agy-pool run "$acct" -m gemini-helium-xhigh --dangerously-skip-permissions --print-timeout 300s -p "Generate ONE image with your image generation tool: $prompt. Save it in the current directory as $name.png. Then print the absolute path and pixel size." 2>&1 | tee "$log"
rc=${pipestatus[1]}
set -e
if [[ $rc -ne 0 ]]; then echo "gen.sh: agy-pool exited with $rc (log: $log)" >&2; exit "$rc"; fi
[[ -f "$out/$name.png" ]] || { echo "gen.sh: agy-pool exited 0 but $name.png was not produced (log: $log)" >&2; exit 3; }
