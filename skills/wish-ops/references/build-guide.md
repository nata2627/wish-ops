# Poster build playbook (full version)

Follow these five steps in order whenever you assemble a wishlist poster with the CLI. Do not improvise or skip checks.

## Step 1. Working folder and cutout preflight (before writing JSON)

1. Pick a working folder for `wishlist.json`, `images/` and `output/`. If you are running inside the `wish-ops` repository itself (where hooks block writes outside the repo), place the user's test wishlist in `runs/<slug>/` (ignored by git) instead of trying to write to `~/Desktop/`.
2. Check whether `rembg` is installed BEFORE the first build:
   ```bash
   "$WISH_OPS/.venv/bin/python" -c "import rembg" 2>/dev/null || python3 -c "import rembg" 2>/dev/null
   ```
   On Windows check `.venv\Scripts\python.exe` or `python`.
3. Never silently deliver a poster of white rectangles when `rembg` is missing. If it is not installed, tell the user in one line and ask whether to install `rembg[cpu]` into `.venv` now (recommended for a clean collage) or render without background removal.

## Step 2. Photo selection and verification

1. For each chosen item, download the photo into `images/<id>.<ext>` and keep the original `image_url`.
2. Verify every downloaded photo against the chosen item BEFORE rendering:
   - **Exact item and color match:** open or inspect the gallery so you never attach the wrong colorway or a different garment (for example, a striped shirt instead of a black cardigan).
   - **Clean framing:** skip marketplace infographics (big text, badges, arrows) and cluttered backgrounds. Prefer a studio product shot or clean flatlay over a full-body model or a hand/sleeve when the gallery has one.
   - **Updating an existing wishlist:** if the user already has clean local cutouts for kept items (for example, a Telegram post whose link expired), carry those local files into `images/` and mark `"cutout": false` on them instead of losing the photo to a placeholder box.
   - **Telegram posts:** always run `extract-product.mjs` (which normalizes `t.me/<ch>/<id>` to `t.me/s/<ch>/<id>` and reads both photo posts and video thumbnails) and download the photo right away because CDN links expire.

## Step 3. Background removal and close-up check

1. Run `build` with `--cutout` (`u2net` with `alpha_matting` cleans edges and removes dark halos automatically; existing local models in `~/.u2net` or `~/.rembg/models/u2net` are picked up automatically).
2. Sticker outline defaults:
   - `pine-gold` (dark background): vinyl sticker outline is on by default (`--stroke-px 0` turns it off).
   - `sage-collage` and `cream-minimal` (light backgrounds): clean cutout with no outline by default (add `--stroke` only if the user asks for sticker outlines).
3. Inspect the newly cut-out images closely before finalizing:
   - Look for wall shadows, dark edge halos, leftover hands/sleeves or eaten parts on transparent/white-on-white items.
   - If a frame cuts badly, pick a cleaner shot from the product gallery instead of shipping a messy cutout; if an item is already a clean transparent PNG or a clear glass/silicone item that looks better uncut, set `"cutout": false` on that item.

## Step 4. JSON, validation and build

1. Keep `name` plain and human (~20 to 35 characters: what the thing actually is, not a raw store SKU). Put exact model, size, color or store card price into `note` (~30 to 40 characters).
2. Place `bundle` items next to each other in `items[]` with the exact same `bundle` title so they render in one framed row; add `badge` only on the 1 or 2 priority items the user picked (short text, no raw emoji).
3. Validate first, then build HTML, PDF and PNG preview in one command:
   ```bash
   node "$WISH_OPS/bin/wish-ops.mjs" validate wishlist.json
   node "$WISH_OPS/bin/wish-ops.mjs" build wishlist.json --out output --cutout --preview
   ```
   Read any `warning: layout:` lines from stderr and fix overlaps before continuing.

## Step 5. Visual self-check and full-version delivery

1. Open `output/wishlist.png` yourself and verify every single card:
   - count matches the user's chosen items;
   - no unexpected gift-box placeholders;
   - every photo matches its caption and color;
   - clean cutouts, readable contrast, no clipped or overlapping labels.
2. Generate the public share link:
   ```bash
   node "$WISH_OPS/bin/wish-ops.mjs" share wishlist.json
   ```
3. Hand over the real file paths (`output/wishlist.html`, `output/wishlist.pdf`, `output/wishlist.png`) and the share link.
4. **Never mix chat-mode phrases into a full-version reply.** In the full CLI version, `output/wishlist.pdf` is already rendered automatically and `output/wishlist.html` has no interactive PDF button and no clickable gift-box uploader. Do not copy lines from `chat-mode.md` or `phrases.ru.md`.
