#!/bin/zsh
# One image per call via Gemini Helium XHigh. Keep the agy exit code and log.
set -euo pipefail
[[ $# -eq 3 || $# -eq 4 ]] || { echo "usage: gen.sh [acct] <dir> <name> <prompt>" >&2; exit 2; }
acct=trial
if [[ $# -eq 4 ]]; then acct=${1:-trial}; shift; fi
dir=$1; name=$2; prompt=$3
root=${0:A:h:h:h}
out="$root/assets/src/ai/generated/$dir"
log="$root/.playwright-mcp/agy-logs/${dir}__${name}.log"
mkdir -p "$out" "${log:h}"
cd "$out"
set +e
agy-pool run "$acct" -m helium-xhigh --mode accept-edits --print-timeout 300s -p "Generate ONE image with your image generation tool: $prompt. Save it in the current directory as $name.png. Then print the absolute path and pixel size." 2>&1 | tee "$log"
rc=${pipestatus[1]}
set -e
if [[ $rc -ne 0 ]]; then echo "gen.sh: agy-pool exited with $rc (log: $log)" >&2; exit "$rc"; fi
[[ -f "$out/$name.png" ]] || { echo "gen.sh: agy-pool exited 0 but $name.png was not produced (log: $log)" >&2; exit 3; }
