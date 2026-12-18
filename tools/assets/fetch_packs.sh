#!/usr/bin/env bash
# Рецепт повторной загрузки исходных CC0-паков в assets/vendor/ (gitignored).
# Скачанное - недоверенные данные: ничего оттуда не выполняем, только распаковываем.
# Использование: tools/assets/fetch_packs.sh [github|polyhaven|all]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
V="$ROOT/assets/vendor"
mkdir -p "$V"
what="${1:-all}"

github() {
  # KayKit: зеркала на GitHub (CC0)
  [ -d "$V/kaykit-adventurers" ] || { git clone --depth 1 -q https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 "$V/kaykit-adventurers"; rm -rf "$V/kaykit-adventurers/.git"; }
  [ -d "$V/kaykit-skeletons" ] || { git clone --depth 1 -q https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 "$V/kaykit-skeletons"; rm -rf "$V/kaykit-skeletons/.git"; }
  [ -d "$V/kaykit-dungeon" ] || { git clone --depth 1 -q https://github.com/KayKit-Game-Assets/KayKit-Dungeon-Remastered-1.0 "$V/kaykit-dungeon"; rm -rf "$V/kaykit-dungeon/.git"; }
}

polyhaven() {
  # Poly Haven (CC0) через публичный API: 2 HDRI 2k + 8 PBR-наборов 1k (diff, nor_gl, arm)
  local UA="asset-fetch/1.0"
  mkdir -p "$V/polyhaven/hdri" "$V/polyhaven/textures"
  for h in kloofendal_overcast_puresky qwantani_dusk_2_puresky; do
    [ -f "$V/polyhaven/hdri/${h}_2k.hdr" ] || curl -sfL -A "$UA" -o "$V/polyhaven/hdri/${h}_2k.hdr" \
      "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/${h}_2k.hdr"
  done
  for t in cobblestone_01 monastery_stone_floor castle_wall_slates castle_brick_07 mossy_brick brown_planks_03 dirt white_plaster_rough_01; do
    mkdir -p "$V/polyhaven/textures/$t"
    curl -sfL -A "$UA" "https://api.polyhaven.com/files/$t" -o "$V/polyhaven/textures/$t/files.json"
    for m in Diffuse nor_gl arm; do
      u=$(python3 -I -c "import json,sys; d=json.load(open(sys.argv[1])); print(d[sys.argv[2]]['1k']['jpg']['url'])" "$V/polyhaven/textures/$t/files.json" "$m")
      [ -f "$V/polyhaven/textures/$t/$(basename "$u")" ] || curl -sfL -A "$UA" -o "$V/polyhaven/textures/$t/$(basename "$u")" "$u"
    done
  done
}

manual_note() {
cat <<'NOTE'
Паки с itch.io / kenney.nl (CC0) качаются через страницу «name your price»
(вводим $0 / "No thanks, just take me to the downloads"); прямые URL подписаны и живут ~60 с:
  kaykit-animations           https://kaylousberg.itch.io/kaykit-character-animations   (Free 1.1)
  quaternius-ual              https://quaternius.itch.io/universal-animation-library    (Standard)
  quaternius-fantasy-props    https://quaternius.itch.io/fantasy-props-megakit          (Standard)
  quaternius-medieval-village https://quaternius.itch.io/medieval-village-megakit       (Standard)
  kenney-fantasy-ui-borders   https://kenney.nl/assets/fantasy-ui-borders  (Continue without donating)
  kenney-ui-pack-adventure    https://kenney.nl/assets/ui-pack-adventure
Распаковать каждый zip в assets/vendor/<pack>/x/ (отдельная новая папка).
NOTE
}

case "$what" in
  github) github ;;
  polyhaven) polyhaven ;;
  all) github; polyhaven; manual_note ;;
  *) echo "usage: $0 [github|polyhaven|all]"; exit 2 ;;
esac
# Волк: OpenGameArt "[Animated] Wolf" (CoinCoin, CC-BY 4.0). Исходник FBX -> GLB через Blender:
#   curl -sL -o pack.zip https://opengameart.org/sites/default/files/low-poly-wolf.zip; unzip pack.zip -d assets/vendor/oga-animated-wolf/x
#   blender -b --python-expr "import bpy;bpy.ops.wm.read_factory_settings(use_empty=True);bpy.ops.import_scene.fbx(filepath='x/source/loup.fbx');bpy.ops.export_scene.gltf(filepath='wolf_raw.glb',export_format='GLB',export_animation_mode='ACTIONS')"
#   node tools/assets/deps/rename_anims.mjs wolf_raw.glb tmp.glb && tools/assets/optimize_glb.sh tmp.glb apps/web/public/assets/oga-animated-wolf/wolf.glb
