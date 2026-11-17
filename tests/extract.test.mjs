import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cleanUrl, detectBlock, extractProduct, fromShopifyJson, normalizeCurrency, pricesInPost } from '../src/extract.mjs';

const PAGES = new URL('./fixtures/pages/', import.meta.url);
const INDEX = JSON.parse(readFileSync(new URL('index.json', PAGES), 'utf8'));
const page = (name) => readFileSync(new URL(`${name}.html`, PAGES), 'utf8');
const extract = (name, options = {}) => extractProduct(page(name), INDEX[name].url, { checkedAt: '2026-11-16', ...options });

// Values as each saved page shows them; Russian text lives with the fixtures.
const EXPECTED = JSON.parse(readFileSync(new URL('expected.json', PAGES), 'utf8'));

for (const [name, expected] of Object.entries(EXPECTED.pages)) {
  test(`${name}: price from markup`, () => {
    const result = extract(name);
    assert.equal(result.ok, true);
    for (const [key, value] of Object.entries(expected)) assert.equal(result[key], value, key);
    assert.equal(result.price_source, 'markup');
    assert.equal(result.checked_at, '2026-11-16');
    assert.match(result.image_url, /^https:\/\//);
  });
}

test('marketplace link loses its tracking parameters', () => {
  assert.equal(extract('marketplace-yandex-market').url, 'https://market.yandex.ru/product/4985429461?sku=4985429460');
  assert.equal(cleanUrl('https://shop.example/p/1?utm_source=x&color=red&clid=5#reviews'), 'https://shop.example/p/1?color=red');
});

test('Shopify thumbnails come back at full size', () => {
  assert.ok(!/width=/.test(extract('brand-shopify-allbirds').image_url));
});

test('entities encoded twice in og:title are decoded', () => {
  assert.match(extract('secondhand-kleinanzeigen').name, /Tasche & Anleitung/);
});

test('Telegram post: item price, not shipping, and the post as the link', () => {
  const result = extract('telegram-vrubaii');
  assert.equal(result.price, 575);
  assert.equal(result.currency, 'RUB');
  assert.equal(result.price_source, 'post');
  assert.equal(result.store_type, 'telegram');
  assert.equal(result.url, 'https://t.me/vrubaii/395');
  assert.equal(result.contact, 'https://t.me/vrubaii');
  assert.ok(result.name.includes(EXPECTED.telegram_name_part));
  assert.match(result.image_url, /^https:\/\/cdn\d?\.telesco\.pe\//);
  assert.equal(result.posted_at, '2026-11-14T10:05:14+00:00');
});

test('page without markup: no price and a reason, no guess from the text', () => {
  const html = page('no-markup-muuto');
  assert.match(html, /EUR 349,00/, 'the price is visible on the page');
  const result = extract('no-markup-muuto');
  assert.equal(result.ok, true);
  assert.equal(result.price, null);
  assert.equal(result.checked_at, undefined);
  assert.match(result.reason, /no price in the page markup/);
});

test('captcha page is reported as blocked', () => {
  const result = extract('captcha-yandex-market');
  assert.equal(result.ok, false);
  assert.match(result.reason, /check page.*not a robot/);
});

test('variants with different prices give a range', () => {
  const html = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'ProductGroup', name: 'Ring',
    hasVariant: [
      { '@type': 'Product', offers: { '@type': 'Offer', price: '40.00', priceCurrency: 'EUR' } },
      { '@type': 'Product', offers: { '@type': 'Offer', price: '55.00', priceCurrency: 'EUR' } },
    ],
  })}</script>`;
  const result = extractProduct(html, 'https://shop.example/ring', { checkedAt: '2026-11-16' });
  assert.deepEqual([result.price, result.price_min, result.price_max, result.currency], [null, 40, 55, 'EUR']);
  assert.equal(result.checked_at, '2026-11-16');
});

test('amount without any currency is not a price', () => {
  const html = '<meta property="og:title" content="Lamp"><span itemprop="price" content="120"></span><p>call us</p>';
  const result = extractProduct(html, 'https://shop.example/lamp');
  assert.equal(result.price, null);
  assert.match(result.reason, /no currency/);
});

test('Shopify product JSON', () => {
  const data = JSON.parse(readFileSync(new URL('brand-shopify-allbirds.json', PAGES), 'utf8'));
  const result = fromShopifyJson(data);
  assert.equal(result.name, "Men's Tree Runner - Jet Black (White Sole)");
  assert.equal(result.price, 70);
  assert.equal(result.currency, null, 'the JSON does not say the currency');
  const viaPage = extractProduct('<title>Shoe</title>', 'https://shop.example/products/shoe', { shopify: data });
  assert.equal(viaPage.price, null);
  assert.match(viaPage.reason, /no currency/);
});

test('post prices: shipping lines are skipped, price lines win', () => {
  for (const post of EXPECTED.posts) assert.deepEqual(pricesInPost(post.text).map((p) => p.amount), post.prices, post.text);
});

test('currency codes and signs', () => {
  assert.equal(normalizeCurrency('RUR'), 'RUB');
  assert.equal(normalizeCurrency('eur'), 'EUR');
  assert.equal(normalizeCurrency('₽'), 'RUB');
  assert.equal(normalizeCurrency('£'), 'GBP');
  assert.equal(normalizeCurrency(''), null);
});

test('CLI reads a saved page without going online', () => {
  const file = new URL('marketplace-yandex-market.html', PAGES).pathname;
  const cli = new URL('../scripts/extract-product.mjs', import.meta.url).pathname;
  const run = spawnSync(process.execPath, [cli, INDEX['marketplace-yandex-market'].url, '--html', file], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.price, 435);
  const blocked = spawnSync(process.execPath, [cli, 'https://market.yandex.ru/x', '--html', new URL('captcha-yandex-market.html', PAGES).pathname], { encoding: 'utf8' });
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).ok, false);
});

test('a shop closed for the country is a denial, not a page', () => {
  const html = '<title>Sanctions Policy - Our House Rules | Etsy</title><h1>Sanctions Policy</h1>';
  const result = extractProduct(html, 'https://www.etsy.com/listing/1');
  assert.equal(result.ok, false);
  assert.match(result.reason, /denied access/);
});

test('Yandex captcha title is a check page', () => {
  assert.equal(detectBlock('<title>\u0412\u044b \u043d\u0435 \u0440\u043e\u0431\u043e\u0442?</title>').kind, 'check');
});
