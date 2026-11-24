import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPosterTemplate, slotTable } from '../src/render/chat-template.mjs';
import { pickGrid, render, slotsFor } from '../src/render/render.mjs';
import { loadStrings, loadTheme } from '../src/render/load-theme.mjs';

const theme = loadTheme('sage-collage');
const template = buildPosterTemplate();
const block = (name) => template.split(`## ${name}`)[1].match(/```\w*\n([\s\S]*?)\n```/)[1];

// Fills the template the way the chat is told to: placeholders only.
function fill(title, items) {
  const row = slotTable(theme.config).find((r) => r.count === items.length);
  const stars = block('Stars').split('\n').find((l) => l.startsWith(`grid ${row.grid}: `)).slice(`grid ${row.grid}: `.length);
  const pieces = items.map((item, i) => block('Item')
    .replace('SLOT', row.slots[i]).replace('URL', item.url).replace('PHOTO', item.photo)
    .replace('NAME', item.name).replace('PRICE', item.price).replace('STORE', item.store)
    .replaceAll('NO_PHOTO', 'no photo'));
  return block('Page')
    .replace('LANG', 'ru').replaceAll('TITLE', title).replace('LETTERS', [...title].length)
    .replace('STARS', stars).replace('ITEMS', pieces.join('\n')).replace('FOOTER', 'tap an item').replace('SAVE', 'Save with photos')
    .replace('PRINT_HINT', 'Open the poster in a browser');
}

test('the template has a slot row for 1 to 16 items that matches the renderer', () => {
  const rows = slotTable(theme.config);
  assert.deepEqual(rows.map((r) => r.count), Array.from({ length: 16 }, (_, i) => i + 1));
  for (const row of rows) {
    const slots = slotsFor(pickGrid(row.count, theme.config), theme.config, row.count);
    row.slots.forEach((style, i) => assert.match(style, new RegExp(`--r:${slots[i].r}deg;--k:${slots[i].k}$`)));
    assert.ok(template.includes(`${row.count} item${row.count > 1 ? 's' : ''} (grid ${row.grid}): ${row.slots.join(' | ')}`));
  }
  assert.doesNotMatch(template, /@font-face|base64/);
  assert.doesNotMatch(template, /\p{Script=Cyrillic}/u);
});

test('a filled template puts items where the renderer does and keeps titles on the sheet', async () => {
  const { chromium } = await import('playwright');
  const items = Array.from({ length: 5 }, (_, i) => ({
    url: `https://shop.example/${i}`, photo: 'https://shop.example/missing.jpg', name: `Item ${i}`, price: '1 450 ₽', store: 'Shop',
  }));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 1500 } });
    const boxes = async (html) => {
      await page.setContent(html);
      return page.evaluate(() => [...document.querySelectorAll('.frame')].map((p) => {
        const r = p.getBoundingClientRect();
        return [Math.round(r.x), Math.round(r.y), Math.round(r.width)];
      }));
    };
    const wishlist = { version: 1, title: 'x', locale: 'ru', items: items.map((it, i) => ({ id: `i${i}`, name: it.name, price: 1450, currency: 'RUB', url: it.url })) };
    const fromRenderer = await boxes(render(wishlist, { theme, strings: loadStrings('ru') }));
    const fromTemplate = await boxes(fill('x', items));
    fromTemplate.forEach((box, i) => box.forEach((v, j) => assert.ok(Math.abs(v - fromRenderer[i][j]) <= 2, `piece ${i}: ${box} vs ${fromRenderer[i]}`)));

    for (const title of ['Wishlist', '\u0412\u0438\u0448\u043b\u0438\u0441\u0442', '\u041c\u043e\u0439 \u0432\u0438\u0448\u043b\u0438\u0441\u0442', '\u0425\u043e\u0447\u0443 \u043d\u0430 \u0434\u0435\u043d\u044c \u0440\u043e\u0436\u0434\u0435\u043d\u0438\u044f', 'Birthday wishlist 2026']) {
      await page.setContent(fill(title, items));
      await page.evaluate((t) => document.fonts.load('800 100px Unbounded', t.toUpperCase()).catch(() => {}), title);
      const { text, card } = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('.word'));
        return { text: range.getBoundingClientRect().width, card: document.querySelector('.card').getBoundingClientRect().width };
      });
      assert.ok(text <= card * 0.95, `"${title}": ${Math.round(text)} of ${Math.round(card)} px`);
    }
    // A photo that does not load turns into the plate.
    await page.setContent(fill('x', items));
    await page.waitForFunction(() => document.querySelectorAll('.plate').length === 5, null, { timeout: 5000 });
  } finally {
    await browser.close();
  }
});

