#!/usr/bin/env bash
# Re-download the rules datasets into this folder (docs/research/rules/sources).
# Pinned commits below = state used for the research of 2026-12-18. Pass "latest" to fetch HEAD instead.
# Usage: bash fetch_sources.sh [latest]
set -euo pipefail
cd "$(dirname "$0")"
MODE="${1:-pinned}"

sparse_clone () {   # repo dir branch commit paths...
  local repo="$1" dir="$2" branch="$3" commit="$4"; shift 4
  rm -rf "./${dir:?}"
  git clone --depth 1 --filter=blob:none --sparse --branch "$branch" "https://github.com/$repo.git" "$dir"
  git -C "$dir" sparse-checkout set --no-cone "$@"
  if [ "$MODE" = "pinned" ]; then
    git -C "$dir" fetch --depth 1 origin "$commit" && git -C "$dir" checkout -q "$commit"
  fi
  git -C "$dir" rev-parse HEAD > "$dir/.source_commit"
  rm -rf "./${dir:?}/.git"          # keep the parent repo free of nested git repos
}

# 1. Official SRD 5.2.1 (CC-BY-4.0) + WotC conversion guide
mkdir -p srd_5.2.1_official
curl -fsSL -o srd_5.2.1_official/SRD_CC_v5.2.1.pdf https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf
curl -fsSL -o srd_5.2.1_official/converting-to-srd-5.2.1.pdf https://media.dndbeyond.com/compendium-images/srd/guide/converting-to-srd-5.2.1.pdf

# 2. 5e-bits (MIT code; data = SRD content) — 2024 data only
sparse_clone 5e-bits/5e-srd-api 5e-bits_5e-srd-api main eb25d7e5bd1504a0df58d0ef959fd61f5edcc2f1 \
  '/packages/5e-database/src/2024/' '/packages/5e-database/LICENSE.md' '/packages/5e-database/README.md' \
  '/packages/5e-database/CHANGELOG.md' '/LICENSE*' '/README.md'

# 3. Open5e (modified MIT; SRD data CC-BY-4.0) — srd-2024 document only
sparse_clone open5e/open5e-api open5e_open5e-api staging 50dbe59810ddfeed79b74ee8b434f57202f09ef5 \
  '/data/v2/wizards-of-the-coast/srd-2024/' '/data/v2/wizards-of-the-coast/Publisher.json' \
  '/data/v2/License.json' '/data/v2/GameSystem.json' '/LICENSE.md' '/README.md'

# 4. Foundry VTT dnd5e system (MIT code; SRD 5.1/5.2 content CC-BY-4.0) — 2024 packs + Activity model code
sparse_clone foundryvtt/dnd5e foundryvtt_dnd5e 6.2.x be6699bcd1b6ff405dcf245d71dccd6738c1235e \
  '/packs/_source/*24/' '/packs/_source/rules/' '/packs/_source/effects/' '/module/data/activity/' \
  '/module/documents/activity/' '/module/config.mjs' '/module/data/item/' \
  '/module/data/shared/' '/module/data/active-effect/' '/module/documents/active-effect.mjs' '/LICENSE.txt' '/README.md' \
  '/system.json' '/lang/en.json' '/CHANGELOG.md'

# 5. your5e/5e-srd-markdown (community Markdown of SRD 5.2.1; content CC-BY-4.0) — keep dnd/521 only
rm -rf your5e_5e-srd-markdown
git clone --depth 1 https://github.com/your5e/5e-srd-markdown.git your5e_5e-srd-markdown
git -C your5e_5e-srd-markdown rev-parse HEAD > your5e_5e-srd-markdown/.source_commit
rm -rf your5e_5e-srd-markdown/.git your5e_5e-srd-markdown/dnd/51 your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.pdf

# 6. Own conversions of the official PDF (needs poppler + uv)
mkdir -p srd_5.2.1_markdown
pdftotext -layout srd_5.2.1_official/SRD_CC_v5.2.1.pdf srd_5.2.1_markdown/SRD_CC_v5.2.1.layout.txt
pdftotext srd_5.2.1_official/SRD_CC_v5.2.1.pdf srd_5.2.1_markdown/SRD_CC_v5.2.1.raw.txt
echo "Done. For the pymupdf4llm Markdown see SOURCES_AND_LICENSES.md (section 'Own conversions')."
