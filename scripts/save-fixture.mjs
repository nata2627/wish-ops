#!/usr/bin/env node
// Saves a store page as a test fixture, cut down to what the extractor reads:
// head meta tags, JSON-LD and visible text. Scripts, styles and SVG make up most
// of a real page and would bloat the repository without changing any test.
// Usage: node scripts/save-fixture.mjs <url> <name> [--html saved.html] [--redact "text=replacement" ...]
// --html takes a page saved by another client, for sites that answer Node's fetch with a captcha.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const DIR = new URL('../tests/fixtures/pages/', import.meta.url);
const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export function slim(html) {
  return html
    .replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<(style|svg|noscript|template|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s(srcset|sizes|data-(?!post)[\w-]+)="[^"]*"/gi, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { positionals: [url, name], values } = parseArgs({ allowPositionals: true, options: { html: { type: 'string' }, redact: { type: 'string', multiple: true, default: [] } } });
  let source = await readFile(values.html ?? '/dev/null', 'utf8');
  if (!values.html) {
    const response = await fetch(url, { headers: { 'user-agent': USER_AGENT, 'accept-language': 'en,ru;q=0.8' } });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    source = await response.text();
  }
  let html = slim(source);
  for (const rule of values.redact) {
    const [from, to] = rule.split('=');
    html = html.replaceAll(from, to);
  }
  await mkdir(DIR, { recursive: true });
  await writeFile(new URL(`${name}.html`, DIR), html);
  const index = JSON.parse(await readFile(new URL('index.json', DIR), 'utf8').catch(() => '{}'));
  index[name] = { url, saved_at: new Date().toISOString().slice(0, 10) };
  await writeFile(new URL('index.json', DIR), `${JSON.stringify(index, null, 2)}\n`);
  console.log(`${name}.html ${html.length} bytes`);
}
