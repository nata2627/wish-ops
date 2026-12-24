import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cleanUrl, detectBlock, extractProduct, fromShopifyJson, fromWildberries, normalizeCurrency, normalizeTelegramUrl, pricesInPost } from '../src/extract.mjs';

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
  const file = fileURLToPath(new URL('marketplace-yandex-market.html', PAGES));
  const cli = fileURLToPath(new URL('../scripts/extract-product.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [cli, INDEX['marketplace-yandex-market'].url, '--html', file], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.price, 444);
  const blocked = spawnSync(process.execPath, [cli, 'https://market.yandex.ru/x', '--html', fileURLToPath(new URL('captcha-yandex-market.html', PAGES))], { encoding: 'utf8' });
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).ok, false);
});

test('root or empty og:image falls back to product JSON-LD photo', () => {
  const html = `<html><head>
    <meta property="og:title" content="Toothbrush">
    <meta property="og:image" content="/">
    <script type="application/ld+json">{"@type":"Product","name":"Toothbrush","image":"https://shop.example/img/brush.jpg","offers":{"@type":"Offer","price":13990,"priceCurrency":"RUB"}}</script>
  </head><body></body></html>`;
  const result = extractProduct(html, 'https://shop.example/product/brush/');
  assert.equal(result.image_url, 'https://shop.example/img/brush.jpg');

  const noLd = `<html><head><meta property="og:title" content="X"><meta property="og:image" content="https://shop.example/"></head></html>`;
  assert.equal(extractProduct(noLd, 'https://shop.example/p/1').image_url, null);
});

test('fallback HTML image skips logos and picks product img', () => {
  const html = `<html><head><title>LED Mask</title></head><body>
    <img src="/assets/logo.png" class="site-logo">
    <img src="/images/pixel.svg">
    <img data-src="/uploads/led-mask-main.jpg" width="600" height="600" alt="LED Mask">
  </body></html>`;
  const result = extractProduct(html, 'https://brand.example/product/led-mask');
  assert.equal(result.image_url, 'https://brand.example/uploads/led-mask-main.jpg');
});

test('Lamoda security check title, text and URL are detected as checks', () => {
  assert.equal(detectBlock('<title>\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u0431\u0435\u0437\u043e\u043f\u0430\u0441\u043d\u043e\u0441\u0442\u0438</title>').kind, 'check');
  assert.equal(detectBlock('<body><p>\u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435, \u0447\u0442\u043e \u0432\u044b \u0447\u0435\u043b\u043e\u0432\u0435\u043a</p></body>').kind, 'check');
  assert.equal(detectBlock('<html><body></body></html>', { url: 'https://www.lamoda.ru/xpvnsulc/challenge' }).kind, 'check');
});

test('ratings and review counts come from JSON-LD and Wildberries card data', () => {
  const html = `<html><head><script type="application/ld+json">{
    "@type":"Product","name":"Mask","aggregateRating":{"ratingValue":"4,8","reviewCount":"124"},
    "offers":{"@type":"Offer","price":19900,"priceCurrency":"RUB"}
  }</script></head></html>`;
  const res = extractProduct(html, 'https://shop.example/p/mask');
  assert.equal(res.rating, 4.8);
  assert.equal(res.reviews_count, 124);

  const wb = fromWildberries({ products: [{ id: 7, supplier: 'Brand', reviewRating: 4.9, feedbacks: 310, sizes: [{ price: { product: 500000 }, stocks: [{ qty: 2 }] }] }] }, 7);
  assert.equal(wb.rating, 4.9);
  assert.equal(wb.reviews_count, 310);
});

test('Telegram post: /s/ normalization, video thumb fallback and thousand-dot prices', () => {
  assert.equal(normalizeTelegramUrl('https://t.me/SunHead_leather/1742'), 'https://t.me/s/SunHead_leather/1742');
  assert.equal(normalizeTelegramUrl('https://t.me/s/SunHead_leather/1742'), 'https://t.me/s/SunHead_leather/1742');
  assert.equal(normalizeTelegramUrl('https://shop.example/p/1'), 'https://shop.example/p/1');

  assert.deepEqual(pricesInPost('Price 14.990₽, delivery 500₽').map((p) => p.amount), [14990]);
  assert.deepEqual(pricesInPost('Bag 1.250€').map((p) => p.amount), [1250]);

  const videoHtml = `<html><body><div class="tgme_widget_message_wrap"><div data-post="BrandShop/1742">
    <a class="tgme_widget_message_owner_name">BrandShop</a>
    <i class="tgme_widget_message_video_thumb" style="background-image:url('https://cdn4.telesco.pe/file/thumb.jpg')"></i>
    <div class="tgme_widget_message_text">Cow bag<br>14.990₽</div>
    <time datetime="2026-12-20T10:00:00+00:00"></time>
  </div></div></body></html>`;
  const res = extractProduct(videoHtml, 'https://t.me/s/BrandShop/1742', { checkedAt: '2026-12-24' });
  assert.equal(res.ok, true);
  assert.equal(res.price, 14990);
  assert.equal(res.currency, 'RUB');
  assert.equal(res.image_url, 'https://cdn4.telesco.pe/file/thumb.jpg');
  assert.equal(res.url, 'https://t.me/BrandShop/1742');
});

