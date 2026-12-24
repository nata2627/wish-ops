// Reads name, price, currency, availability and photo from a store page.
// Only what the page states in markup or in a seller's post is returned: a price that
// cannot be tied to one of those comes back as null with a reason, never as a guess.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

const stripTags = (html) => decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t ]+/g, ' ').trim();

function attributes(tag) {
  const attrs = {};
  for (const [, name, , value = ''] of tag.matchAll(/([\w:-]+)(\s*=\s*"([^"]*)"|\s*=\s*'([^']*)')?/g)) attrs[name.toLowerCase()] = decodeEntities(value);
  return attrs;
}

function metaTags(html) {
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(tag);
    const key = attrs.property ?? attrs.name ?? attrs.itemprop;
    if (key && attrs.content !== undefined && !(key in meta)) meta[key.toLowerCase()] = attrs.content.replace(/\s+/g, ' ').trim();
  }
  return meta;
}

const asArray = (value) => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);
const typeOf = (node) => asArray(node?.['@type']).map(String);

function jsonLdNodes(html) {
  const nodes = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    nodes.push(node);
    walk(node['@graph']);
  };
  for (const [, body] of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(body.trim()));
    } catch {
      // A broken block on a store page is common and says nothing about the others.
    }
  }
  return nodes;
}

// Russian words in patterns are escaped so this file stays in English.
// RUR is the pre-1998 code that some Russian shop engines still print.
const CURRENCY_ALIASES = { RUR: 'RUB' };
const SYMBOLS = [
  [/₽|\u0440\u0443\u0431\.?|(?<!\p{L})\u0440\.(?!\p{L})|\brub\b/iu, 'RUB'],
  [/€|\beur\b/i, 'EUR'],
  [/£|\bgbp\b/i, 'GBP'],
  [/\$|\busd\b/i, 'USD'],
];

export function normalizeCurrency(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (/^[A-Za-z]{3}$/.test(text)) return CURRENCY_ALIASES[text.toUpperCase()] ?? text.toUpperCase();
  return SYMBOLS.find(([re]) => re.test(text))?.[1] ?? null;
}

const SCHEMA_WORDS = {
  InStock: 'in stock', InStoreOnly: 'in store only', OnlineOnly: 'in stock', LimitedAvailability: 'limited',
  OutOfStock: 'out of stock', SoldOut: 'sold out', Discontinued: 'discontinued', PreOrder: 'preorder',
  PreSale: 'preorder', BackOrder: 'backorder', NewCondition: 'new', UsedCondition: 'used',
  RefurbishedCondition: 'refurbished', DamagedCondition: 'damaged',
};
const schemaWord = (value) => {
  if (!value) return null;
  const key = String(value).split('/').pop();
  return SCHEMA_WORDS[key] ?? null;
};

function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.replace(/[\s ]/g, '');
  // "1.234,50" and "1,234.50": the last separator followed by 1 or 2 digits is the decimal one.
  const match = text.match(/^\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?$|^\d+(?:[.,]\d{1,2})?$/);
  if (!match) return null;
  const decimal = text.match(/[.,](\d{1,2})$/);
  const whole = (decimal ? text.slice(0, -decimal[0].length) : text).replace(/[.,]/g, '');
  return Number(decimal ? `${whole}.${decimal[1]}` : whole);
}

function offersOf(product) {
  const offers = [];
  const collect = (offer) => {
    for (const item of asArray(offer)) {
      if (typeOf(item).includes('AggregateOffer')) {
        if (item.offers) collect(item.offers);
        else offers.push({ low: item.lowPrice, high: item.highPrice, currency: item.priceCurrency, availability: item.availability });
      } else if (item && typeof item === 'object') {
        const spec = asArray(item.priceSpecification)[0];
        offers.push({ price: item.price ?? spec?.price, currency: item.priceCurrency ?? spec?.priceCurrency, availability: item.availability, condition: item.itemCondition });
      }
    }
  };
  collect(product.offers);
  if (!offers.length) for (const variant of asArray(product.hasVariant)) collect(variant.offers);
  return offers;
}

// Shops list thumbnails first (Shopify: ?width=100); without the size parameters the CDN serves the original.
const firstImage = (value) => {
  const image = asArray(value)[0];
  const link = typeof image === 'string' ? image : image?.url ?? image?.contentUrl ?? null;
  return link?.replace(/([?&])(width|height)=\d+&?/g, '$1').replace(/[?&]$/, '') ?? null;
};

