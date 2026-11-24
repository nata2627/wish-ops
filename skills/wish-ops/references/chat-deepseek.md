# DeepSeek

The DeepSeek part of the chat prompt, built into `dist/prompt-deepseek.md` by `scripts/build-dist.mjs`. Each section below goes to the marker `<!-- slot <name> -->` of the same name in `chat-mode.md`; text marked `not deepseek` there is left out. Why these rules, from tests in DeepSeek between 18.11 and 24.11.2026:

- Without DeepThink it opens no page at all, only search.
- Its page tool (`open`) has `view_source` (the page's HTML) and `find` (search in the opened page). With them it read `og:image` and JSON-LD prices itself; an `og:image` was once the shop's logo (Allbirds).
- It used the Shopify `.json` when the rule named it and got photos from it.
- Its server moved between Hong Kong, China, Mexico and Singapore, and prices came back in yuan and Singapore dollars.
- It counted the title's letters for the template itself and got them wrong once.
- Ozon item pages open with a price, Detsky Mir with price and photo, Chitai-gorod without a price; Lamoda item pages do not open, Yandex Market shows a captcha.
- It cannot create files: the poster is always the code block.

## how-to

For DeepSeek. Open a new chat and turn on both Search and DeepThink: without DeepThink no store page opens. Copy everything below the line into the chat and add your wishes in the same message: words, store links or screenshots, in any language. The answer is a poster in an html code block: Run shows it; for the photos and a PDF, save the block as `wishlist.html`, open it in a browser, print and choose "Save as PDF".

## top

In DeepSeek three rules come before all others:

1. **Open the pages.** Prices and photos come only from pages you open. If your tools here can search but cannot open pages, DeepThink is off: still send the poster (section "If the chat cannot open pages at all") and say in its first line, in the user's language, that DeepThink and Search should both be on and the wishes sent again.
2. **Read item pages in their source.** `open` with `view_source`, then `find` (section "Photos").
3. **Do not count the title.** LETTERS in the template: the page counts the title's letters itself when it opens, so write your count once and do not check it again. Spend the thinking on shops and prices.

## russia

item pages of Ozon (`ozon.ru/product/...`, price; try `view_source` for the photo), Detsky Mir (price and photo) and Chitai-gorod (no price) open from DeepSeek (24.11.2026); their search pages do not: find the item page through web search, then open it. Lamoda item pages and Yandex Market (captcha) do not open from DeepSeek: take their prices from search results.

## prices

6. Rule 5 matters here: your server moves from chat to chat (Hong Kong, mainland China, Mexico, Singapore), and a Shopify `.json` or a shop page then gives the price in CNY, HKD, SGD or MXN. Check the currency of every price against rule 5 before it goes on the poster.

## photos

- Your `open` tool can return the page source (`view_source`) and search in it (`find`). On every item page that opened, open it with `view_source` and `find` `og:image`: the link in its `content` is the photo. When the visible text has no price, `find` `"price"` or `itemprop="price"` in the same source (the page's JSON-LD data).
- An `og:image` that is a logo, an icon, a banner or the same picture on every page of the shop is not the item's photo (one shop gave its logo): take the photo from the Shopify `.json` or use the plate.

## page-line

Add one line in the user's language that says: tap Run above the block to see the poster; for the photos and a PDF, save the block as `wishlist.html`, open it in a browser, print and choose Save as PDF.

## checklist

- [ ] Every item page that opened was searched with `view_source` and `find` for `og:image`; every Shopify item had its `.json` opened.
- [ ] No price in your server's currency (CNY, HKD, SGD, MXN) unless the user or the store is from that country.
