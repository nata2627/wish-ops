import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer } from '../scripts/serve.mjs';

const ru = JSON.parse(readFileSync(new URL('../web/i18n/ru.json', import.meta.url), 'utf8'));

// The default run uses Chromium; `npm run test:browsers` repeats the file in Firefox and WebKit.
const engine = { chromium, firefox, webkit }[process.env.WISH_OPS_BROWSER ?? 'chromium'];
// Only Chromium lets a test grant clipboard access.
const clipboard = engine === chromium;

let server;
let browser;
let base;

before(async () => {
  server = await startServer({ port: 0 });
  base = `http://127.0.0.1:${server.address().port}/web/`;
  browser = await engine.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function open({ locale = 'en-US', viewport, url = base } = {}) {
  const context = await browser.newContext({ locale, viewport });
  if (clipboard) await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (err) => problems.push(err.message));
  await page.goto(url);
  await page.waitForSelector('body[data-ready="true"]');
  return { page, problems, close: () => context.close() };
}

const poster = (page) => page.frameLocator('#poster');

async function paste(page, text) {
  await page.fill('#json', text);
  // Rendering is debounced after input.
  await page.waitForTimeout(400);
}

const wishlist = (extra = {}) => JSON.stringify({
  version: 1,
  title: 'Birthday',
  locale: 'en',
  items: [{ id: 'mug', name: 'Mug', price: 12, currency: 'EUR', checked_at: '2026-11-15' }],
  ...extra,
});

test('the example renders 5 pieces with images and enables print', async () => {
  const { page, problems, close } = await open();
  try {
    await page.click('#example');
    await poster(page).locator('.piece').first().waitFor();
    assert.equal(await poster(page).locator('.piece').count(), 5);
    const loaded = await poster(page).locator('.frame img').evaluateAll((imgs) => imgs.filter((img) => img.complete && img.naturalWidth > 0).length);
    assert.equal(loaded, 5);
    assert.equal(await page.textContent('#count'), 'Items: 5');
    assert.equal(await page.isEnabled('#print'), true);
    assert.equal(await page.isVisible('#errors'), false);
    assert.ok(await page.evaluate(() => document.querySelector('#poster').offsetHeight > 600));
    assert.deepEqual(problems, []);
  } finally {
    await close();
  }
});

test('broken JSON shows the line and column instead of a blank screen', async () => {
  const { page, close } = await open();
  try {
    await paste(page, '{\n  "title": "x",\n}');
    assert.equal(await page.isVisible('#errors'), true);
    assert.match(await page.textContent('#errors li'), /not valid JSON at line 3, column 1/);
    assert.equal(await page.isVisible('#poster'), false);
  } finally {
    await close();
  }
});

test('schema errors name the field', async () => {
  const { page, close } = await open();
  try {
    await paste(page, JSON.stringify({ version: 1, title: 'x', locale: 'en', items: [{ id: 'a', name: 'A', price: 5 }] }));
    assert.match(await page.textContent('#errors li'), /items\[0\]: missing field "checked_at"/);
  } finally {
    await close();
  }
});

test('a fix after an error replaces the error with the poster', async () => {
  const { page, close } = await open();
  try {
    await paste(page, '{');
    assert.equal(await page.isVisible('#errors'), true);
    assert.equal(await page.isEnabled('#print'), false);
    await paste(page, wishlist());
    assert.equal(await page.isVisible('#errors'), false);
    assert.equal(await poster(page).locator('.piece').count(), 1);
  } finally {
    await close();
  }
});

test('markup in the JSON stays text and never runs', async () => {
  const { page, close } = await open();
  try {
    await page.evaluate(() => { window.pwned = false; });
    await paste(page, wishlist({ title: '<script>parent.pwned = true</script><img src=x onerror="parent.pwned = true">' }));
    await poster(page).locator('.piece').first().waitFor();
    assert.equal(await poster(page).locator('script').count(), 0);
    assert.equal(await poster(page).locator('h1 img').count(), 0);
    assert.match(await poster(page).locator('h1').textContent(), /<script>/);
    assert.equal(await page.evaluate(() => window.pwned), false);
  } finally {
    await close();
  }
});

test('the interface switches between English and Russian', async () => {
  const { page, close } = await open({ locale: 'ru-RU' });
  try {
    assert.equal(await page.textContent('#example'), ru.ui.example);
    assert.equal(await page.getAttribute('html', 'lang'), 'ru');
    await page.click('[data-lang="en"]');
    assert.equal(await page.textContent('#example'), 'Load example');
    await page.reload();
    await page.waitForSelector('body[data-ready="true"]');
    assert.equal(await page.textContent('#example'), 'Load example');
  } finally {
    await close();
  }
});

test('poster strings follow the wishlist locale, not the interface', async () => {
  const { page, close } = await open();
  try {
    await paste(page, wishlist({ locale: 'ru' }));
    assert.match(await poster(page).locator('.foot').textContent(), new RegExp(ru.poster.foot));
  } finally {
    await close();
  }
});

test('an unknown theme is reported', async () => {
  const { page, close } = await open();
  try {
    await paste(page, wishlist({ theme: 'no-such-theme' }));
    assert.match(await page.textContent('#errors li'), /theme "no-such-theme" is not available/);
  } finally {
    await close();
  }
});

test('print opens the dialog of the poster frame', async () => {
  const { page, close } = await open();
  try {
    await paste(page, wishlist());
    await page.evaluate(() => {
      const win = document.querySelector('#poster').contentWindow;
      win.print = () => { window.printed = true; };
    });
    await page.click('#print');
    assert.equal(await page.evaluate(() => window.printed), true);
  } finally {
    await close();
  }
});

test('the draft survives a reload', async () => {
  const { page, close } = await open();
  try {
    await paste(page, wishlist());
    await page.reload();
    await page.waitForSelector('body[data-ready="true"]');
    await poster(page).locator('.piece').first().waitFor();
    assert.equal(await poster(page).locator('.piece').count(), 1);
  } finally {
    await close();
  }
});

test('a phone screen has no horizontal scroll', async () => {
  const { page, close } = await open({ viewport: { width: 375, height: 800 } });
  try {
    await page.click('#example');
    await poster(page).locator('.piece').first().waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `page is ${overflow}px wider than the screen`);
  } finally {
    await close();
  }
});

