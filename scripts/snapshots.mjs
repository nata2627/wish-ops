#!/usr/bin/env node
// Renders every grid of a theme with items cycled from a wishlist, for visual review.
// Usage: node scripts/snapshots.mjs [wishlist.json] [--out output]
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { readWishlist, embedImages } from '../src/build.mjs';
import { render, gridSizes } from '../src/render/render.mjs';
import { loadTheme, loadStrings } from '../src/render/load-theme.mjs';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { out: { type: 'string', default: 'output' } } });
const file = positionals[0] ?? 'examples/wishlist.example.json';
const wishlist = await readWishlist(file);
const theme = loadTheme(wishlist.theme ?? 'sage-collage');
const strings = loadStrings(wishlist.locale);
const baseImages = await embedImages(wishlist, dirname(resolve(file)), { log: console.error });
await mkdir(values.out, { recursive: true });

const browser = await chromium.launch();
for (const size of gridSizes(theme.config)) {
  const items = Array.from({ length: size }, (_, i) => {
    const item = wishlist.items[i % wishlist.items.length];
    return { ...item, id: `${item.id}-${i}` };
  });
  const images = Object.fromEntries(items.map((it, i) => [it.id, baseImages[wishlist.items[i % wishlist.items.length].id]]));
  const html = render({ ...wishlist, items }, { theme, strings, images });
  const page = await browser.newPage({ viewport: { width: 794, height: 1500 } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  const path = join(values.out, `grid-${size}.png`);
  await page.locator('.card').first().screenshot({ path });
  await page.close();
  console.log(path);
}
await browser.close();
