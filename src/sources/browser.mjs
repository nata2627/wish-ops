// Opens store pages. A plain request comes first; shops that refuse programs
// (403, 429, empty page, check page) are opened in the installed Chrome, in a
// visible window with its own profile. A captcha in that window is for the person
// at the computer to solve: nothing here tries to solve or hide from it.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { detectBlock } from '../extract.mjs';

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const RETRY_STATUSES = new Set([401, 403, 429, 498, 439]);

export const PROFILE_DIR = process.env.WISH_OPS_PROFILE ?? join(homedir(), '.wish-ops', 'chrome-profile');

async function plainFetch(url, timeoutMs) {
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, 'accept-language': 'en,ru;q=0.8', accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, html: await response.text(), url: response.url };
  } catch (err) {
    return { status: 0, html: '', url, error: err.cause?.code ?? err.cause?.message ?? err.message };
  }
}

// Some shops show a check page to Node's fetch but not to curl (Yandex Market, 17.11:
// curl got the item page twice, fetch and a fresh Chrome profile got the captcha).
// curl is a second plain client, tried before a browser window; nothing is disguised.
function curlFetch(url, timeoutMs) {
  return new Promise((resolve) => {
    const args = ['-sL', '--compressed', '--max-redirs', '20', '--max-time', String(Math.ceil(timeoutMs / 1000)),
      '-A', USER_AGENT, '-H', 'accept-language: en,ru;q=0.8', '-H', 'accept: text/html,application/xhtml+xml',
      '-w', '\n%{http_code} %{url_effective}', url];
    const chunks = [];
    const proc = spawn('curl', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    proc.stdout.on('data', (chunk) => chunks.push(chunk));
    proc.once('error', (err) => resolve({ status: 0, html: '', url, error: err.code }));
    proc.once('close', (code) => {
      const out = Buffer.concat(chunks).toString('utf8');
      const cut = out.lastIndexOf('\n');
      const [status, finalUrl] = out.slice(cut + 1).split(' ');
      if (code !== 0) return resolve({ status: 0, html: '', url, error: `curl exit ${code}` });
      resolve({ status: Number(status), html: out.slice(0, cut), url: finalUrl || url });
    });
  });
}

// A missing domain will not open in a browser either; a redirect loop or a reset connection may.
const needsBrowser = (page) => RETRY_STATUSES.has(page.status)
  || (page.status === 0 && page.error !== 'ENOTFOUND')
  || (page.status === 200 && (!page.html.trim() || detectBlock(page.html)));

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
];

export const findChrome = () => CHROME_PATHS.find((path) => existsSync(path)) ?? null;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForDebugger(port, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const answered = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.ok, () => false);
    if (answered) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the browser did not start within ${timeoutMs / 1000} s`);
}

// Chrome is started as an ordinary program and Playwright only connects to it.
// Launched by Playwright, Chrome gets the automation switch, tells every page
// so (navigator.webdriver), and some shops answer that with 403 (Ozon did, 16.11).
// The port is chosen here: with --remote-debugging-port=0 Chrome also reports webdriver.
async function startChrome(executable, { profileDir, headless }) {
  mkdirSync(profileDir, { recursive: true });
  // The profile keeps its cookies without the system keychain, so macOS does not ask for a password.
  const port = await freePort();
  const args = [`--user-data-dir=${profileDir}`, `--remote-debugging-port=${port}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', ...(headless ? ['--headless=new'] : []), 'about:blank'];
  const proc = spawn(executable, args, { stdio: 'ignore' });
  try {
    await waitForDebugger(port, 15000);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const context = browser.contexts()[0];
    const close = async () => {
      await browser.close().catch(() => {});
      const exited = new Promise((resolve) => proc.once('exit', resolve));
      proc.kill();
      await exited;
    };
    return { context, close };
  } catch (err) {
    proc.kill();
    throw err;
  }
}

