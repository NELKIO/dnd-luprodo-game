#!/usr/bin/env bash
# Собирает рантайм-ассеты apps/web/public/assets/<pack>/ из assets/vendor/ (оптимизация glb, копия png/hdr/jpg).
# После запуска: node --experimental-strip-types tools/assets/catalog.ts
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
V="$ROOT/assets/vendor"
O="$ROOT/apps/web/public/assets"
OPT="$ROOT/tools/assets/optimize_glb.sh"
JOBS="${JOBS:-4}"
mkdir -p "$O"

# opt_dir <src_dir> <out_dir> <ext: glb|gltf> [egrep по имени файла] : оптимизирует подходящие модели
opt_dir() {
  local src="$1" out="$2" ext="$3" re="${4:-.}"
  mkdir -p "$out"
  find "$src" -maxdepth 1 -type f -name "*.$ext" -print0 | while IFS= read -r -d '' f; do
    b="$(basename "$f")"; echo "$b" | grep -Eq "$re" || continue
    b="${b%.gltf.glb}"; b="${b%.glb}"; b="${b%.gltf}"
    printf '%s\0%s\0' "$f" "$out/$b.glb"
  done | xargs -0 -n2 -P "$JOBS" "$OPT"
}

# KayKit Adventurers: персонажи (с анимациями внутри) + оружие/щиты
A="$V/kaykit-adventurers/addons/kaykit_character_pack_adventures"
opt_dir "$A/Characters/gltf" "$O/kaykit-adventurers/characters" glb
opt_dir "$A/Assets/gltf" "$O/kaykit-adventurers/items" gltf
# KayKit Skeletons
S="$V/kaykit-skeletons/addons/kaykit_character_pack_skeletons"
# Скелеты: оставляем только нужные боевые/общие клипы (иначе >2 МБ); полный набор есть в kaykit-animations
KEEP='^(Idle|Idle_Combat|Walking_A|Walking_B|Running_A|Running_B|Hit_A|Hit_B|Death_A|Death_B|Death_C_Skeletons|Spawn_Ground_Skeletons|Skeletons_Awaken_Standing|Skeletons_Awaken_Floor|1H_Melee_Attack_.*|2H_Melee_Attack_.*|2H_Melee_Idle|1H_Ranged_Shoot|2H_Ranged_Shoot|Spellcast_.*|Block|Block_Hit|Taunt|Dodge_.*|Cheer|Interact|Throw|Unarmed_Idle|Unarmed_Melee_Attack_.*|Use_Item|T-Pose)$'
TMP="$(mktemp -d)"; mkdir -p "$O/kaykit-skeletons/characters"
[ -d "$ROOT/tools/assets/deps/node_modules" ] || (cd "$ROOT/tools/assets/deps" && npm install --no-audit --no-fund)
for f in "$S"/Characters/gltf/*.glb; do
  node "$ROOT/tools/assets/deps/filter_anims.mjs" "$f" "$TMP/$(basename "$f")" "$KEEP" >/dev/null
  "$OPT" "$TMP/$(basename "$f")" "$O/kaykit-skeletons/characters/$(basename "$f")"
done
rm -rf "$TMP"
opt_dir "$S/Assets/gltf" "$O/kaykit-skeletons/items" gltf
# KayKit Character Animations (Rig_Medium; Rig_Large не нужен слайсу)
for f in "$V"/kaykit-animations/x/*/Animations/gltf/Rig_Medium/*.glb; do
  "$OPT" "$f" "$O/kaykit-animations/$(basename "$f")"
done
# KayKit Dungeon Remastered
opt_dir "$V/kaykit-dungeon/addons/kaykit_dungeon_remastered/Assets/gltf" "$O/kaykit-dungeon" glb
# Quaternius UAL Standard (один файл с 43 анимациями; root-motion вариант _RM не берём)
"$OPT" "$V/quaternius-ual/x/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb" "$O/quaternius-ual/UAL1_Standard.glb"
# Quaternius Fantasy Props MegaKit (все)
opt_dir "$V/quaternius-fantasy-props/x/Exports/glTF" "$O/quaternius-fantasy-props" gltf
# Quaternius Medieval Village: только то, что нужно двору/руинам (иначе слишком объёмно)
opt_dir "$V/quaternius-medieval-village/x/Medieval Village MegaKit[Standard]/glTF" "$O/quaternius-medieval-village" \
  gltf '^(Wall_|Floor_|Stairs|Stair_|Door_|DoorFrame|Window_|Corner_|Balcony_|Prop_)'

# Kenney UI (PNG Default)
for p in fantasy-ui-borders ui-pack-adventure; do
  mkdir -p "$O/kenney-$p"; cp -R "$V/kenney-$p/x/PNG/Default/." "$O/kenney-$p/"
done
# Poly Haven
mkdir -p "$O/polyhaven/hdri" "$O/polyhaven/textures"
cp "$V"/polyhaven/hdri/*.hdr "$O/polyhaven/hdri/"
for d in "$V"/polyhaven/textures/*/; do
  t="$(basename "$d")"; mkdir -p "$O/polyhaven/textures/$t"
  cp "$d/${t}_diff_1k.jpg" "$d/${t}_nor_gl_1k.jpg" "$d/${t}_arm_1k.jpg" "$O/polyhaven/textures/$t/"
done
# Габариты скинированных моделей (по исходникам) -> tools/assets/bbox_skinned.json, читается catalog.ts
pairs=()
for f in "$A"/Characters/gltf/*.glb; do pairs+=("kaykit-adventurers/characters/$(basename "$f" .glb).glb=$f"); done
for f in "$S"/Characters/gltf/*.glb; do pairs+=("kaykit-skeletons/characters/$(basename "$f" .glb).glb=$f"); done
for f in "$V"/kaykit-animations/x/*/Animations/gltf/Rig_Medium/*.glb; do pairs+=("kaykit-animations/$(basename "$f")=$f"); done
pairs+=("quaternius-ual/UAL1_Standard.glb=$V/quaternius-ual/x/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb")
[ -f "$V/oga-animated-wolf/wolf_raw.glb" ] && pairs+=("oga-animated-wolf/wolf.glb=$V/oga-animated-wolf/wolf_raw.glb")
node "$ROOT/tools/assets/deps/bbox.mjs" "$ROOT/tools/assets/bbox_skinned.json" "${pairs[@]}"
echo done
