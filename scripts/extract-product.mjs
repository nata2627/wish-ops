#!/usr/bin/env node
// Prints what a store page says about an item, as JSON.
// Usage: node scripts/extract-product.mjs <url> [--wait seconds] [--html saved.html]
// With --html the page is read from the file and <url> is only its address. --wait gives a
// person time to pass a captcha in the browser window (see read-page.mjs).
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { extractProduct, fromWildberries, normalizeTelegramUrl, today } from '../src/extract.mjs';
import { readPage } from '../src/read.mjs';
import { AUTO_WAIT_MS, checkMessage, fetchPage, openInBrowser, readActiveSession } from '../src/sources/browser.mjs';
import { pace } from '../src/sources/pace.mjs';

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function get(url) {
  const response = await fetch(url, { headers: { 'user-agent': USER_AGENT, 'accept-language': 'en,ru;q=0.8' }, signal: AbortSignal.timeout(20000) });
  return { status: response.status, body: await response.text(), url: response.url };
}

// Shopify serves every product as JSON next to its page, also when the page has no markup.
async function shopifyJson(url) {
  const page = new URL(url);
  if (!/\/products\/[^/]+\/?$/.test(page.pathname)) return null;
  page.pathname = `${page.pathname.replace(/\/$/, '')}.json`;
  page.search = '';
  const { status, body } = await get(page.href).catch(() => ({ status: 0 }));
  if (status !== 200) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

const WB_ITEM = /^https?:\/\/(?:www\.)?wildberries\.ru\/catalog\/(\d+)\/detail\.aspx/;
const WB_CARD = /\/__internal\/u-card\/cards\/v\d+\/detail\?/;

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// A Wildberries page is useful only in a browser, where it loads its card data. Chrome
// without a window got it for 3 cards of 3 on 23.11; an open browser session is reused first.
async function openWildberries(url, nm, waitForPersonMs, log) {
  await pace(url);
  if (await readActiveSession()) {
    log(`${url}: reusing open browser session`);
    return openInBrowser(url, { waitForPersonMs, collect: WB_CARD, settleMs: 10000, onCheck: (reason) => log(checkMessage(reason, waitForPersonMs)) });
  }
  const quiet = await openInBrowser(url, { hidden: true, collect: WB_CARD, settleMs: 10000, timeoutMs: 20000, waitForPersonMs: 15000, deadlineMs: 45000 });
  if (quiet.ok && quiet.responses.some((r) => fromWildberries(parseJson(r.body), nm))) return quiet;
  log(`${url}: without a window: ${quiet.ok ? 'no card data' : quiet.reason}, opening a browser window`);
  return openInBrowser(url, { waitForPersonMs, collect: WB_CARD, settleMs: 10000, onCheck: (reason) => log(checkMessage(reason, waitForPersonMs)) });
}

const { positionals: [url], values } = parseArgs({ allowPositionals: true, options: { html: { type: 'string' }, wait: { type: 'string' }, 'with-text': { type: 'boolean', default: false } } });
if (!url) {
  console.error('Usage: node scripts/extract-product.mjs <url> [--wait seconds] [--with-text] [--html saved.html]');
  process.exit(2);
}

let result;
let sourceHtml = null;
let sourceUrl = url;
if (values.html) {
  sourceHtml = await readFile(values.html, 'utf8');
  result = extractProduct(sourceHtml, url);
} else {
  const log = (line) => console.error(line);
  const waitForPersonMs = values.wait ? Number(values.wait) * 1000 : AUTO_WAIT_MS;
  const targetUrl = normalizeTelegramUrl(url);
  const wb = targetUrl.match(WB_ITEM);
  const page = wb ? await openWildberries(targetUrl, Number(wb[1]), waitForPersonMs, log) : await fetchPage(targetUrl, { browser: { waitForPersonMs }, log });
  if (!page.ok) {
    result = { ok: false, url, via: page.via, ...(page.needs_person ? { needs_person: true } : {}), reason: page.reason };
  } else {
    sourceHtml = page.html;
    sourceUrl = page.url;
    result = extractProduct(page.html, page.url);
    if (result.ok && result.price === null && !result.price_min) {
      const shopify = await shopifyJson(page.url);
      if (shopify) result = extractProduct(page.html, page.url, { shopify });
    }
    const card = wb && page.responses.map((r) => parseJson(r.body)).map((data) => fromWildberries(data, Number(wb[1]))).find(Boolean);
    if (card) {
      delete result.reason;
      Object.assign(result, card, card.price === null && !card.price_min ? {} : { price_source: 'markup', checked_at: today() });
    }
    result.via = page.via;
  }
}
if (values['with-text'] && result.ok && sourceHtml) {
  result.page_text = readPage(sourceHtml, sourceUrl, { maxText: 4000 }).text;
}
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
