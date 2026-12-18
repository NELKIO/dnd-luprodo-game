#!/bin/zsh
# Creates the batch-start marker (default .playwright-mcp/batch.marker) before downloading. gemini_js.py does this too.
set -euo pipefail
root=${0:A:h:h:h}
marker=${1:-"$root/.playwright-mcp/batch.marker"}
mkdir -p "${marker:h}"; touch "$marker"; echo "$marker"
