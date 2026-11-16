# Setup

The search and choice steps need only this skill. Rendering HTML and PDF and reading store pages need the wish-ops command line tool from the repository this skill came from.

## Find the tool

1. Two folders up from `SKILL.md` (`skills/wish-ops/../..`): present when the skill was installed as a Claude Code plugin or the repository was cloned. Use this path as `WISH_OPS`.
2. A copy the user already has: ask once where it is.
3. Otherwise offer to clone the repository into a folder the user chooses, then use it as `WISH_OPS`.

Check: `node "$WISH_OPS/bin/wish-ops.mjs" --help` prints the usage.

## Install dependencies

Node 20 or newer. In `WISH_OPS`:

```bash
npm install
npx playwright install chromium
```

Chromium is used for PDF output. For shops that refuse plain requests the extractor uses installed Google Chrome in a visible window with its own profile in `~/.wish-ops/chrome-profile`, so the user's main Chrome profile is never touched.

## Optional: background removal

`build --cutout` cuts photos out of their background with rembg in Python (model u2net, 176 MB downloaded on first use). If it is missing, the command prints the install line. It is optional: posters look fine without it.

## If the user does not want to install anything

Use chat mode ([chat-mode.md](chat-mode.md)): the result is a JSON block for the render page.
