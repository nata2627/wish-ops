#!/usr/bin/env node
// Prints what a store page says about an item, as JSON.
// Usage: node scripts/extract-product.mjs <url> [--wait seconds] [--html saved.html]
// With --html the page is read from the file and <url> is only its address. --wait gives a
// person time to pass a captcha in the browser window (see read-page.mjs).
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { extractProduct } from '../src/extract.mjs';
import { fetchPage } from '../src/sources/browser.mjs';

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

const { positionals: [url], values } = parseArgs({ allowPositionals: true, options: { html: { type: 'string' }, wait: { type: 'string' } } });
if (!url) {
  console.error('Usage: node scripts/extract-product.mjs <url> [--wait seconds] [--html saved.html]');
  process.exit(2);
}

let result;
if (values.html) {
  result = extractProduct(await readFile(values.html, 'utf8'), url);
} else {
  const browser = values.wait ? { waitForPersonMs: Number(values.wait) * 1000 } : {};
  const page = await fetchPage(url, { browser, log: (line) => console.error(line) });
  if (!page.ok) {
    result = { ok: false, url, via: page.via, ...(page.needs_person ? { needs_person: true } : {}), reason: page.reason };
  } else {
    result = extractProduct(page.html, page.url);
    if (result.ok && result.price === null && !result.price_min) {
      const shopify = await shopifyJson(page.url);
      if (shopify) result = extractProduct(page.html, page.url, { shopify });
    }
    result.via = page.via;
  }
}
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
