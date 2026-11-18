# Where to search

Choose by the user's country of delivery. Cover two store types when they make sense. `store_type` is the value for the wishlist.

## Store types

| store_type | What it is | How to read a price |
|---|---|---|
| `marketplace` | many sellers, one site | schema.org markup on the item page, often only in a real browser |
| `brand` | the maker's own shop | Shopify: add `.json` to `/products/<handle>`; Tilda, InSales, WooCommerce and others: JSON-LD or OpenGraph |
| `secondhand` | private sellers, used items | page text; listings disappear fast, check the date |
| `telegram` | shop in a Telegram channel (full version only) | public feed `https://t.me/s/<channel>`: post text, photo, date |
| `other` | anything else: department stores, small shops | markup or page text |

## By region

These lists are starting points, not limits. Search the web for the item first, then check these stores if the search did not cover them.

**Russia.** Marketplaces: Wildberries, Ozon, Yandex Market, Lamoda (clothes), Golden Apple (cosmetics). Secondhand: Avito. Many small brands sell through their own Tilda or InSales site and a Telegram channel at the same time; the site usually has the newer price.

**Europe.** Marketplaces: Amazon (`.de`, `.fr`, `.it`, `.es`, `.nl`), Zalando, Etsy, Bol (NL, BE), Allegro (PL). Secondhand: Vinted, eBay, Kleinanzeigen (DE), Leboncoin (FR). Department and home: IKEA, Zara Home, H&M Home.

**United Kingdom.** Amazon `.co.uk`, ASOS, John Lewis, Etsy, eBay, Vinted, Depop.

**United States.** Amazon, Etsy, Target, Walmart, Nordstrom, eBay, Poshmark, Depop.

**Anywhere.** The brand's own site, found by searching the brand name and the item.

## Known behavior

- Price labels on Russian marketplaces (checked November 2026). Ozon: the big number is the Ozon Card price, the price without the card is next to it. Wildberries: the tile and the big number are with WB Wallet, a few percent below the price without it; item pages have no price markup, the extractor reads the card data the page loads (price without the wallet, stock per size). Yandex Market: the big green number is the Yandex Pay card price; its schema.org markup also carries the Pay price, the extractor corrects it. Prices and delivery depend on the region the store guesses from the IP address; without login, personal discounts are not visible.

- Large shops may refuse plain requests with 403 or a captcha page. ASOS did so in November 2026 and opened normally in a visible Chrome window. Open such pages in a real browser, as described in SKILL.md.
- Some shops are closed for some countries: IKEA, DWR and Finnish Design Shop were from Russia in November 2026. Etsy once redirected to its sanctions page and opened normally on later tries, so try a closed-looking shop again once before giving up. Report a closed shop as not checked, with the reason.
- Yandex Market showed a captcha to Node's fetch and to a fresh Chrome profile but not to curl (November 2026). The extractor and the reader try curl before opening a window, so item pages there usually open without a captcha.
- A captcha can still appear in the browser. The user solves it in the open window or the store stays not checked. The Chrome profile keeps the cookies, so after one solved captcha the same shop usually opens without it for a while.
- IKEA item pages have no schema.org Product; the extractor reads the price from the product data in the page. Plain requests get Cloudflare 403, a real Chrome window opens the page (November 2026, from a country where IKEA is open).
- Cloudflare "Access denied" (DWR, Finnish Design Shop from Russia in November 2026) is a block for the country, not a captcha: waiting does not help, report the store as not checked.
- Telegram is read only in the full version. `t.me/s/<channel>` works only for public channels. Private channels and chats cannot be read: ask the user to paste the post text.
- Vinted, Avito and other secondhand listings are often sold within days. Mention this when the user picks one.
