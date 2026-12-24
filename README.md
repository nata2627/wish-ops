# wish-ops

A wishlist skill for AI agents and chats. You give it a few wishes as words, store links or screenshots; it finds each item in real stores, takes the price from the item page and builds a collage poster you can send to friends (HTML, PDF, share link).

![Demo poster: twelve items on a green collage](demo/poster.png)

The demo uses invented stores and prices and CC0 photos ([CREDITS.md](CREDITS.md)). PDF: [demo/poster.pdf](demo/poster.pdf).

## Two versions

| | Full version | Chat version |
|---|---|---|
| Where | Claude Code, Antigravity; Codex, Gemini CLI and other agents with a shell (not tested) | claude.ai, ChatGPT, DeepSeek and other chats |
| What it needs | this repository, Node 20+, Google Chrome for shops that refuse programs | nothing: the skill text or one prompt |
| How items are chosen | the agent shows options, the user picks each item | the chat picks the best match itself and lists alternatives under the poster |
| Stores | any page the agent can open, including Telegram channels and shops that need a real browser | pages the chat's browsing tool can open |
| Output | HTML, ready PDF built automatically from HTML, share link | an HTML page in the answer with a PDF button |

Both versions follow the same price rule: a price is written only if it was seen that day on the store's own item page (or a Telegram post, full version), with the store, a link and the check date. A price that could not be checked stays empty with a reason; nothing is estimated.

## Install

### Claude Code

```
/plugin marketplace add nata2627/wish-ops
/plugin install wish-ops@wish-ops
```

Then in the plugin folder, once:

```bash
npm install
npx playwright install chromium
```

The skill finds the tool two folders up from its `SKILL.md`; if dependencies are missing it says how to install them ([setup.md](skills/wish-ops/references/setup.md)).

### Antigravity

```bash
git clone https://github.com/nata2627/wish-ops.git
cd wish-ops
npm install
npx playwright install chromium
```

Open the cloned `wish-ops` folder in Antigravity (`agy`). The repository includes `.agents/skills.json`, which loads `skills/wish-ops/SKILL.md` automatically, so you can write your wishes right away. Google Chrome is optional: it is used only for stores that refuse plain requests.

### Other agents with a shell (not tested)

