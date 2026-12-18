#!/usr/bin/env bash
# brief.sh PLAN_FILE TASK_ID OUTFILE — извлекает раздел "### Task <ID>:" (ID вида A0, B1, C3, D1) из плана
set -euo pipefail
plan="$1"; id="$2"; out="$3"
awk -v id="$id" '
  /^```/ { infence = !infence }
  !infence && /^#+[ \t]+Task[ \t]+[A-Z][0-9]+/ { intask = ($0 ~ ("^#+[ \t]+Task[ \t]+" id "([^0-9]|$)")) }
  !infence && /^## / && intask && !/^## Task/ { intask = 0 }
  intask { print }
' "$plan" > "$out"
[ -s "$out" ] || { echo "task $id not found" >&2; exit 1; }
echo "$out"
# добавить Global Constraints плана в конец брифа
{ echo; echo "## Global Constraints (из плана — обязательны)"; awk '/^## Global Constraints/{f=1;next} f&&/^---/{exit} f' "$plan"; } >> "$out"
