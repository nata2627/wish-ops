import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { render, paginate, pickGrid, planRows, safeUrl } from '../src/render/render.mjs';
import { loadTheme, loadStrings } from '../src/render/load-theme.mjs';

const theme = loadTheme('sage-collage');
const strings = loadStrings('en');

const wishlist = (count, extra = {}) => ({
  version: 1,
  title: 'Wishlist',
  locale: 'en',
  currency_default: 'EUR',
  items: Array.from({ length: count }, (_, i) => ({ id: `item-${i}`, name: `Item ${i}`, ...extra })),
});

for (const [count, grid] of [[1, 2], [2, 2], [3, 4], [4, 4], [5, 6], [6, 6], [7, 9], [9, 9], [10, 12], [12, 12], [13, 16], [16, 16]]) {
  test(`${count} items use the ${grid} grid`, () => {
    assert.equal(pickGrid(count, theme.config), grid);
  });
}

test('17 items go to two pages, the 17th alone on the second', () => {
  const pages = paginate(wishlist(17).items, theme.config);
  assert.deepEqual(pages.map((p) => [p.grid, p.items.length]), [[16, 16], [2, 1]]);
  assert.equal(pages[1].items[0].id, 'item-16');
  const html = render(wishlist(17), { theme, strings });
  assert.equal(html.match(/class="card"/g).length, 2);
});

test('forced layout splits by that grid', () => {
  const pages = paginate(wishlist(10).items, theme.config, 6);
  assert.deepEqual(pages.map((p) => p.items.length), [6, 4]);
  assert.throws(() => paginate(wishlist(3).items, theme.config, 7), /layout 7 is not defined/);
});

test('every slot of every grid stays on the sheet', () => {
  const height = (theme.config.page.height_mm / theme.config.page.width_mm) * 100;
  for (const grid of Object.keys(theme.config.grids)) {
    const html = render(wishlist(Number(grid)), { theme, strings, layout: Number(grid) });
    for (const [, x, y, w, h] of html.matchAll(/--x:([\d.-]+);--y:([\d.-]+);--w:([\d.]+);--h:([\d.]+)/g)) {
      assert.ok(Number(x) >= 0 && Number(x) + Number(w) <= 100, `grid ${grid}: x out of sheet`);
      assert.ok(Number(y) >= 16 && Number(y) + Number(h) < height - 10, `grid ${grid}: y out of sheet`);
    }
  }
});