test('a tap on a plate puts the user photo there and the save button keeps it', async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const items = [{ url: 'https://shop.example/1', photo: 'https://shop.example/missing.jpg', name: 'Item', price: '$70', store: 'Shop' }];
    await page.setContent(fill('x', items).replace(/<img[^>]*>/, '<span class=plate>no photo</span>'));
    assert.equal(await page.isVisible('.save'), false);
    const chooser = page.waitForEvent('filechooser');
    await page.click('.plate');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await (await chooser).setFiles({ name: 'me.png', mimeType: 'image/png', buffer: png });
    await page.waitForSelector('.frame img[src^="data:image/jpeg"]');
    assert.equal(page.url(), 'about:blank', 'the plate does not open the store');
    const download = page.waitForEvent('download');
    await page.click('.save');
    const saved = await (await download).createReadStream().then(async (s) => Buffer.concat(await s.toArray()).toString());
    assert.match(saved, /^<!doctype html>\n<html/);
    assert.match(saved, /<img alt="" src="data:image\/jpeg/);
    assert.match(saved, /<button class="save" hidden="">/, 'the saved page starts without the button');
  } finally {
    await browser.close();
  }
});

const savedText = async (download) => Buffer.concat(await (await (await download).createReadStream()).toArray()).toString();
const TITLE_RU = '\u0412\u0438\u0448\u043b\u0438\u0441\u0442';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// 24.11: a store photo blocked in a chat preview was saved as a plate, and the
// saved page carried the preview's own scripts, styles and html attributes.
test('the saved page puts back store photos that failed in the preview and drops what the preview added', async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const items = [1, 2].map((n) => ({ url: `https://shop.example/${n}`, photo: `https://shop.example/missing-${n}.jpg`, name: `Item ${n}`, price: '$70', store: 'Shop' }));
    await page.setContent(fill(TITLE_RU, items));
    await page.waitForFunction(() => document.querySelectorAll('.plate').length === 2, null, { timeout: 5000 });
    await page.evaluate(() => {
      const html = document.documentElement;
      html.lang = 'en-US';
      html.className = 'hostTheme';
      html.setAttribute('style', '--radius: 8px');
      const s = document.createElement('script');
      s.textContent = 'window.hostThing = 1';
      document.head.prepend(s);
      const css = document.createElement('style');
      css.textContent = 'body{outline:1px solid red}';
      document.head.append(css);
      document.head.append(Object.assign(document.createElement('meta'), { name: 'color-scheme', content: 'light' }));
      document.body.append(Object.assign(document.createElement('script'), { textContent: 'window.hostTail = 1' }));
    });
    const chooser = page.waitForEvent('filechooser');
    await page.click('.piece:nth-of-type(2) .plate');
    await (await chooser).setFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('.frame img[src^="data:image/jpeg"]');
    const download = page.waitForEvent('download');
    await page.click('.save');
    const saved = await savedText(download);
    assert.match(saved, /^<!doctype html>\n<html lang="ru">\n<head>\n<meta charset="utf-8">/);
    assert.match(saved, /<img src="https:\/\/shop\.example\/missing-1\.jpg"[^>]*onerror=/, 'the store photo is back');
    assert.doesNotMatch(saved, /missing-2\.jpg/, 'the plate the user filled keeps the user photo');
    assert.match(saved, /<img alt="" src="data:image\/jpeg/);
    assert.equal(saved.match(/<script/g).length, 1);
    assert.equal(saved.match(/hostThing|hostTail|hostTheme|outline:1px|color-scheme|--radius|data-img="/)?.[0], undefined);
    assert.match(saved, /<button class="save" hidden="">/);
    assert.match(saved, /<p class="hint" hidden="">/);
    await page.setContent(saved);
    await page.waitForFunction(() => document.querySelectorAll('.plate').length === 1, null, { timeout: 5000 });
    assert.equal(await page.locator('.frame img[src^="data:image/jpeg"]').count(), 1);
  } finally {
    await browser.close();
  }
});

test('PDF prints in a browser tab; in a chat window it saves the page and shows the hint', async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const html = fill('x', [{ url: 'https://shop.example/1', photo: 'https://shop.example/missing.jpg', name: 'Item', price: '$70', store: 'Shop' }]);
    await page.setContent(html);
    await page.evaluate(() => { window.print = () => { window.printed = (window.printed ?? 0) + 1; }; });
    await page.click('.pdf');
    assert.equal(await page.evaluate(() => window.printed), 1);
    assert.equal(await page.isVisible('.hint'), false);

    await page.setContent('<iframe style="width:700px;height:600px"></iframe>');
    const frame = page.frames()[1];
    await frame.setContent(html);
    await frame.evaluate(() => { window.print = () => { window.printed = 1; }; });
    const download = page.waitForEvent('download');
    await frame.click('.pdf');
    assert.match(await savedText(download), /^<!doctype html>\n<html lang="en">/);
    assert.equal(await frame.evaluate(() => window.printed), undefined);
    assert.equal(await frame.isVisible('.hint'), true);
  } finally {
    await browser.close();
  }
});

test('the skill folder carries the current template', () => {
  assert.equal(readFileSync(new URL('../skills/wish-ops/references/poster-template.md', import.meta.url), 'utf8'), template);
});
