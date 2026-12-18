# tools/ai: art pipeline

Produces the stage-0 art (portraits, standees, panels, icons). Style rules and character blocks: `assets/src/ai/style_guide.md`.

## Prerequisites
zsh, python3 (stdlib only), ImageMagick 7 (`magick`), and a generator:
- agy-helium: `agy-pool` with `gemini-helium-xhigh` (`gen.sh`, `worker.py`);
- Gemini web: the Playwright MCP browser attached to a Chrome profile signed in to Gemini. The UI selectors in `gemini_js.py` (`SELECTORS` at the top, the only place to change) assume the **Russian** Gemini UI. Account index: env `GEMINI_ACCOUNT_INDEX` (the `/u/<n>/` in the URL, default 0).

## Flow
1. `python3 tools/ai/jobs.py`: builds `assets/src/ai/prompts/queue.json` (every image: dir, name, prompt) and `grids.json` (9 icon grids, 2x2). Edit character blocks/prefixes only here. `accepted.json` is the source of truth for what shipped; `queue.json` may diverge from it after later edits.
2. Generate (sources go to gitignored `assets/src/ai/generated/<dir>/<name>.png`).
   - agy-helium: `python3 tools/ai/worker.py <acct> [k/m]`; prints OK/FAIL per image (FAIL shows the stderr tail, logs in `.playwright-mcp/agy-logs/`), exit 1 if anything failed.
   - Gemini: `[EXTRA='correction'] [GEMINI_ACCOUNT_INDEX=n] python3 tools/ai/gemini_js.py <dir/name>... ` (or `icons_grid/grid-NN`) writes `.playwright-mcp/run.js` and the batch marker `.playwright-mcp/batch.marker`. Run it with the MCP tool `browser_run_code_unsafe` (`filename=.playwright-mcp/run.js`; ~1 min per image, 3 per call is safe). Each image is a new chat, "Create an image: <prompt>", then the Download menu item; the file lands in `~/Downloads`. `EXTRA` appends a correction to every prompt of the batch (also pass it to `accept.py`). Check the result map for `FAIL`.
3. Ingest, in generation order, with the marker from step 2 (only `Gemini_Generated_Image_*` files newer than the marker are used; the count must match or nothing is touched; downloads are copied to `.playwright-mcp/dl-archive/`, never moved or deleted):
   - single images: `tools/ai/ingest_batch.sh <marker> <aspect W:H> <dir/name>...` (1:1 portraits, 2:3 standees, 3:4 panels). `ingest.py` trims 3% off the bottom/right edge (watermark corner) and center-crops to the aspect. Preview: `.playwright-mcp/sheet.png`.
   - icon grids: `tools/ai/slice_batch.sh <marker> grid-NN...` (`slice_grid.py` cuts 2x2 cells).
4. Look at every image (species, uniform colours, hair/eyes, text, watermark, hands). Regenerate off-model ones.
5. `[EXTRA=...] python3 tools/ai/accept.py <dir> <name> <gemini-web|agy-helium|agy-hydro> <attempts>` records the prompt, tool, model, date and sha256 of the source PNG in `accepted.json` (error if the item is not in the queue or the PNG is missing). `accept.py --rehash` recomputes all hashes.
6. `python3 tools/ai/finish.py`: from `accepted.json` builds runtime webp in `apps/web/public/assets/art/`, `index.json` and `prompts/<dir>.yaml`. Standees get an alpha channel (grey background removed, see the config block at the top of the file). Warns if a source PNG no longer matches its sha256.

Sources are not versioned: only prompts, hashes and runtime webp are in git.

## index.json (for consumers)
`{"version":1,"base":"...", "<group>":[{"key","file"}]}`; groups `portraits/painted`, `portraits/manhwa`, `standees`, `panels`, `icons`. `file` is relative to `apps/web/public/assets/art/`. Order is canonical: characters as in the style_guide blocks, panels 01..06, icons abilities then items. Sizes: portraits 512 px, icons 256 px, panels up to 1200 px wide, standees 1024 px high (webp with alpha).
