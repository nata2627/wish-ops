# Setup

For the full version only, in Claude Code, Antigravity, Codex and other agents with a shell. In claude.ai, ChatGPT and other chats nothing is installed: use the chat version ([chat-mode.md](chat-mode.md)).

## Find the tool

1. Two folders up from `SKILL.md` (`skills/wish-ops/../..`): present when the skill was installed as a Claude Code plugin or the repository was cloned (in Antigravity, `.agents/skills.json` loads `skills/wish-ops/SKILL.md` automatically from a cloned repository). Use this path as `WISH_OPS`.
2. A copy the user already has: ask once where it is.
3. Otherwise offer once to clone the repository into a folder the user chooses, then use it as `WISH_OPS`. If the user does not want it, use the chat version.

Check: `node "$WISH_OPS/bin/wish-ops.mjs" --help` prints the usage.

## Install dependencies

Node 20 or newer. In `WISH_OPS`:

```bash
npm install
npx playwright install chromium
```

Chromium is used for PDF output. For shops that refuse plain requests the extractor uses installed Google Chrome, first without a window and then in a visible one, with its own profile in `~/.wish-ops/chrome-profile`, so the user's main Chrome profile is never touched.

## Optional: background removal

`build --cutout` cuts photos out of their background with rembg in Python (model u2net, 176 MB downloaded on first use), cleans noisy edges, adds a vinyl sticker outline (all themes enable it by default; pass `--stroke-px 0` to disable or `--stroke-px 10` to adjust) and resizes images for smooth PDF scrolling.

- macOS / Linux: `python3 -m venv .venv && .venv/bin/pip install "rembg[cpu]"`
- Windows (PowerShell, Python 3.10 to 3.12 recommended): `python -m venv .venv && .venv\Scripts\pip install "rembg[cpu]"`

It is optional: posters also work without it, and individual items can opt out with `"cutout": false`.
