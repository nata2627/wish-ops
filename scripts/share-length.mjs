#!/usr/bin/env node
// Measures share link length on synthetic wishlists shaped like real ones: distinct
// names, store links and image links with random ids, which compress poorly.
// Usage: node scripts/share-length.mjs
import { readFileSync } from 'node:fs';
import { encodeShare } from '../src/share.mjs';

// Seeded so the numbers in the notes can be reproduced.
let seed = 42;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const digits = (n) => Array.from({ length: n }, () => Math.floor(random() * 10)).join('');
const token = (n) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(random() * 62)]).join('');

const STORES = [
  () => ({ store: 'Wildberries', url: `https://www.wildberries.ru/catalog/${digits(9)}/detail.aspx`, image_url: `https://basket-${digits(2)}.wbbasket.ru/vol${digits(4)}/part${digits(6)}/${digits(9)}/images/big/1.webp` }),
  () => ({ store: 'Ozon', url: `https://www.ozon.ru/product/${token(12).toLowerCase()}-${digits(10)}/`, image_url: `https://cdn1.ozone.ru/s3/multimedia-1-${token(1).toLowerCase()}/c600/${digits(10)}.jpg` }),
  () => ({ store: 'Amazon', url: `https://www.amazon.de/dp/B0${token(8).toUpperCase()}`, image_url: `https://m.media-amazon.com/images/I/${token(11)}._AC_SL1500_.jpg` }),
  () => ({ store: 'Etsy', url: `https://www.etsy.com/listing/${digits(10)}/${token(10).toLowerCase()}-${token(8).toLowerCase()}`, image_url: `https://i.etsystatic.com/${digits(8)}/r/il/${token(6).toLowerCase()}/${digits(10)}/il_794xN.${digits(10)}_${token(4).toLowerCase()}.jpg` }),
];

const SAMPLES = JSON.parse(readFileSync(new URL('../tests/fixtures/wishlist-samples.json', import.meta.url), 'utf8'));

function wishlist(count, locale) {
  return {
    version: 1,
    title: SAMPLES[locale].title,
    locale,
    currency_default: locale === 'ru' ? 'RUB' : 'EUR',
    items: Array.from({ length: count }, (_, i) => ({
      id: `item-${i + 1}`,
      name: SAMPLES[locale].names[i % SAMPLES[locale].names.length],
      price: Math.round(random() * 9000) + 500,
      checked_at: '2026-11-16',
      ...STORES[i % STORES.length](),
    })),
  };
}

for (const locale of ['ru', 'en']) {
  for (const count of [6, 12, 16, 32]) {
    const data = wishlist(count, locale);
    const hash = await encodeShare(data);
    console.log(`${locale} ${String(count).padStart(2)} items: json ${JSON.stringify(data).length}, hash ${hash.length}`);
  }
}
