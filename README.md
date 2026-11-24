# wish-ops

A wishlist skill for AI agents and chats. You give it a few wishes as words, store links or screenshots; it finds each item in real stores, takes the price from the item page and builds a collage poster you can send to friends (HTML, PDF, share link).

![Demo poster: twelve items on a green collage](demo/poster.png)

The demo uses invented stores and prices and CC0 photos ([CREDITS.md](CREDITS.md)). PDF: [demo/poster.pdf](demo/poster.pdf).

## Two versions

| | Full version | Chat version |
|---|---|---|
| Where | Claude Code; Codex, Gemini CLI and other agents with a shell (not tested) | claude.ai, ChatGPT, DeepSeek and other chats |
| What it needs | this repository, Node 20+, Google Chrome for shops that refuse programs | nothing: the skill text or one prompt |
| How items are chosen | the agent shows options, the user picks each item | the chat picks the best match itself and lists alternatives under the poster |
| Stores | any page the agent can open, including Telegram channels and shops that need a real browser | pages the chat's browsing tool can open |
| Output | HTML, PDF, share link | an HTML page in the answer, printable to PDF |

Both versions follow the same price rule: a price is written only if it was seen that day on the store's own item page (or a Telegram post, full version), with the store, a link and the check date. A price that could not be checked stays empty with a reason; nothing is estimated.

## Install

### Claude Code

```
/plugin marketplace add OWNER/wish-ops
/plugin install wish-ops@wish-ops
```

Then in the plugin folder, once:

```bash
npm install
npx playwright install chromium
```

The skill finds the tool two folders up from its `SKILL.md`; if dependencies are missing it says how to install them ([setup.md](skills/wish-ops/references/setup.md)).

### Other agents with a shell (not tested)

Clone the repository, run the two commands above and point the agent at `skills/wish-ops/SKILL.md`. The skill follows the [Agent Skills](https://agentskills.io/specification) format.

### Chats

Build the packages with `npm run dist`, or take them from `dist/`:

| Chat | File | Where it goes |
|---|---|---|
| claude.ai | `dist/wish-ops.skill` | Settings, Capabilities: turn on code execution and file creation (Create and edit files). Then Customize, Skills (or Plugins), "+", Create skill, Upload a skill; works on the Free plan too |
| ChatGPT | `dist/prompt.md` | a project: add the file under Sources and write "Follow the wish-ops prompt in the sources for every message" as the project instructions, then write the wishes in a new chat of the project. Without a project: a new chat with web search on, paste the prompt and the wishes in one message |
| DeepSeek | `dist/prompt.md` | the same, with both Search and DeepThink on: without DeepThink it opens no store pages |
| other chats | `dist/prompt.md` | the same, with web search on |

ChatGPT also takes plugin archives, but with the same rules packed as a plugin it wrote its own page and made up photo links, so the chat version for it is the prompt. In November 2026 the prompt in a project filled the template exactly; pasted into a plain chat, it once did and once wrote its own page. Skills on paid ChatGPT plans are not tested.

## Use

Write the wishes in plain words, for example: "a small vintage Seiko watch, white linen shirt size M, Kindle Paperwhite, a handmade mug; delivery to Germany".

The full version asks you to pick between options for each wish, then:

```bash
node bin/wish-ops.mjs build wishlist.json            # HTML and PDF in output/
node bin/wish-ops.mjs build wishlist.json --cutout   # photos cut out of their background (optional, Python rembg)
node bin/wish-ops.mjs share wishlist.json --base <page-url>
node bin/wish-ops.mjs validate wishlist.json
```

`wishlist.json` is described in [wishlist-format.md](skills/wish-ops/references/wishlist-format.md) and [the schema](schema/wishlist.schema.json).

The render page in `web/` (run `npm run serve`, open `/web/`) takes a `wishlist.json`, shows the poster, prints it to PDF and makes a share link. The link carries the whole list in its `#` part, compressed, so nothing is stored on a server.

## How it works

- **Finding prices.** `scripts/extract-product.mjs` reads an item page: schema.org JSON-LD, microdata, OpenGraph, Shopify's `/products/<handle>.json`, and a few store-specific places (Wildberries card data, IKEA product data). Marketplace card prices (Ozon Card, WB Wallet, Yandex Pay) are kept apart from the regular price.
- **Opening pages.** `src/sources/browser.mjs` tries a plain request, then curl, then the installed Chrome without a window, then the same Chrome in a visible window. Chrome is started as an ordinary program with its own profile (`~/.wish-ops/chrome-profile`). Without a window it sends the user agent of a windowed Chrome and hides the other headless traces (`window.chrome`, WebGL renderer, screen size); Amazon, Zalando and ASOS answer it with a page whose scripts never stop, so that step gives up after 45 seconds. Which shop opened at which step on 23.11.2026 is in `skills/wish-ops/references/sources.md`. Requests to one site are spaced a few seconds apart.
- **Captchas.** There is no captcha solver. A check page that does not pass by itself within 20 seconds is reported; the user can solve it in the open window and the search continues.
- **Poster.** One theme (`themes/sage-collage/`), grids for 2, 4, 6, 9, 12 and 16 items, the title sized from measured letter widths. The chat version gets the same theme as a fill-in HTML template generated from the theme files, so the chat writes no CSS of its own.

## Limitations

- Shops closed for the user's country (Cloudflare "Access denied") are reported as not checked. Waiting or a browser does not help there.
- Chats open fewer stores than the full version. Ozon, Wildberries and Avito refused all three chats tested; large stores often answer with 403, 503 or redirect loops. The chat then tries other shops, and a price seen only in search results is outlined on the poster and marked "search".
- Only one of three chats tested sees photo links on store pages; the others read pages as text. Items without a photo get a gift box drawing: tap it to put your own photo there, then save the page.
- A chat opens stores from a server in another country, so a store may show it that country's prices; the rules tell it to look for the right country's page.
- Telegram shops work only in the full version.
- Wildberries and Ozon prices depend on the region the store guesses from the IP address; personal discounts are not visible without logging in.
- Secondhand listings sell out fast; their prices are only as fresh as the check date.
- Codex, Gemini CLI and other agents are not tested.

What is planned next: [ROADMAP.md](ROADMAP.md).

## Development

```bash
npm install
npx playwright install chromium
npm run check   # schema validator and chat packages up to date, tests, text checks
```

## License

MIT, see [LICENSE](LICENSE). Fonts and dependencies: [THIRD_PARTY.md](THIRD_PARTY.md). Photos: [CREDITS.md](CREDITS.md).
