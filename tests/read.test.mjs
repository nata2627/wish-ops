import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readPage } from '../src/read.mjs';

const SEARCH = `<html><head><title>Mugs &amp; cups</title><style>.a{}</style></head><body>
<script>var x = "<a href='/hidden'>no</a>";</script>
<nav><a href="#top">Top</a><a href="javascript:void(0)">Menu</a></nav>
<div class="tile"><a href="/product/mug-1/?utm_source=x"><span>Clay mug</span> <b>790&nbsp;RUB</b></a></div>
<div class="tile"><a href="/product/mug-1/#reviews">Clay mug reviews</a></div>
<div class="tile"><a href="https://other.example/p/2">Blue mug</a><p>1 200 RUB</p></div>
<div class="tile"><a aria-label="Green &amp; gold mug" href="/catalog/3/detail.aspx"></a><p>990 RUB</p></div>
</body></html>`;

test('a search page becomes title, text and clean absolute links', () => {
  const page = readPage(SEARCH, 'https://shop.example/search?q=mug');
  assert.equal(page.title, 'Mugs & cups');
  assert.match(page.text, /Clay mug\s+790 RUB/);
  assert.match(page.text, /1 200 RUB/);
  assert.doesNotMatch(page.text, /var x|\.a\{\}/);
  assert.deepEqual(page.links, [
    { text: 'Clay mug 790 RUB | Clay mug reviews', href: 'https://shop.example/product/mug-1/' },
    { text: 'Blue mug', href: 'https://other.example/p/2' },
    { text: 'Green & gold mug', href: 'https://shop.example/catalog/3/detail.aspx' },
  ]);
});

test('long text is cut and says so', () => {
  const page = readPage(`<p>${'word '.repeat(100)}</p>`, 'https://shop.example/', { maxText: 50 });
  assert.equal(page.text.length, 50);
  assert.equal(page.truncated, true);
});

test('CLI reads a saved page and reports a check page as not opened', () => {
  const cli = fileURLToPath(new URL('../scripts/read-page.mjs', import.meta.url));
  const pages = new URL('fixtures/pages/', import.meta.url);
  const ok = spawnSync(process.execPath, [cli, 'https://market.yandex.ru/x', '--html', fileURLToPath(new URL('marketplace-yandex-market.html', pages))], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(JSON.parse(ok.stdout).links.length > 0);
  const blocked = spawnSync(process.execPath, [cli, 'https://market.yandex.ru/x', '--html', fileURLToPath(new URL('captcha-yandex-market.html', pages))], { encoding: 'utf8' });
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).ok, false);
});