test('extract-product --with-text appends visible page text in one pass', () => {
  const file = fileURLToPath(new URL('marketplace-yandex-market.html', PAGES));
  const cli = fileURLToPath(new URL('../scripts/extract-product.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [cli, INDEX['marketplace-yandex-market'].url, '--html', file, '--with-text'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(typeof result.page_text, 'string');
  assert.ok(result.page_text.length > 50);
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

test('marketplace card prices stay out of the price', () => {
  const yandex = extract('marketplace-yandex-market');
  assert.deepEqual([yandex.price, yandex.card_price], [444, { amount: 435, card: 'Yandex Pay', currency: 'RUB' }]);

  const offer = (price) => `<script type="application/ld+json">{"@type":"Product","name":"Mug","offers":{"@type":"Offer","price":"${price}","priceCurrency":"RUB"}}</script>`;
  const ozonState = '<div data-state="{&quot;isAvailable&quot;:true,&quot;cardPrice&quot;:&quot;2\u2009329 \u20bd&quot;,&quot;price&quot;:&quot;2\u2009587 \u20bd&quot;}"></div>';
  for (const price of [2587, 2329]) {
    const ozon = extractProduct(offer(price) + ozonState, 'https://www.ozon.ru/product/mug-1/');
    assert.deepEqual([ozon.price, ozon.card_price], [2587, { amount: 2329, card: 'Ozon Card', currency: 'RUB' }]);
  }

  const payOnly = '"mainPrice":{"price":{"value":490,"currency":"RUR"},"type":"extraDiscount","subtype":"ya-card"},"oldPrices":[]';
  const onlyCard = extractProduct(offer(490) + `<script>${payOnly}</script>`, 'https://market.yandex.ru/card/x/1');
  assert.equal(onlyCard.price, null);
  assert.match(onlyCard.reason, /only the price with the Yandex Pay card/);
});

test('check pages are found by title, address and short text, not by words in a long page', () => {
  const noConnection = '\u041f\u043e\u0445\u043e\u0436\u0435, \u043d\u0435\u0442 \u0441\u043e\u0435\u0434\u0438\u043d\u0435\u043d\u0438\u044f';
  const restricted = '\u0414\u043e\u0441\u0442\u0443\u043f \u043e\u0433\u0440\u0430\u043d\u0438\u0447\u0435\u043d: \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u0430 \u0441 IP';
  assert.equal(detectBlock('<title>Shop</title>', { url: 'https://market.yandex.ru/showcaptcha?retpath=x' }).kind, 'check');
  assert.equal(detectBlock('<title>x</title>', { url: 'https://aliexpress.ru/_____tmd_____/punish?x5' }).kind, 'check');
  assert.equal(detectBlock(`<title>Ozon</title><p>${noConnection}</p>`).kind, 'check');
  assert.equal(detectBlock(`<title>${restricted}</title>`).kind, 'check');
  assert.equal(detectBlock('<title>Antibot Challenge Page</title>').kind, 'check');
  assert.equal(detectBlock('<title>Attention Required! | Cloudflare</title>').kind, 'denied');
  const review = `<p>${'Great mug. '.repeat(400)}</p><p>${noConnection}</p>`;
  assert.equal(detectBlock(`<title>Mug</title>${review}`), null);
  assert.equal(detectBlock('<title>Mug</title><p>Captcha-free checkout</p>', { url: 'https://shop.example/product/punisher-mug' }), null);
});

test('Wildberries card data: price without the wallet, stock per size', () => {
  const card = JSON.parse(readFileSync(new URL('wb-card-detail.json', PAGES), 'utf8'));
  assert.deepEqual(fromWildberries(card, 249949761), { store: 'Wildberries', seller: 'Arti&Ecopottery', availability: 'in stock', rating: 5, reviews_count: 114, price: 1450, currency: 'RUB' });
  assert.equal(fromWildberries(card, 1), null);

  const size = (name, kopecks, qty) => ({ origName: name, price: { basic: 900000, product: kopecks }, stocks: qty ? [{ qty }] : [] });
  const sweater = { products: [{ id: 7, sizes: [size('S', 500000, 2), size('M', 520000, 0), size('L', 540000, 1)] }] };
  const result = fromWildberries(sweater, 7);
  assert.deepEqual([result.price, result.price_min, result.price_max], [null, 5000, 5400]);
  assert.deepEqual(result.sizes.map((s) => [s.name, s.in_stock]), [['S', true], ['M', false], ['L', true]]);

  const soldOut = fromWildberries({ products: [{ id: 8, sizes: [size('M', 500000, 0)] }] }, 8);
  assert.deepEqual([soldOut.availability, soldOut.price], ['out of stock', null]);
  assert.match(soldOut.reason, /sold out/);
});

test('IKEA item page: price from the product JSON, only on ikea.com', () => {
  const html = '<html><head><title>BILLY Bookcase - IKEA</title><meta property="og:image" content="https://www.ikea.com/de/de/images/billy.jpg"></head>'
    + '<body><script>window.product={"itemNo":"40477340","currencyCode":"EUR","price":59.99,"minOrderQuantity":1}</script>'
    + `<p>${'BILLY bookcase. '.repeat(250)}</p></body></html>`;
  const ikea = extractProduct(html, 'https://www.ikea.com/de/de/p/billy-40477340/', { checkedAt: '2026-11-18' });
  assert.deepEqual([ikea.price, ikea.currency, ikea.price_source], [59.99, 'EUR', 'markup']);
  assert.equal(extractProduct(html, 'https://shop.example/p/billy/').price, null);
});
