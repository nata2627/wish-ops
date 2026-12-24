import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { AUTO_WAIT_MS, checkMessage, closeSession, fetchPage, isJsShell, openInBrowser, openSession, readActiveSession, withProfileLock } from '../src/sources/browser.mjs';

// A browser navigating to a page sends `sec-fetch-mode: navigate`; Node's fetch does not.
// The guarded routes use that to refuse programs the way some shops do.
const PRODUCT = '<title>Lamp</title><meta property="og:title" content="Lamp"><meta property="og:price:amount" content="40"><meta property="og:price:currency" content="EUR">';
const CHECK = '<title>Are you not a robot?</title><p>check</p>';
// The script stands in for a person passing the check after two seconds.
const PASSABLE = `${CHECK}<script>setTimeout(() => { document.cookie = 'passed=1'; location.reload(); }, 2000)</script>`;

let server;
let base;
const browser = { headless: true, chrome: null, waitForPersonMs: 15000 };

before(async () => {
  server = createServer((req, res) => {
    const isBrowser = req.headers['sec-fetch-mode'] === 'navigate';
    const send = (status, body) => res.writeHead(status, { 'content-type': 'text/html' }).end(body);
    if (req.url === '/open') return send(200, PRODUCT);
    if (req.url === '/guarded') return isBrowser ? send(200, PRODUCT) : send(403, 'Forbidden');
    if (req.url === '/empty') return isBrowser ? send(200, PRODUCT) : send(200, '');
    if (req.url === '/js-shell') return isBrowser ? send(200, PRODUCT) : send(200, '<!doctype html><html><head><script>window.__app=1;</script></head><body><div id="root"></div></body></html>');
    if (req.url === '/late-check') return req.headers.cookie?.includes('passed=1')
      ? send(200, PRODUCT)
      : send(200, '<html><head><title>Store</title></head><body><script>setTimeout(() => { document.title = "Check"; document.body.innerHTML = "<p>\\u041f\\u043e\\u0434\\u0442\\u0432\\u0435\\u0440\\u0434\\u0438\\u0442\\u0435, \\u0447\\u0442\\u043e \\u0432\\u044b \\u0447\\u0435\\u043b\\u043e\\u0432\\u0435\\u043a</p>"; setTimeout(() => { document.cookie = "passed=1"; location.reload(); }, 1200); }, 200)</script></body></html>');
    if (req.url === '/check') return isBrowser && req.headers.cookie?.includes('passed=1') ? send(200, PRODUCT) : send(200, isBrowser ? PASSABLE : CHECK);
    if (req.url === '/stuck') return send(200, CHECK);
    if (req.url === '/challenge') return req.headers.cookie?.includes('passed=1') ? send(200, PRODUCT) : send(498, `<title>...</title>${PASSABLE.slice(CHECK.length)}`);
    if (req.url === '/loop') return res.writeHead(302, { location: isBrowser ? '/open' : '/loop' }).end();
    // Node's fetch sends sec-fetch-mode: cors, curl sends none: stands in for a shop that checks fetch but not curl.
    if (req.url === '/curl-ok') return req.headers['sec-fetch-mode'] === 'cors' ? send(200, CHECK) : send(200, PRODUCT);
    if (req.url === '/spa') return send(200, '<title>Item</title><script>fetch("/api/card?nm=5").then((r) => r.text()).then((t) => { document.title = t; })</script>');
    if (req.url === '/api/card?nm=5') return res.writeHead(200, { 'content-type': 'application/json' }).end('{"products":[{"id":5}]}');
    // Stands in for a shop that refuses programs and headless Chrome, but not a browser with a window.
    if (req.url === '/no-headless') return isBrowser && !/HeadlessChrome/.test(req.headers['user-agent']) ? send(200, PRODUCT) : send(403, 'Forbidden');
    if (req.url === '/busy') return send(200, '<title>Item</title><script>while (true) {}</script>');
    if (req.url === '/denied') return send(403, '<title>Access denied</title><p>Not available in your country</p>');
    return send(404, 'missing');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser.profileDir = mkdtempSync(join(tmpdir(), 'wish-ops-profile-'));
});

after(() => server.close());

test('open page comes from a plain request', async () => {
  const page = await fetchPage(`${base}/open`, { browser });
  assert.deepEqual([page.ok, page.via, page.status], [true, 'fetch', 200]);
  assert.match(page.html, /og:price:amount/);
});

test('403 to a program opens the page in a browser', async () => {
  const lines = [];
  const page = await fetchPage(`${base}/guarded`, { browser, log: (l) => lines.push(l) });
  assert.deepEqual([page.ok, page.via, page.status], [true, 'chromium', 200]);
  assert.match(page.html, /og:price:amount/);
  assert.match(lines[0], /HTTP 403, opening a browser window/);
});

test('check page for fetch is retried with curl before a browser', async () => {
  const page = await fetchPage(`${base}/curl-ok`, { browser });
  assert.deepEqual([page.ok, page.via], [true, 'curl']);
  assert.match(page.html, /og:price:amount/);
});

test('empty answer opens the page in a browser', async () => {
  const page = await fetchPage(`${base}/empty`, { browser });
  assert.deepEqual([page.ok, page.via], [true, 'chromium']);
});

test('check page waits for the person and continues once passed', async () => {
  const lines = [];
  const page = await fetchPage(`${base}/check`, { browser, log: (l) => lines.push(l) });
  assert.equal(page.ok, true, page.reason);
  assert.match(page.html, /og:price:amount/);
  assert.ok(lines.some((l) => /waiting up to 15 seconds/i.test(l)), lines.join('\n'));
});

test('anti-bot status without a telling title gets the same wait', async () => {
  const page = await fetchPage(`${base}/challenge`, { browser });
  assert.equal(page.ok, true, page.reason);
  assert.equal(page.status, 200);
});

test('redirect loop for a program opens the page in a browser', async () => {
  const lines = [];
  const page = await fetchPage(`${base}/loop`, { browser, log: (l) => lines.push(l) });
  assert.equal(page.ok, true, page.reason);
  assert.match(lines[0], /redirect count exceeded/);
});

test('check page that nobody passes ends with needs_person', async () => {
  const lines = [];
  const page = await fetchPage(`${base}/stuck`, { browser: { ...browser, waitForPersonMs: 1500 }, log: (l) => lines.push(l) });
  assert.equal(page.ok, false);
  assert.equal(page.needs_person, true);
  assert.match(page.reason, /check page.*not passed within 2 s/);
  assert.ok(lines.some((l) => /pass by itself/.test(l)));
});

test('a longer wait asks the person to solve the check', () => {
  assert.match(checkMessage('captcha', 180000), /Solve it in the open browser window; waiting up to 180 seconds/);
  assert.match(checkMessage('captcha', AUTO_WAIT_MS), /pass by itself/);
});

test('denied page is reported without waiting', async () => {
  const started = Date.now();
  const page = await fetchPage(`${base}/denied`, { browser });
  assert.equal(page.ok, false);
  assert.match(page.reason, /denied access/);
  assert.ok(Date.now() - started < 10000);
});

test('missing page is not retried in a browser', async () => {
  const page = await fetchPage(`${base}/nothing`, { browser });
  assert.deepEqual([page.ok, page.via, page.reason], [false, 'fetch', 'HTTP 404']);
});

// navigator.webdriver is true in any headless Chrome, so that part is checked with a window, by hand.
test('Chrome started as a program opens pages and quits', async () => {
  const profileDir = mkdtempSync(join(tmpdir(), 'wish-ops-chrome-'));
  const page = await openInBrowser(`${base}/open`, { headless: true, chrome: chromium.executablePath(), profileDir });
  assert.deepEqual([page.ok, page.via], [true, 'chrome'], page.reason);
  assert.match(page.html, /og:price:amount/);
});

test('collect keeps the JSON a page loads for itself', async () => {
  const page = await openInBrowser(`${base}/spa`, { ...browser, collect: /\/api\/card\?/, settleMs: 5000 });
  assert.equal(page.ok, true, page.reason);
  assert.deepEqual(page.responses.map((r) => JSON.parse(r.body).products[0].id), [5]);
});

test('a shop that refuses headless Chrome opens without a window', async () => {
  const lines = [];
  const profileDir = mkdtempSync(join(tmpdir(), 'wish-ops-chrome-'));
  const page = await fetchPage(`${base}/no-headless`, { browser: { ...browser, chrome: chromium.executablePath(), profileDir }, log: (l) => lines.push(l) });
  assert.deepEqual([page.ok, page.via], [true, 'chrome-hidden'], page.reason);
  assert.match(lines[0], /HTTP 403, trying Chrome without a window/);
});

test('a page whose scripts never stop gives up at the deadline', async () => {
  const started = Date.now();
  const page = await openInBrowser(`${base}/busy`, { ...browser, deadlineMs: 3000 });
  assert.equal(page.ok, false);
  assert.match(page.reason, /did not settle within 3 s/);
  assert.ok(Date.now() - started < 15000);
});

test('parallel calls on one Chrome profile run one after another instead of failing', async () => {
  const profileDir = mkdtempSync(join(tmpdir(), 'wish-ops-lock-'));
  const order = [];
  const first = withProfileLock(profileDir, async () => {
    order.push('a-start');
    await new Promise((r) => setTimeout(r, 350));
    order.push('a-end');
    return 1;
  }, { pollMs: 50 });
  const second = withProfileLock(profileDir, async () => {
    order.push('b-start');
    order.push('b-end');
    return 2;
  }, { pollMs: 50 });
  const results = await Promise.all([first, second]);
  assert.deepEqual(results, [1, 2]);
  assert.deepEqual(order, ['a-start', 'a-end', 'b-start', 'b-end']);
});

test('JS shell with HTTP 200 triggers browser rendering', async () => {
  assert.equal(isJsShell('<html><head><script>var x=1;</script></head><body><div id="app"></div></body></html>'), true);
  assert.equal(isJsShell(PRODUCT), false);
  const page = await fetchPage(`${base}/js-shell`, { browser });
  assert.deepEqual([page.ok, page.via], [true, 'chromium']);
  assert.match(page.html, /og:price:amount/);
});

test('late JS captcha after load is detected during settle and waited out', async () => {
  const page = await openInBrowser(`${base}/late-check`, { ...browser, settleMs: 3000, waitForPersonMs: 10000 });
  assert.equal(page.ok, true, page.reason);
  assert.match(page.html, /og:price:amount/);
});

test('persistent browser session stays open across calls and closes cleanly', async () => {
  const profileDir = mkdtempSync(join(tmpdir(), 'wish-ops-sess-'));
  const opened = await openSession({ profileDir, chrome: chromium.executablePath(), headless: true });
  assert.equal(opened.ok, true);
  assert.ok(await readActiveSession(profileDir));
  try {
    const first = await fetchPage(`${base}/guarded`, { browser: { profileDir, chrome: chromium.executablePath() } });
    assert.deepEqual([first.ok, first.via], [true, 'chrome-session']);
    const second = await fetchPage(`${base}/js-shell`, { browser: { profileDir, chrome: chromium.executablePath() } });
    assert.deepEqual([second.ok, second.via], [true, 'chrome-session']);
    assert.ok(await readActiveSession(profileDir));
  } finally {
    const closed = await closeSession({ profileDir });
    assert.equal(closed.closed, true);
    assert.equal(await readActiveSession(profileDir), null);
  }
});
