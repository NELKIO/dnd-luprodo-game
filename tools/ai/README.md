# tools/ai: art pipeline

- `jobs.py` builds the prompt queue `assets/src/ai/prompts/queue.json` (character blocks, style prefixes, negatives). Character blocks must follow `assets/src/ai/style_guide.md` (uniform rule).
- Generators: `worker.py` + `gen.sh` (agy-pool hydro, `python3 tools/ai/worker.py <acct> [k/m]`) or Gemini web in a browser (manual: "Create an image: <prompt>", download, crop off the corner watermark, save as `assets/src/ai/generated/<dir>/<name>.png`).
- `accept.py <dir> <name> <tool> <attempts>` records an approved image (prompt taken from queue.json) in `assets/src/ai/prompts/accepted.json` (tool: `agy-hydro` | `gemini-web`).
- `finish.py` builds runtime webp, `apps/web/public/assets/art/index.json` and the per-dir yaml from accepted.json.
- `assets/src/ai/generated/` is gitignored (sources); only runtime webp and prompts are committed.

Gemini icon grids: `jobs.py` also writes `prompts/grids.json` (9 grids of 2x2 icons). `gemini_js.py icons_grid/grid-NN ...` generates, `slice_batch.sh grid-NN ...` slices into generated/icons. Standee alpha: `finish.py` flood-fills the flat grey background from the corners (FUZZ 8%), removes enclosed background (GFUZZ 3%, skipped for kairen-irsan), trims and adds a 24 px transparent margin.
