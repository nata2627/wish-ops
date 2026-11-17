# Chat mode

The chat version: claude.ai, ChatGPT, DeepSeek and other chats without the wish-ops command line tool. It works from this text alone. Do not install, clone or download anything, and do not ask the user to.

## What this version cannot do

Say it in one line when it matters, not as a long disclaimer.

- **Telegram.** Not used in the chat version: do not open t.me links, even when a tool here could reach them. If the user sends a Telegram link or asks for a Telegram shop, say that Telegram works only in the full version (Claude Code and other agents with the wish-ops tool), and that you can add the item if the user writes its name and price; then the price is `price_source: "manual"`.
- **Shops that refuse your browsing tool.** Ozon, Wildberries, Yandex Market, Avito and shops closed for the user's country often do not open from a chat. If the item page does not open, that store is "not checked" in the report. Do not fill the gap with a price from somewhere else.

## One pass, no questions

The user sends wishes and gets a poster in the same answer.

- Do not ask questions, do not offer buttons, forms or choices before the poster. Use what the user wrote. Where something is missing, use a default and name it in one line above the poster: no size given means no size on the poster; the country is the one the user mentioned, otherwise stores that ship internationally.
- For each wish pick one item yourself, in this order: the exact model the user named; an item page you opened today with a price on it; new, unless the wish says used; in stock; the brand's own site, then the biggest store that ships to the user's country. An item with a checked price beats one without.
- A link from the user is the item itself: open it. If it does not open, keep the item with `price: null` and the reason.
- Nothing fitting found: leave the wish off the poster and say so in the report.

## Prices in a chat

Your browsing tool is weaker than a browser, so these rules are strict:

- A price comes only from the item page you opened in this chat. If you see only a search snippet, the price is unknown.
- Never from price comparison sites, aggregators, reviews, blogs or another country's version of the store. Never "~", "about" or a range you put together yourself.
- Before writing that a brand's site is unavailable, open it: brand sites usually show prices to everyone, even when they do not ship to the user's country. Shipping is a note, not a reason to skip the price.
- The store's own card price (Ozon Card, WB Wallet, Yandex Pay) goes into the note, not into the price.
- Everything else from section "Honest data" applies.

## The answer

In this order, in the user's language, without emoji:

1. One line of assumptions, if any.
2. **The poster**: section "Poster template", filled in. If you can create files (claude.ai, ChatGPT with files), save it as `wishlist.html` and give the file; otherwise put the whole page in one fenced `html` block. Under it, one line on how to see it: open the file, or press the preview or run button above the code block, or save the block as `wishlist.html` and open it in a browser. To get a PDF: print, then "Save as PDF"; the page sets the sheet size.
3. **Report**, a short table: item, price, store, date checked, where the price came from (page markup, page text, the user). Then one line each: unknown prices and why, stores not checked and why.
4. **Alternatives**: for each wish one or two other options with price, store and link. End with one line: the user can write "replace 2 with the second alternative" or "take it used" and gets a new poster.

When the user replaces something, send the whole poster again, not a fragment.

## If the chat cannot open pages at all

Say so at the start in one line. Build the poster from what the user gave: names and links, prices only if the user wrote them (`price_source: "manual"`), and say in the report that prices were not checked.