test('script in a name is escaped', () => {
  const data = wishlist(1);
  data.items[0].name = '<script>alert(1)</script>';
  data.title = '"><img src=x onerror=alert(1)>';
  const html = render(data, { theme, strings });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('javascript and unknown data urls are dropped', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html;base64,PHA+'), null);
  assert.equal(safeUrl('data:image/png;base64,iVBOR'), null);
  assert.equal(safeUrl('data:image/png;base64,iVBOR', { allowDataImage: true }), 'data:image/png;base64,iVBOR');
  const data = wishlist(1, { url: 'javascript:alert(1)' });
  assert.ok(!render(data, { theme, strings }).includes('javascript:'));
});

test('price, store and check dates appear on the poster', () => {
  const data = wishlist(2, { store: 'Corner Shop', checked_at: '2026-11-10' });
  data.items[0].price = 1250;
  data.items[1].price = null;
  data.items[1].price_min = 30;
  data.items[1].checked_at = '2026-11-14';
  const html = render(data, { theme, strings });
  assert.match(html, /<span class="price">€1,250<\/span>/);
  assert.match(html, /<span class="price">from €30<\/span>/);
  assert.match(html, /prices as of Nov 10.{1,5}14, 2026/);
});

test('unknown price shows no price pill', () => {
  const html = render(wishlist(1, { price: null }), { theme, strings });
  assert.ok(!html.includes('class="price"'));
});

// Photos must not travel inside the theme; small drawings written as SVG text are fine.
test('theme files contain no embedded images', () => {
  const dir = new URL('../themes/', import.meta.url);
  for (const name of readdirSync(dir)) {
    for (const file of readdirSync(new URL(`${name}/`, dir), { recursive: true })) {
      if (!/\.(css|json|html|mjs)$/.test(file)) continue;
      const text = readFileSync(new URL(`${name}/${file}`, dir), 'utf8');
      assert.doesNotMatch(text, /data:image\/(?!svg\+xml,)|base64/, `${name}/${file} has an embedded image`);
    }
  }
});

test('image that failed to embed falls back to the plate', () => {
  const data = wishlist(1, { image_url: 'https://example.com/a.jpg' });
  const html = render(data, { theme, strings, images: { 'item-0': null } });
  assert.ok(!html.includes('example.com/a.jpg'));
  assert.ok(html.includes('class="plate"'));
});

test('balanced rows avoid single trailing items and keep bundle items together', () => {
  assert.deepEqual(planRows(5, 6, theme.config).map((r) => r.count), [2, 1, 2]);
  assert.deepEqual(planRows(7, 9, theme.config).map((r) => r.count), [2, 3, 2]);
  assert.deepEqual(planRows(8, 9, theme.config).map((r) => r.count), [3, 2, 3]);
  assert.deepEqual(planRows(10, 12, theme.config).map((r) => r.count), [2, 3, 3, 2]);

  const items = Array.from({ length: 10 }, (_, i) => ({
    id: `i${i}`,
    name: `Item ${i}`,
    ...(i >= 3 && i <= 5 ? { bundle: 'MagSafe set' } : {}),
  }));
  const rows = planRows(items, 12, theme.config);
  assert.deepEqual(rows.map((r) => r.count), [3, 3, 2, 2]);
  assert.equal(rows[1].bundle, 'MagSafe set');
});

test('badge, note, bundle and all themes render cleanly', () => {
  const data = wishlist(4);
  data.items[0].badge = 'Top pick';
  data.items[0].note = 'With card: 500 EUR';
  data.items[1].bundle = 'Coffee set';
  data.items[2].bundle = 'Coffee set';
  for (const name of ['sage-collage', 'pine-gold', 'cream-minimal']) {
    const t = loadTheme(name);
    const html = render(data, { theme: t, strings });
    assert.match(html, /class="badge"/);
    assert.match(html, /Top pick/);
    assert.match(html, /class="note">With card: 500 EUR</);
    assert.match(html, /class="bundle"/);
    assert.match(html, /Coffee set/);
  }
});

test('titles in both languages fit the sheet width', async () => {
  const { chromium } = await import('playwright');
  const titles = ['Wishlist', '\u0412\u0438\u0448\u043b\u0438\u0441\u0442', '\u041c\u043e\u0439 \u0432\u0438\u0448\u043b\u0438\u0441\u0442', '\u041c\u043e\u0439 \u0414\u0420 2026', '\u0416\u0416\u0416\u0416\u0416\u0416\u0416\u0416\u0416\u0416\u0416\u0416', 'WWWWWWWWWWWW', 'Birthday wishlist 2026', '\u0425\u043e\u0447\u0443 \u043d\u0430 \u043d\u043e\u0432\u044b\u0439 \u0433\u043e\u0434 \u0438 \u043d\u0430 \u0434\u0435\u043d\u044c \u0440\u043e\u0436\u0434\u0435\u043d\u0438\u044f', '\u00dcn\u00efc\u00f6d\u00e9 \u00e7\u00e0f\u00e9'];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 1400 } });
    for (const title of titles) {
      await page.setContent(render({ ...wishlist(1), title }, { theme, strings }));
      await page.evaluate((t) => document.fonts.load('800 100px Unbounded', t.toUpperCase()), title);
      const { text, card } = await page.evaluate(() => {
        const h1 = document.querySelector('.word');
        const range = document.createRange();
        range.selectNodeContents(h1);
        return { text: range.getBoundingClientRect().width, card: h1.parentElement.getBoundingClientRect().width };
      });
      assert.ok(text <= card * 0.95, `"${title}": ${Math.round(text)} px of ${Math.round(card)} px`);
    }
  } finally {
    await browser.close();
  }
});
