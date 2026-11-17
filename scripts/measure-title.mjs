#!/usr/bin/env node
// Measures how wide each title letter is in the theme's display font and stores the
// widths in theme.json, so the renderer can fit any title without a browser.
// Usage: node scripts/measure-title.mjs [theme]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { loadTheme, themeDir } from '../src/render/load-theme.mjs';

const CHARS = [
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  '\u0410\u0411\u0412\u0413\u0414\u0415\u0401\u0416\u0417\u0418\u0419\u041a\u041b\u041c\u041d\u041e\u041f\u0420\u0421\u0422\u0423\u0424\u0425\u0426\u0427\u0428\u0429\u042a\u042b\u042c\u042d\u042e\u042f',
  '0123456789',
  ' !?.,:;\'"-+&()/«»№#@%*',
].join('');

// Letters outside ASCII are written as \u escapes: the repository keeps Cyrillic to translation files.
const ascii = (json) => json.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

// Like JSON.stringify(value, null, 2), but arrays of plain values stay on one line, as in the hand-written file.
function format(value, indent = '') {
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v !== 'object' || v === null)) return `[${value.map((v) => JSON.stringify(v)).join(', ')}]`;
    return `[\n${value.map((v) => inner + format(v, inner)).join(',\n')}\n${indent}]`;
  }
  if (value && typeof value === 'object') {
    return `{\n${Object.entries(value).map(([k, v]) => `${inner}${ascii(JSON.stringify(k))}: ${format(v, inner)}`).join(',\n')}\n${indent}}`;
  }
  return ascii(JSON.stringify(value));
}

const name = process.argv[2] ?? 'sage-collage';
const theme = loadTheme(name);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<style>${theme.css}</style><div class="sheet" style="width:1000px"><div class="card"><h1 class="word" style="--fs:10;position:static;transform:none;display:inline-block">x</h1></div></div>`);
  // Fonts load lazily per unicode range: ask for every letter, or Cyrillic is measured in a fallback font.
  const ranges = await page.evaluate(async (chars) => (await document.fonts.load('800 100px Unbounded', chars)).map((f) => f.unicodeRange), CHARS);
  if (!ranges.some((r) => /U\+400\b/i.test(r))) throw new Error(`Cyrillic font did not load: ${ranges.join(' | ')}`);
  // Width of a run of 10 copies, divided by font size and count: em per letter with its letter spacing.
  const widths = await page.evaluate((chars) => {
    const h1 = document.querySelector('.word');
    const size = parseFloat(getComputedStyle(h1).fontSize);
    const out = {};
    const em = (text) => {
      h1.textContent = text;
      return h1.getBoundingClientRect().width / size;
    };
    const round = (n) => Math.round(n * 1000) / 1000;
    for (const ch of chars) out[ch] = round(em(ch.repeat(10)) / 10);
    // Runs of spaces collapse, so a space is measured between two letters.
    out[' '] = round(em('A A') - em('AA'));
    return out;
  }, CHARS);
  const file = join(themeDir(name), 'theme.json');
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const values = Object.values(widths);
  config.title.widths = widths;
  config.title.fallback = Math.max(...values);
  writeFileSync(file, `${format(config)}\n`);
  console.log(`${file}: ${values.length} letters, ${Math.min(...values)} to ${Math.max(...values)} em`);
} finally {
  await browser.close();
}