function priceFields(amounts, currency) {
  const prices = [...new Set(amounts.filter((a) => a !== null))].sort((a, b) => a - b);
  if (!prices.length) return null;
  if (prices.length === 1) return { price: prices[0], currency };
  return { price: null, price_min: prices[0], price_max: prices.at(-1), currency };
}

function parseRating(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 && value <= 5 ? Math.round(value * 100) / 100 : null;
  if (typeof value !== 'string') return null;
  const num = Number(value.trim().replace(',', '.'));
  return Number.isFinite(num) && num > 0 && num <= 5 ? Math.round(num * 100) / 100 : null;
}

function parseCount(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
  if (typeof value !== 'string') return null;
  const digits = value.replace(/[\s\u00a0,]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

function ratingFromNode(node) {
  const agg = asArray(node?.aggregateRating)[0];
  if (!agg || typeof agg !== 'object') return {};
  const rating = parseRating(agg.ratingValue);
  const reviews_count = parseCount(agg.reviewCount ?? agg.ratingCount);
  return {
    ...(rating !== null ? { rating } : {}),
    ...(reviews_count !== null ? { reviews_count } : {}),
  };
}

function fromJsonLd(nodes) {
  const product = nodes.find((n) => typeOf(n).includes('Product') && n.offers)
    ?? nodes.find((n) => typeOf(n).includes('ProductGroup'))
    ?? nodes.find((n) => typeOf(n).includes('Product'));
  if (!product) return null;
  const offers = offersOf(product);
  const currencies = [...new Set(offers.map((o) => normalizeCurrency(o.currency)).filter(Boolean))];
  const amounts = offers.flatMap((o) => (o.low !== undefined ? [parseAmount(o.low), parseAmount(o.high)] : [parseAmount(o.price)]));
  const result = {
    name: product.name ? decodeEntities(String(product.name)).trim() : null,
    image_url: firstImage(product.image) ?? firstImage(asArray(product.hasVariant)[0]?.image),
    availability: schemaWord(offers.find((o) => schemaWord(o.availability) === 'in stock')?.availability ?? offers[0]?.availability),
    condition: schemaWord(offers[0]?.condition),
    ...ratingFromNode(product),
  };
  if (currencies.length > 1) return { ...result, reason: `offers in several currencies: ${currencies.join(', ')}` };
  const prices = priceFields(amounts, currencies[0] ?? null);
  return prices ? { ...result, ...prices } : { ...result, reason: 'product markup has no price' };
}

function ratingFromMicrodata(html) {
  const r = html.match(/itemprop=["']ratingValue["'][^>]*content=["']([^"']+)["']|content=["']([^"']+)["'][^>]*itemprop=["']ratingValue["']/i);
  const c = html.match(/itemprop=["'](?:reviewCount|ratingCount)["'][^>]*content=["']([^"']+)["']|content=["']([^"']+)["'][^>]*itemprop=["'](?:reviewCount|ratingCount)["']/i);
  const rating = parseRating(r?.[1] ?? r?.[2]);
  const reviews_count = parseCount(c?.[1] ?? c?.[2]);
  return {
    ...(rating !== null ? { rating } : {}),
    ...(reviews_count !== null ? { reviews_count } : {}),
  };
}

function fromMicrodata(html, text) {
  const price = html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']|content=["']([^"']+)["'][^>]*itemprop=["']price["']/i);
  if (!price) return null;
  const amount = parseAmount(price[1] ?? price[2]);
  if (amount === null) return null;
  const currencyTag = html.match(/itemprop=["']priceCurrency["'][^>]*content=["']([^"']+)["']/i);
  return { price: amount, currency: normalizeCurrency(currencyTag?.[1]) ?? currencyNear(text, amount) };
}

// For markup that gives the amount but not the currency: the same amount written
// next to a currency sign in the visible text.
function currencyNear(text, amount) {
  const whole = String(Math.trunc(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s., ]?');
  const match = text.match(new RegExp(`(?<![\\d.,])${whole}(?:[.,]\\d{1,2})?\\s?(€|\\$|£|₽|\u0440\u0443\u0431|eur|usd|gbp|rub)|(€|\\$|£)\\s?${whole}(?![\\d])`, 'i'));
  return match ? normalizeCurrency(match[1] ?? match[2]) : null;
}

function fromOpenGraph(meta) {
  const amount = parseAmount(meta['product:price:amount'] ?? meta['og:price:amount']);
  if (amount === null) return null;
  return { price: amount, currency: normalizeCurrency(meta['product:price:currency'] ?? meta['og:price:currency']) };
}

// A check page can be passed by a person in the browser window; a denial cannot.
// Avito's "access restricted" title is a check: it let the page through after about 6 s.
const CHECK_TITLES = /not a robot|\u043d\u0435 \u0440\u043e\u0431\u043e\u0442|captcha|are you (a )?human|just a moment|verify you are|antibot challenge|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435, \u0447\u0442\u043e|\u0434\u043e\u0441\u0442\u0443\u043f \u043e\u0433\u0440\u0430\u043d\u0438\u0447\u0435\u043d|\u043f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u0431\u0435\u0437\u043e\u043f\u0430\u0441\u043d\u043e\u0441\u0442\u0438/i;
const DENIED_TITLES = /access denied|attention required|forbidden|sanctions policy/i;
// Yandex SmartCaptcha, Alibaba Baxia, Lamoda security check.
const CHECK_URLS = /\/showcaptcha|_____tmd_____|\/punish\b|\/xpvnsulc\b/i;
// Ozon's antibot, Avito's IP check, Yandex's request check, Lamoda's security check.
// Only on short pages: a full product page may quote any of these words in a review.
const CHECK_TEXTS = /\u043f\u043e\u0445\u043e\u0436\u0435, \u043d\u0435\u0442 \u0441\u043e\u0435\u0434\u0438\u043d\u0435\u043d\u0438\u044f|\u043f\u0440\u043e\u0431\u043b\u0435\u043c\S* \u0441 IP|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435, \u0447\u0442\u043e \u0437\u0430\u043f\u0440\u043e\u0441\u044b \u043e\u0442\u043f\u0440\u0430\u0432\u043b\u044f\u043b\u0438 \u0432\u044b|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435, \u0447\u0442\u043e \u0432\u044b \u0447\u0435\u043b\u043e\u0432\u0435\u043a/i;
const SHORT_PAGE = 3000;

// url: where the page ended up, when known; a captcha often lives at its own address.
export function detectBlock(html, { url = '' } = {}) {
  const title = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  if (CHECK_TITLES.test(title)) return { kind: 'check', reason: `the store showed a check page ("${title}")` };
  if (DENIED_TITLES.test(title)) return { kind: 'denied', reason: `the store denied access ("${title}")` };
  if (CHECK_URLS.test(url)) return { kind: 'check', reason: `the store sent the page to a check (${new URL(url).pathname})` };
  const text = stripTags(html.replace(/<(script|style|noscript|noframes|template)\b[\s\S]*?<\/\1>/gi, ''));
  const marker = text.length < SHORT_PAGE && text.match(CHECK_TEXTS);
  if (marker) return { kind: 'check', reason: `the store showed a check page ("${marker[0]}")` };
  return null;
}

const SHIPPING_WORDS = /\u0434\u043e\u0441\u0442\u0430\u0432\u043a|\u043e\u0442\u043f\u0440\u0430\u0432\u043a|\u043f\u0435\u0440\u0435\u0441\u044b\u043b|shipping|delivery|postage|versand|livraison|envío/i;
const PRICE_WORDS = /\u0446\u0435\u043d\u0430|\u0441\u0442\u043e\u0438\u043c\u043e\u0441\u0442\u044c|price|preis|prix|precio|prezzo/i;
const POST_AMOUNT = '(?:\\d{1,3}(?:[\\s\u00a0.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const POST_PRICE = new RegExp(`(${POST_AMOUNT})\\s?(₽|\u0440\u0443\u0431\\.?|\u0440\\.(?!\\p{L})|€|\\$|£|eur|usd|rub)|(€|\\$|£)\\s?(${POST_AMOUNT})`, 'giu');

// Sellers write the item price and the shipping price in one post, often on
// neighboring lines. Amounts after a shipping word on the same line, and on the
// line right after it, are shipping; if some line says "price", only such lines count.
export function pricesInPost(text) {
  const lines = text.split(/\n|(?<=[.!?])\s/).map((line) => {
    const shipping = line.search(SHIPPING_WORDS);
    const kept = shipping === -1 ? line : line.slice(0, shipping);
    const amounts = [...kept.matchAll(POST_PRICE)]
      .map((m) => ({ amount: parseAmount((m[1] ?? m[4]).trim()), currency: normalizeCurrency(m[2] ?? m[3]) }))
      .filter((p) => p.amount !== null && p.amount > 0);
    return { amounts, labeled: PRICE_WORDS.test(kept), shipping: shipping !== -1 };
  });
  const labeled = lines.filter((l) => l.labeled && l.amounts.length);
  if (labeled.length) return labeled.flatMap((l) => l.amounts);
  return lines.filter((l, i) => !lines[i - 1]?.shipping).flatMap((l) => l.amounts);
}

function telegramPost(html, url) {
  const id = url.match(/t\.me\/(?:s\/)?([\w]+)\/(\d+)/);
  const blocks = html.split(/(?=<div class="tgme_widget_message_wrap)/).slice(1);
  const block = (id && blocks.find((b) => b.includes(`data-post="${id[1]}/${id[2]}"`))) ?? (id ? null : blocks.at(-1));
  if (!block) return { reason: 'the post is not in the public channel feed' };
  const channel = block.match(/data-post="([\w]+)\/(\d+)"/);
  const textHtml = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '';
  const text = stripTags(textHtml);
  const photo = block.match(/tgme_widget_message_(?:photo_wrap|video_thumb|roundvideo_thumb)[^>]*background-image:url\('([^']+)'\)/)?.[1]
    ?? block.match(/<video\b[^>]*\bposter="([^"]+)"/i)?.[1]
    ?? null;
  const mention = text.match(/(?<![\w@])@([A-Za-z]\w{4,31})/)?.[1];
  const prices = pricesInPost(text);
  const currencies = [...new Set(prices.map((p) => p.currency))];
  const result = {
    name: text.split('\n').map((l) => l.trim()).find((l) => /\p{L}/u.test(l))?.slice(0, 160) ?? null,
    image_url: photo,
    url: `https://t.me/${channel[1]}/${channel[2]}`,
    store: stripTags(block.match(/tgme_widget_message_owner_name[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? channel[1]),
    store_type: 'telegram',
    contact: mention ? `@${mention}` : `https://t.me/${channel[1]}`,
    posted_at: block.match(/<time[^>]*datetime="([^"]+)"/)?.[1] ?? null,
    text,
  };
  if (!prices.length) return { ...result, reason: 'the post has no price' };
  if (currencies.length > 1) return { ...result, reason: 'prices in several currencies in one post' };
  const fields = priceFields(prices.map((p) => p.amount), currencies[0]);
  if (fields.price === null) return { ...result, reason: `several prices in one post: ${[...new Set(prices.map((p) => p.amount))].join(', ')}`, price_candidates: prices.map((p) => p.amount) };
  return { ...result, ...fields, price_source: 'post' };
}

// Wildberries item pages carry no price markup; the page loads its card from
// /__internal/u-card/cards/v4/detail. Prices there are in kopecks and without WB Wallet;
// stocks are per size, so a size list can be told apart from sizes in stock.
export function fromWildberries(data, nm) {
  const product = (data?.products ?? data?.data?.products ?? []).find((p) => p.id === nm);
  if (!product) return null;
  const sizes = (product.sizes ?? []).map((s) => ({
    name: s.origName && s.origName !== '0' ? s.origName : s.name || null,
    price: Number.isFinite(s.price?.product) ? s.price.product / 100 : null,
    in_stock: (s.stocks ?? []).some((stock) => stock.qty > 0),
  }));
  const inStock = sizes.filter((s) => s.in_stock);
  const rating = parseRating(product.reviewRating ?? product.rating);
  const reviews_count = parseCount(product.feedbacks);
  const result = {
    store: 'Wildberries',
    ...(product.supplier ? { seller: product.supplier } : {}),
    availability: inStock.length ? 'in stock' : 'out of stock',
    ...(sizes.some((s) => s.name) ? { sizes } : {}),
    ...(rating !== null ? { rating } : {}),
    ...(reviews_count !== null ? { reviews_count } : {}),
  };
  const prices = priceFields(inStock.map((s) => s.price), 'RUB');
  if (!prices) return { ...result, price: null, reason: 'sold out on Wildberries, no price shown' };
  return { ...result, ...prices };
}

export function fromShopifyJson(data) {
  const product = data?.product;
  if (!product) return null;
  const prices = priceFields((product.variants ?? []).map((v) => parseAmount(v.price)), null);
  const available = (product.variants ?? []).some((v) => v.available);
  return {
    name: product.title ?? null,
    image_url: product.image?.src ?? product.images?.[0]?.src ?? null,
    ...(prices ?? {}),
    ...('available' in (product.variants?.[0] ?? {}) ? { availability: available ? 'in stock' : 'out of stock' } : {}),
  };
}

// IKEA has no schema.org Product; its item page carries the product as JSON with the
// currency right before the price (18.11, one such pair per page).
const IKEA_PRICE = /"currencyCode":"([A-Z]{3})","price":([\d.]+)/;

function fromIkea(html, url) {
  if (!/(^|\.)ikea\.com$/.test(new URL(url).hostname)) return null;
  const found = html.match(IKEA_PRICE);
  return found ? { price: Number(found[2]), currency: found[1] } : null;
}

const absolute = (link, base) => {
  if (!link) return null;
  try {
    return new URL(link, base).href;
  } catch {
    return null;
  }
};

// Fallback for brand sites (WooCommerce, InSales) that omit og:image and JSON-LD image.
const NOISE_IMAGE = /(?:^|[/._-])(logo|icon|favicon|sprite|pixel|spacer|blank|avatar|badge|payment|visa|mastercard|mir|sbp|loader|spinner)(?:[/._-]|$)|\.svg(?:\?|$)/i;

function fallbackHtmlImage(html, base) {
  const link = html.match(/<link\b[^>]*rel=["']image_src["'][^>]*href=["']([^"']+)["']|<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']image_src["']/i);
  const linkUrl = validImageUrl(link?.[1] ?? link?.[2], base);
  if (linkUrl) return linkUrl;
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const attrs = attributes(tag);
    const raw = attrs.src || attrs['data-src'] || attrs['data-lazy-src'] || attrs['data-original'];
    if (!raw || raw.startsWith('data:')) continue;
    const candidate = validImageUrl(raw, base);
    if (!candidate) continue;
    const pathPart = new URL(candidate).pathname;
    if (NOISE_IMAGE.test(pathPart) || NOISE_IMAGE.test(attrs.class ?? '') || NOISE_IMAGE.test(attrs.alt ?? '')) continue;
    const w = Number(attrs.width);
    const h = Number(attrs.height);
    if ((Number.isFinite(w) && w > 0 && w < 80) || (Number.isFinite(h) && h > 0 && h < 80)) continue;
    return candidate;
  }
  return null;
}
const validImageUrl = (link, base) => {
  const resolved = absolute(typeof link === 'string' ? link.trim() : null, base);
  if (!resolved) return null;
  try {
    const parsed = new URL(resolved);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if ((parsed.pathname === '/' || parsed.pathname === '') && !parsed.search) return null;
    return resolved;
  } catch {
    return null;
  }
};

const TRACKING = /^(utm_\w+|ref|refid|clid|mclid|distr_type|pp|gclid|fbclid|yclid|_pos|_sid|_ss|_psq|_v)$/i;

export function cleanUrl(link) {
  const url = new URL(link);
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  url.hash = '';
  return url.href;
}

export function normalizeTelegramUrl(link) {
  try {
    const u = new URL(link);
    if (!/^(www\.)?t\.me$/i.test(u.hostname)) return link;
    // Public Telegram post pages without /s/ return an embed stub without the feed HTML.
    const m = u.pathname.match(/^\/([A-Za-z]\w{3,})\/(\d+)\/?$/);
    if (m) return `https://t.me/s/${m[1]}/${m[2]}`;
    const ch = u.pathname.match(/^\/([A-Za-z]\w{3,})\/?$/);
    if (ch && ch[1].toLowerCase() !== 's') return `https://t.me/s/${ch[1]}`;
    return link;
  } catch {
    return link;
  }
}

export const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

// Marketplaces print the price for their own bank card in big digits. Friends buying from the
// poster may not have that card, so `price` is the price without it and the card price comes
// back separately. Yandex Market puts the Pay price into its schema.org Offer (17.11: 490 with
// Pay, 500 without); Ozon's Offer already has the price without the card.
const YANDEX_PAY = /"mainPrice":\{"price":\{"value":([\d.]+),"currency":"\w+"\},"type":"[^"]*","subtype":"ya-card"\},"oldPrices":\[([^\]]*)\]/;
const OZON_CARD = /"cardPrice":"([^"]+)","price":"([^"]+)"/;
const amountIn = (text) => parseAmount(text.replace(/[^\d.,]/g, ''));

function withoutCard(html, price) {
  const pay = html.match(YANDEX_PAY);
  if (pay && Number(pay[1]) === price) {
    const regular = pay[2].match(/"value":([\d.]+),"currency":"\w+"\},"type":"regular"/);
    if (!regular) return { price: null, reason: 'the page shows only the price with the Yandex Pay card' };
    return { price: Number(regular[1]), card_price: { amount: price, card: 'Yandex Pay' } };
  }
  // Ozon keeps its widget state as JSON inside an HTML attribute.
  const ozon = html.replace(/&quot;/g, '"').match(OZON_CARD);
  if (ozon) {
    const [card, plain] = [amountIn(ozon[1]), amountIn(ozon[2])];
    if (card !== null && plain !== null && card < plain && (price === card || price === plain)) {
      return { price: plain, card_price: { amount: card, card: 'Ozon Card' } };
    }
  }
  return null;
}

// html: the page as fetched; url: where it came from; shopify: parsed /products/<handle>.json, if any.
export function extractProduct(html, url, { checkedAt = today(), shopify = null } = {}) {
  const block = detectBlock(html, { url });
  if (block) return { ok: false, url, reason: block.reason };

  const base = { ok: true, url: cleanUrl(url) };
  if (/^https?:\/\/(www\.)?t\.me\//.test(url) || html.includes('tgme_widget_message_wrap')) {
    const post = telegramPost(html, url);
    if (post.price === undefined && post.price_min === undefined) return { ...base, ...post, price: null };
    return { ...base, ...post, checked_at: checkedAt };
  }

  const meta = metaTags(html);
  const text = stripTags(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ''));
  const ld = fromJsonLd(jsonLdNodes(html));
  const shop = shopify ? fromShopifyJson(shopify) : null;
  const hasPrice = (s) => s && (s.price !== undefined || s.price_min !== undefined);
  const priced = [ld, fromMicrodata(html, text), fromOpenGraph(meta), shop, fromIkea(html, url)].find(hasPrice);

  const name = ld?.name ?? meta['og:title'] ?? shop?.name ?? (stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') || null);
  const microRating = ratingFromMicrodata(html);
  const rating = ld?.rating ?? microRating.rating ?? null;
  const reviews_count = ld?.reviews_count ?? microRating.reviews_count ?? null;
  const result = {
    ...base,
    // Some shops encode entities twice in og:title ("&amp;amp;").
    name: name && decodeEntities(name),
    store: meta['og:site_name'] ?? new URL(url).hostname.replace(/^www\./, ''),
    image_url: [meta['og:image:secure_url'], meta['og:image'], ld?.image_url, shop?.image_url]
      .map((candidate) => validImageUrl(candidate, url))
      .find(Boolean) ?? fallbackHtmlImage(html, url),
    availability: ld?.availability ?? schemaWord(meta['product:availability'] ?? meta['og:availability']) ?? shop?.availability ?? null,
    condition: ld?.condition ?? schemaWord(meta['product:condition']) ?? null,
    ...(rating !== null ? { rating } : {}),
    ...(reviews_count !== null ? { reviews_count } : {}),
  };
  for (const key of ['availability', 'condition']) if (!result[key]) delete result[key];
  if (!priced) return { ...result, price: null, reason: ld?.reason ?? 'no price in the page markup' };
  const fields = { price: priced.price, ...(priced.price_min !== undefined ? { price_min: priced.price_min, price_max: priced.price_max } : {}), currency: priced.currency };
  if (!fields.currency) return { ...result, price: null, reason: `the markup has the amount ${priced.price ?? `${priced.price_min}-${priced.price_max}`} but no currency` };
  const card = fields.price !== undefined ? withoutCard(html, fields.price) : null;
  if (card?.price === null) return { ...result, price: null, reason: card.reason };
  if (card) Object.assign(fields, { price: card.price, card_price: { ...card.card_price, currency: fields.currency } });
  return { ...result, ...fields, price_source: 'markup', checked_at: checkedAt };
}
