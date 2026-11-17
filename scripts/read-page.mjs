#!/usr/bin/env node
// Prints a page's title, text and links as JSON: for search and catalog pages.
// Usage: node scripts/read-page.mjs <url> [--browser] [--wait seconds] [--html saved.html]
// --browser skips the plain request and opens the page in Chrome right away,
// for pages that build their content with scripts. --wait gives a person time to pass a
// captcha in the window; without it a check that does not pass by itself ends in needs_person.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { detectBlock } from '../src/extract.mjs';
import { readPage } from '../src/read.mjs';
import { AUTO_WAIT_MS, checkMessage, fetchPage, openInBrowser } from '../src/sources/browser.mjs';

const { positionals: [url], values } = parseArgs({ allowPositionals: true, options: { html: { type: 'string' }, browser: { type: 'boolean' }, wait: { type: 'string' } } });
if (!url) {
  console.error('Usage: node scripts/read-page.mjs <url> [--browser] [--wait seconds] [--html saved.html]');
  process.exit(2);
}

const SETTLE_MS = 10000;
const waitForPersonMs = values.wait ? Number(values.wait) * 1000 : AUTO_WAIT_MS;
const log = (line) => console.error(line);
let page;
if (values.html) {
  const html = await readFile(values.html, 'utf8');
  const block = detectBlock(html, { url });
  page = block ? { ok: false, html, url, via: 'file', reason: block.reason } : { ok: true, html, url, via: 'file' };
} else if (values.browser) {
  page = await openInBrowser(url, { settleMs: SETTLE_MS, waitForPersonMs, onCheck: (reason) => log(checkMessage(reason, waitForPersonMs)) });
} else {
  page = await fetchPage(url, { log, browser: { settleMs: SETTLE_MS, waitForPersonMs } });
}

const result = page.ok
  ? { ok: true, url: page.url, via: page.via, ...readPage(page.html, page.url) }
  : { ok: false, url: page.url ?? url, via: page.via, ...(page.needs_person ? { needs_person: true } : {}), reason: page.reason };
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.ok ? 0 : 1;
