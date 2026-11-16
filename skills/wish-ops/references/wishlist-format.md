# wishlist.json

The full JSON Schema is [wishlist.schema.json](wishlist.schema.json). This page explains the fields.

## Root

| Field | Required | Meaning |
|---|---|---|
| `version` | yes | always `1` |
| `title` | yes | poster title, up to 120 characters |
| `locale` | yes | `ru` or `en`: language of the poster labels |
| `items` | yes | at least one item |
| `owner_name` | no | whose wishlist, up to 80 characters |
| `currency_default` | no | ISO code used when an item has no `currency` |
| `theme` | no | poster theme, `sage-collage` by default |

No other root fields are allowed.

## Item

| Field | Meaning |
|---|---|
| `id` | required; lowercase letters, digits, hyphens; unique in the list |
| `name` | required; short name as the user would say it, up to 160 characters |
| `note` | size, color, "used is fine", up to 400 characters |
| `price` | number, or `null` when unknown |
| `price_min`, `price_max` | price range for variants; `price` is then `null` |
| `currency` | ISO code as on the page |
| `checked_at` | YYYY-MM-DD; required whenever any price is a number |
| `store` | shop name |
| `store_type` | `marketplace`, `brand`, `secondhand`, `telegram`, `other` |
| `url` | item page or Telegram post |
| `image_url` | original photo link |
| `image_file` | local photo path relative to the JSON (CLI only; ignored in chat mode) |
| `contact` | seller username or link, for Telegram and private sellers |
| `price_source` | `markup`, `page_text`, `post`, `manual` |
| `offers` | other places to buy: `store`, `url` required; `price`, `currency`, `availability`, `condition`, `checked_at` |

Items accept extra fields so that newer files still open, but the poster uses only the fields above.

## Example

```json
{
  "version": 1,
  "title": "Wishlist",
  "locale": "en",
  "currency_default": "EUR",
  "items": [
    {
      "id": "fig-candle",
      "name": "Fig candle",
      "price": 32,
      "currency": "EUR",
      "store": "Example Brand",
      "store_type": "brand",
      "url": "https://example.com/products/fig-candle",
      "image_url": "https://example.com/images/fig-candle.jpg",
      "checked_at": "2026-11-14",
      "price_source": "markup"
    },
    {
      "id": "wool-scarf",
      "name": "Striped wool scarf",
      "note": "Any color but grey",
      "price": null,
      "store": "Example Knits",
      "store_type": "telegram",
      "url": "https://t.me/example_knits/120",
      "contact": "@example_knits"
    }
  ]
}
```
