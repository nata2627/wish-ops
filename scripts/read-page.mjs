#!/usr/bin/env node
// Prints a page's title, text and links as JSON: for search and catalog pages.
// Usage: node scripts/read-page.mjs <url> [--browser] [--html saved.html]
// --browser skips the plain request and opens the page in Chrome right away,
// for pages that build their content with scripts.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { detectBlock } from '../src/extract.mjs';
import { readPage } from '../src/read.mjs';
import { fetchPage, openInBrowser } from '../src/sources/browser.mjs';

const { positionals: [url], values } = parseArgs({ allowPositionals: true, options: { html: { type: 'string' }, browser: { type: 'boolean' } } });
if (!url) {
  console.error('Usage: node scripts/read-page.mjs <url> [--browser] [--html saved.html]');
  process.exit(2);
}

const SETTLE_MS = 10000;
const log = (line) => console.error(line);
let page;
if (values.html) {
  const html = await readFile(values.html, 'utf8');
  const block = detectBlock(html);
  page = block ? { ok: false, html, url, via: 'file', reason: block.reason } : { ok: true, html, url, via: 'file' };
} else if (values.browser) {
  page = await openInBrowser(url, { settleMs: SETTLE_MS, onCheck: (reason) => log(`${reason}. Solve it in the open browser window; waiting up to 180 seconds.`) });
} else {
  page = await fetchPage(url, { log, browser: { settleMs: SETTLE_MS } });
}

const result = page.ok
  ? { ok: true, url: page.url, via: page.via, ...readPage(page.html, page.url) }
  : { ok: false, url: page.url ?? url, via: page.via, reason: page.reason };
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.ok ? 0 : 1;
