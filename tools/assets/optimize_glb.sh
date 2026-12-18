#!/usr/bin/env bash
# Оптимизация glTF/GLB: tools/assets/optimize_glb.sh <in.gltf|glb> <out.glb> [light]
# По умолчанию: meshopt + webp-текстуры (<=1024 px). Режим "light": без meshopt (только webp, dedup, prune).
set -euo pipefail
in="$1"; out="$2"; mode="${3:-full}"
GT="npx -y @gltf-transform/cli@4.5.1"
mkdir -p "$(dirname "$out")"
if [ "$mode" = "light" ]; then
  $GT optimize "$in" "$out" --compress false --texture-compress webp --texture-size 1024 >/dev/null 2>&1
else
  $GT optimize "$in" "$out" --compress meshopt --texture-compress webp --texture-size 1024 >/dev/null 2>&1
fi