Clone the repository, run the two commands above and point the agent at `skills/wish-ops/SKILL.md`. The skill follows the [Agent Skills](https://agentskills.io/specification) format.

### Chats

Build the packages with `npm run dist`, or take them from `dist/`:

| Chat | File | Where it goes |
|---|---|---|
| claude.ai | `dist/wish-ops.skill` | Settings, Capabilities: turn on code execution and file creation (Create and edit files). Then Customize, Skills (or Plugins), "+", Create skill, Upload a skill; works on the Free plan too |
| ChatGPT | `dist/prompt-chatgpt.md` | a project: add the file under Sources and write "Follow the wish-ops prompt in the sources for every message" as the project instructions, then write the wishes in a new chat of the project. Without a project: a new chat with web search on, paste the prompt and the wishes in one message |
| DeepSeek | `dist/prompt-deepseek.md` | a new chat with both Search and DeepThink on (without DeepThink it opens no store pages), the prompt and the wishes in one message |
| other chats | `dist/prompt.md` | a new chat with web search on, the prompt and the wishes in one message |

All prompts and the skill hold the same rules from `skills/wish-ops/references/chat-mode.md`. The ChatGPT and DeepSeek prompts add a part for how that chat's page tool works (`references/chat-chatgpt.md`, `references/chat-deepseek.md`), built in by `npm run dist`:

- ChatGPT reads pages as text without image links, so its prompt makes the Shopify `.json` a required step and takes photo links only from text. When it could create a file it wrote a page of its own instead of the template, so its prompt allows only the code block. The rule to write about itself without grammatical gender comes first in its prompt, since ChatGPT broke it in the first lines of its answers.
- DeepSeek can read a page's HTML (`view_source`) and search in it (`find`), so its prompt sends it to `og:image` and the JSON-LD price on every item page. Its server moves between countries, so its prompt checks every price's currency against the user's market. The page counts the title letters itself, so its prompt tells it not to spend time on that count.

ChatGPT also takes plugin archives, but with the same rules packed as a plugin it wrote its own page and made up photo links, so the chat version for it is the prompt. In November 2026 the prompt in a project filled the template exactly; pasted into a plain chat, it once did and once wrote its own page. Skills on paid ChatGPT plans are not tested. The per-chat prompts were tested in the chats once, on 24.11.2026, with two messages each; the PDF button and the changes made after that test are not yet tested there.

The poster from a chat is a page with two buttons. A tap on a gift box puts your own photo there, and "Save with photos" downloads the page with them. PDF prints the poster to one 210 x 384 mm sheet, but printing works only in a browser tab: inside a chat preview the button downloads the page and asks to open it in a browser, where the store photos load too. The downloaded page keeps only the poster's own code, without what a chat preview adds to it.

## Use

Write the wishes in plain words, for example: "a small vintage Seiko watch, white linen shirt size M, Kindle Paperwhite, a handmade mug; delivery to Germany".

The full version asks you to pick between options for each wish, then renders both `output/wishlist.html` and a ready `output/wishlist.pdf` directly from the HTML via Playwright Chromium (no manual browser print step needed):

```bash
node bin/wish-ops.mjs build wishlist.json --preview  # builds HTML, PDF and PNG preview in output/
node bin/wish-ops.mjs build wishlist.json --cutout --stroke  # background removal + sticker outline (optional, Python rembg)
node bin/wish-ops.mjs share wishlist.json
node bin/wish-ops.mjs validate wishlist.json
```

`wishlist.json` is described in [wishlist-format.md](skills/wish-ops/references/wishlist-format.md) and [the schema](schema/wishlist.schema.json).

The render page in `web/` (hosted at `https://nata2627.github.io/wish-ops/web/`, or locally via `npm run serve`) takes a `wishlist.json` from either the full version or a chat, shows the poster, prints it to PDF and makes a share link. The link carries the whole list in its `#` part, compressed, so nothing is stored on a server.

## How it works

- **Finding prices.** `scripts/extract-product.mjs` reads an item page: schema.org JSON-LD, microdata, OpenGraph, Shopify's `/products/<handle>.json`, and a few store-specific places (Wildberries card data, IKEA product data), along with seller ratings/review counts and optional `--with-text` page text in one pass. Marketplace card prices (Ozon Card, WB Wallet, Yandex Pay) are kept apart from the regular price.
- **Opening pages.** `src/sources/browser.mjs` tries a plain request, then curl, then the installed Chrome without a window, then the same Chrome in a visible window (also escalating empty HTTP 200 JS shells automatically). Chrome is started as an ordinary program with its own profile (`~/.wish-ops/chrome-profile`), serialized across calls with a lock file. For stores that ask for a captcha across several links (Lamoda, Ozon, Wildberries), `scripts/browser-session.mjs open/close` keeps one Chrome window open so the user solves the captcha once and all following calls reuse that window. Requests to one site are spaced a few seconds apart.
- **Captchas.** There is no captcha solver. A check page that does not pass by itself within 20 seconds is reported; the user can solve it in the open window and the search continues.
- **Poster.** Three themes (`themes/sage-collage/`, `themes/pine-gold/`, `themes/cream-minimal/`), balanced row layouts for 1 to 16 items, optional priority stickers (`badge`), grouped sets (`bundle`) and short item notes (`note`), with layout overlap auditing during build. The chat version gets the default theme as a fill-in HTML template generated from the theme files, so the chat writes no CSS of its own.

## Limitations

- Shops closed for the user's country (Cloudflare "Access denied") are reported as not checked. Waiting or a browser does not help there.
- Chats open fewer stores than the full version. Wildberries item pages, Avito and the search pages of Ozon and Yandex Market refused all three chats tested (Ozon item pages opened in all three on 24.11.2026); large stores often answer with 403, 503 or redirect loops. Wildberries items are read from the store's open storage instead (name, price history, photo): on 24.11.2026 two of three chats did it. The chat then tries other shops, and a price seen only in search results is outlined on the poster and marked "search".
- Of three chats tested, claude.ai sees photo links on most store pages, DeepSeek finds them in the page source on some, and ChatGPT reads pages as text and rarely gets a photo link. Items without a photo get a gift box drawing: tap it to put your own photo there, then save the page or tap PDF. Chat previews block many store photos that a browser shows, so the poster is best checked and printed in a browser.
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