test('a friend link opens the same poster without touching the friend draft', async () => {
  const author = await open();
  let link;
  try {
    await author.page.click('#example');
    await poster(author.page).locator('.piece').first().waitFor();
    await author.page.click('#share');
    await author.page.waitForSelector('#share-box:not([hidden])');
    link = await author.page.inputValue('#share-url');
    if (clipboard) assert.equal(await author.page.evaluate(() => navigator.clipboard.readText()), link);
    assert.match(await author.page.textContent('#share-status'), new RegExp(`${link.length} characters`));
  } finally {
    await author.close();
  }

  const friend = await open({ url: link });
  try {
    const { page } = friend;
    await poster(page).locator('.piece').first().waitFor();
    assert.equal(await poster(page).locator('.piece').count(), 5);
    const loaded = await poster(page).locator('.frame img').evaluateAll((imgs) => imgs.filter((img) => img.complete && img.naturalWidth > 0).length);
    assert.equal(loaded, 5);
    assert.equal(await page.isVisible('.editor'), false);
    assert.equal(await page.evaluate(() => localStorage.getItem('wish-ops.draft')), null);
    await page.click('#edit-copy');
    assert.equal(await page.isVisible('.editor'), true);
    assert.equal(new URL(page.url()).hash, '');
    assert.match(await page.evaluate(() => localStorage.getItem('wish-ops.draft')), /fig-candle/);
    assert.deepEqual(friend.problems, []);
  } finally {
    await friend.close();
  }
});

test('a cut off friend link explains itself', async () => {
  const { page, close } = await open({ url: `${base}#v1.AAAA` });
  try {
    assert.match(await page.textContent('#errors li'), /damaged or cut off/);
    assert.equal(await page.isVisible('#poster'), false);
  } finally {
    await close();
  }
});

test('editing the JSON hides a link that no longer matches', async () => {
  const { page, close } = await open();
  try {
    await paste(page, wishlist());
    await page.click('#share');
    await page.waitForSelector('#share-box:not([hidden])');
    await paste(page, wishlist({ title: 'Changed' }));
    assert.equal(await page.isVisible('#share-box'), false);
  } finally {
    await close();
  }
});

test('a photo that fails becomes a plate and can be replaced by an upload', async () => {
  const { page, problems, close } = await open();
  try {
    await paste(page, wishlist({ items: [
      { id: 'mug', name: 'Mug', image_url: `${base}no-such-photo.png` },
      { id: 'lamp', name: 'Lamp' },
      { id: 'candle', name: 'Candle', image_url: new URL('../examples/images/candle.png', base).href },
    ] }));
    await page.waitForSelector('#missing:not([hidden])');
    assert.equal(await poster(page).locator('.plate').count(), 2);
    assert.equal(await poster(page).locator('.frame img').count(), 1);
    assert.deepEqual(await page.locator('#missing li span').allTextContents(), ['Mug', 'Lamp']);

    const chooser = page.waitForEvent('filechooser');
    await page.click('#missing button[data-item="mug"]');
    await (await chooser).setFiles(fileURLToPath(new URL('../examples/images/mug.png', import.meta.url)));
    await poster(page).locator('[data-id="mug"] img').waitFor();
    const mug = poster(page).locator('[data-id="mug"] img');
    assert.match(await mug.getAttribute('src'), /^data:image\/png;base64,/);
    assert.ok(await mug.evaluate((img) => img.naturalWidth > 0));
    assert.equal(await poster(page).locator('.plate').count(), 1);
    assert.equal(await page.textContent('#missing button[data-item="mug"]'), 'Change photo');

    await page.click('#share');
    await page.waitForSelector('#share-box:not([hidden])');
    assert.match(await page.textContent('#share-status'), /not in the link/);
    assert.deepEqual(problems, []);
  } finally {
    await close();
  }
});
