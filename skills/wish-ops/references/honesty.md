# Honest data

The poster goes to friends who will try to buy from it. A wrong price or a dead link costs them money or time, so every number must be traceable.

## Price

- A price comes from one of four sources, recorded in `price_source`:
  - `markup`: schema.org `Offer` (JSON-LD or microdata), OpenGraph `product:price`, Shopify `/products/<handle>.json`, the card data a marketplace page loads for itself (Wildberries);
  - `page_text`: the price is visible on the item page but not in markup;
  - `post`: a Telegram or social media post by the seller;
  - `manual`: the user told you the price.
- `checked_at` is the date (YYYY-MM-DD) you opened that page or post, today in the user's time zone. Not the date in a search snippet, not the date the listing was created. The schema rejects any price without it.
- A search result snippet, a price comparison site, a cached page or your memory is not a source. Open the item page. If it does not open, the price is `null`.
- Unknown price is `null`. Never a guess, an average, "around", or the price of a similar item. Tell the user why it is unknown: "the page shows the price only after login", "sold out, no price shown".
- Several sizes or variants with different prices: if the user chose a variant, take its price. If not, use `price_min` and `price_max` and say it is a range.
- Currency is what the page shows (ISO code: `RUB`, `EUR`, `USD`, `GBP`). Do not convert. If asked for a total in one currency, say the rate and its date in the chat, not on the poster.
- A discount price counts only if the page shows it as the current price. If it ends on a date you can see, mention the date.
- `price` is what anyone pays without the store's own bank card or wallet. Marketplaces print the card price in big digits (Ozon Card, WB Wallet, Yandex Pay): friends may not have that card. Always put the card price in `note` when the page or the extractor shows one ("882 RUB with Ozon Card"), so friends see both. The extractor already returns the price without the card for Ozon, Yandex Market and Wildberries, and the card price as `card_price` where the page has one (the WB Wallet price is only on the page itself).
- A listing with several variants may show the cheapest variant's price on the search page and the tile. Take the price of the variant the user chose, from the item page.
- A size list is not stock. When the user names a size, check that this size can be bought before showing the option as in stock: for Wildberries the extractor returns `sizes` with `in_stock`; elsewhere look on the item page (not greyed out, not "notify me").

## Store, link, availability

- `url` is the item page you opened, not a search or category page, without tracking parameters (`utm_*`, `ref`, session ids). No affiliate links.
- `store` is the shop name as the shop writes it. On a marketplace with many sellers, the marketplace name; add the seller in `note` if it matters.
- `availability` and `condition` in offers are copied from the page in plain words ("in stock", "1 left", "used, good"). If the page does not say, leave them out.
- A Telegram shop (full version only) has no cart: the price and stock come from the post, `contact` holds the seller's username or link from the post, `url` is the post link `https://t.me/<channel>/<id>`.

## Photo

- Use the photo from the item page (`og:image` or the first product image). Never a photo from another listing, a generated image or a stock photo.
- If the photo does not load, leave `image_url` out: the poster shows a plate, and the user can add their own photo on the render page.

## Report of sources

At the end of `find` for each wish, and once more in the final report, say which stores you checked and which you did not:

- checked: opened at least one item page there today;
- not checked, with the reason: blocked for the country, captcha not passed, page needs login, site did not respond, not searched.

Do not write "best price" or "cheapest" unless you checked every store you list, and then say "cheapest of the N stores checked".