async function launch({ profileDir, headless, chrome }) {
  if (chrome) return { ...(await startChrome(chrome, { profileDir, headless })), via: 'chrome' };
  // No Chrome on this computer: Playwright's own Chromium.
  const context = await chromium.launchPersistentContext(profileDir, { headless, viewport: null });
  return { context, close: () => context.close(), via: 'chromium' };
}

export async function openInBrowser(url, { timeoutMs = 30000, waitForPersonMs = 180000, profileDir = PROFILE_DIR, headless = false, chrome = findChrome(), settleMs = 0, onCheck = () => {} } = {}) {
  const { context, close, via } = await launch({ profileDir, headless, chrome });
  try {
    const page = context.pages()[0] ?? await context.newPage();
    // A passed check reloads the page, so the status that counts is the last document's.
    let status = 0;
    page.on('response', (r) => {
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status();
    });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page.waitForLoadState('load', { timeout: timeoutMs }).catch(() => {});
    let html = await page.content();
    let block = detectBlock(html);
    // Anti-bot pages often have no telling title, only a 403 or 498 status and a script
    // or a captcha that reloads the page once passed. Those get the same wait.
    const waiting = () => block?.kind === 'check' || (RETRY_STATUSES.has(status) && block?.kind !== 'denied');
    if (waiting()) {
      onCheck(block?.reason ?? `the store answered HTTP ${status}, maybe with a check`);
      const until = Date.now() + waitForPersonMs;
      while (waiting() && Date.now() < until) {
        if (page.isClosed()) return { ok: false, html, status, via, url, reason: 'the browser window was closed before the page opened' };
        await page.waitForTimeout(1000).catch(() => {});
        html = await page.content().catch(() => html);
        block = detectBlock(html);
      }
      if (page.isClosed()) return { ok: false, html, status, via, url, reason: 'the browser window was closed before the page opened' };
      await page.waitForLoadState('load', { timeout: timeoutMs }).catch(() => {});
      html = await page.content();
      block = detectBlock(html);
    }
    // Search pages fill their results with scripts after load; give them a quiet network.
    if (settleMs && !block) {
      await page.waitForLoadState('networkidle', { timeout: settleMs }).catch(() => {});
      html = await page.content();
    }
    const result = { html, status, via, url: page.url() };
    if (block) return { ok: false, ...result, reason: block.kind === 'check' ? `${block.reason}, not passed in time` : block.reason };
    if (status >= 400) return { ok: false, ...result, reason: RETRY_STATUSES.has(status) ? `HTTP ${status}, the page did not open while waiting` : `HTTP ${status}` };
    return { ok: true, ...result };
  } finally {
    await close();
  }
}

export async function fetchPage(url, { timeoutMs = 20000, browser = {}, curl = true, log = () => {} } = {}) {
  const plain = await plainFetch(url, timeoutMs);
  if (!needsBrowser(plain)) {
    if (plain.status !== 200) return { ok: false, html: plain.html, status: plain.status, via: 'fetch', url: plain.url, reason: plain.error ?? `HTTP ${plain.status}` };
    return { ok: true, html: plain.html, status: 200, via: 'fetch', url: plain.url };
  }
  if (curl) {
    const second = await curlFetch(url, timeoutMs);
    if (second.status === 200 && !needsBrowser(second)) return { ok: true, html: second.html, status: 200, via: 'curl', url: second.url };
  }
  const got = plain.status === 200 ? 'a check page' : plain.status ? `HTTP ${plain.status}` : plain.error;
  log(`${url}: plain request got ${got}, opening a browser window`);
  const waitForPersonMs = browser.waitForPersonMs ?? 180000;
  return openInBrowser(url, {
    timeoutMs: Math.max(timeoutMs, 30000),
    onCheck: (reason) => log(`${reason}. Solve it in the open browser window; waiting up to ${Math.round(waitForPersonMs / 1000)} seconds.`),
    ...browser,
    waitForPersonMs,
  });
}
