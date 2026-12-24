// Opens store pages. A plain request comes first; shops that refuse programs
// (403, 429, empty page, JS shell, check page) are tried in the installed Chrome without a
// window, with the traces of headless mode hidden, and then in a visible window
// with its own profile. A persistent Chrome session (scripts/browser-session.mjs) can keep
// one window open across many pages after a person solves a captcha once.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { arch, homedir, platform, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { detectBlock } from '../extract.mjs';
import { pace } from './pace.mjs';

const PLATFORM_UA = { darwin: 'Macintosh; Intel Mac OS X 10_15_7', win32: 'Windows NT 10.0; Win64; x64' }[platform()] ?? 'X11; Linux x86_64';
const USER_AGENT = `Mozilla/5.0 (${PLATFORM_UA}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36`;
const RETRY_STATUSES = new Set([401, 403, 429, 498, 439]);
const PERM_ERROR = new Set(['EPERM', 'EACCES', 'EROFS']);

export const PROFILE_DIR = process.env.WISH_OPS_PROFILE ?? join(homedir(), '.wish-ops', 'chrome-profile');
const FALLBACK_PROFILE_DIR = join(tmpdir(), 'wish-ops', 'chrome-profile');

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

const visibleText = (html) => html
  .replace(/<(script|style|noscript|noframes|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const hasProductMarkup = (html) => /application\/ld\+json|property=["'](?:og:title|og:price|product:price)|itemprop=["']price["']/i.test(html);

// Some stores (Lamoda) return HTTP 200 with a non-empty HTML shell whose content loads only via JS.
export const isJsShell = (html) => !hasProductMarkup(html) && visibleText(html).length < 100;

// A missing domain will not open in a browser either; a redirect loop or a reset connection may.
export const needsBrowser = (page) => RETRY_STATUSES.has(page.status)
  || (page.status === 0 && page.error !== 'ENOTFOUND')
  || (page.status === 200 && (!page.html.trim() || detectBlock(page.html, { url: page.url }) || isJsShell(page.html)));

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  ...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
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

async function isDebuggerAlive(port, timeoutMs = 1500) {
  return fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) })
    .then((r) => r.ok, () => false);
}

async function waitForDebugger(port, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await isDebuggerAlive(port, 1000)) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the browser did not start within ${timeoutMs / 1000} s`);
}

// Caches and downloaded components Chrome rebuilds by itself. Cookies, local storage and
// IndexedDB stay, so shops still see a returning visitor; the profile shrank from 273 to
// 28 MB on 17.11 and Ozon still opened.
const PRUNE = [
  'Default/Cache', 'Default/Code Cache', 'Default/GPUCache', 'Default/Service Worker/CacheStorage',
  'GraphiteDawnCache', 'GPUPersistentCache', 'GrShaderCache', 'ShaderCache', 'BrowserMetrics',
  'component_crx_cache', 'optimization_guide_model_store', 'OnDeviceHeadSuggestModel', 'WasmTtsEngine',
];

// Chrome's helper processes outlive the main one by a moment and may still write to the
// cache (EACCES "Directory not empty", 18.11). A cache left behind is pruned next time;
// throwing here would hide the page's own result or error.
async function pruneProfile(profileDir) {
  for (const dir of PRUNE) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        rmSync(join(profileDir, dir), { recursive: true, force: true });
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  }
}

// Chrome is started as an ordinary program and Playwright only connects to it.
// Launched by Playwright, Chrome gets the automation switch, tells every page
// so (navigator.webdriver), and some shops answer that with 403 (Ozon did, 16.11).
// The port is chosen here: with --remote-debugging-port=0 Chrome also reports webdriver.

// Headless Chrome names itself HeadlessChrome in its user agent; the hidden run sends the
// one the same Chrome sends with a window. On Windows `chrome.exe --version` is a GUI binary
// that prints nothing to stdout, so read the version folder next to chrome.exe instead.
function windowUserAgent(executable) {
  let major = '140';
  if (platform() === 'win32') {
    try {
      const versionDir = readdirSync(dirname(executable)).find((name) => /^\d+\.\d+\.\d+\.\d+$/.test(name));
      if (versionDir) major = versionDir.split('.')[0];
    } catch {
      // Keep the fallback major version when Chrome lives in a non-standard folder.
    }
  } else {
    try {
      major = execFileSync(executable, ['--version'], { encoding: 'utf8', timeout: 5000 }).match(/(\d+)\./)?.[1] ?? major;
    } catch {
      // Keep the fallback major version.
    }
  }
  return `Mozilla/5.0 (${PLATFORM_UA}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function resolveProfileDir(profileDir) {
  try {
    mkdirSync(profileDir, { recursive: true });
    return profileDir;
  } catch (err) {
    if (!PERM_ERROR.has(err?.code) || profileDir === FALLBACK_PROFILE_DIR) throw err;
    mkdirSync(FALLBACK_PROFILE_DIR, { recursive: true });
    return FALLBACK_PROFILE_DIR;
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export const sessionFileFor = (profileDir) => `${resolveProfileDir(profileDir)}.session.json`;

// Returns { pid, port, profileDir } if a persistent Chrome window is alive for this profile.
export async function readActiveSession(profileDir = PROFILE_DIR) {
  const file = sessionFileFor(profileDir);
  if (!existsSync(file)) return null;
  let info;
  try {
    info = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    rmSync(file, { force: true });
    return null;
  }
  if (info?.port && await isDebuggerAlive(info.port)) return info;
  rmSync(file, { force: true });
  return null;
}

// Parallel calls share one Chrome profile; without a queue, the second Chrome cannot lock the
// profile and times out after 15 s. Serialize access with a lock file next to the profile folder.
export async function withProfileLock(profileDir, fn, { timeoutMs = 60000, staleMs = 180000, pollMs = 250 } = {}) {
  const dir = resolveProfileDir(profileDir);
  const lockFile = `${dir}.lock`;
  const until = Date.now() + timeoutMs;
  while (true) {
    try {
      writeFileSync(lockFile, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' });
      break;
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      let stale = false;
      try {
        const info = JSON.parse(readFileSync(lockFile, 'utf8'));
        stale = !pidAlive(info.pid) || (Date.now() - Number(info.at || 0)) > staleMs;
      } catch {
        stale = true;
      }
      if (stale) {
        rmSync(lockFile, { force: true });
        continue;
      }
      if (Date.now() >= until) throw new Error(`another browser run is holding ${dir} for more than ${Math.round(timeoutMs / 1000)} s`);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
  try {
    return await fn(dir);
  } finally {
    rmSync(lockFile, { force: true });
  }
}

// What headless Chrome still tells a page apart from a window: no window.chrome, the
// software WebGL renderer, the screen of a 800x600 display. Measured on 23.11 (task 3.8):
// with this, Yandex Market, eBay, IKEA and Wildberries opened without a window
// (headless as is got 403 or 498 from all four).
const HIDE_HEADLESS = (gpu) => {
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  if (!window.chrome) window.chrome = { runtime: {}, app: { isInstalled: false } };
  Object.defineProperty(screen, 'availHeight', { get: () => 875 });
  if (!gpu) return;
  const getParameter = WebGLRenderingContext.prototype.getParameter;
  WebGLRenderingContext.prototype.getParameter = function (p) {
    if (p === 37445) return gpu[0];
    if (p === 37446) return gpu[1];
    return getParameter.call(this, p);
  };
};
// The renderer an Apple silicon Mac reports; elsewhere the real one is unknown, so it is left alone.
const GPU = platform() === 'darwin' && arch() === 'arm64' ? ['Google Inc. (Apple)', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)'] : null;

function chromeArgs(profileDir, port, { headless, hidden, executable }) {
  return [
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--use-mock-keychain',
    '--password-store=basic',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    ...(headless ? ['--headless=new'] : []),
    ...(hidden ? ['--headless=new', '--window-size=1440,900', '--disable-blink-features=AutomationControlled', `--user-agent=${windowUserAgent(executable)}`] : []),
    'about:blank',
  ];
}

async function startChrome(executable, { profileDir, headless, hidden }) {
  mkdirSync(profileDir, { recursive: true });
  // The profile keeps its cookies without the system keychain, so macOS does not ask for a password.
  const port = await freePort();
  // A window behind the terminal counts as hidden, and Chrome then slows its timers and
  // rendering: lazy search results load late or not at all.
  const args = chromeArgs(profileDir, port, { headless, hidden, executable });
  const proc = spawn(executable, args, { stdio: 'ignore' });
  try {
    await waitForDebugger(port, 15000);
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const context = browser.contexts()[0];
    if (hidden) await context.addInitScript(HIDE_HEADLESS, GPU);
    let closing;
    const close = () => (closing ??= (async () => {
      await browser.close().catch(() => {});
      // The person may have closed the window already; then there is no exit event to wait for.
      if (proc.exitCode === null && proc.signalCode === null) {
        const exited = new Promise((resolve) => proc.once('exit', resolve));
        proc.kill();
        await exited;
      }
      await pruneProfile(profileDir);
    })());
    return { context, close, keepBrowser: false };
  } catch (err) {
    proc.kill();
    throw err;
  }
}

async function connectSession(session) {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${session.port}`);
  const context = browser.contexts()[0] ?? await browser.newContext();
  // Closing a CDP-connected browser disconnects Playwright without killing the user's open Chrome window.
  return { context, close: () => browser.close().catch(() => {}), via: 'chrome-session', keepBrowser: true };
}

async function launch({ profileDir, headless, hidden, chrome, useSession = true }) {
  if (useSession && !hidden && !headless) {
    const active = await readActiveSession(profileDir);
    if (active) return connectSession(active);
  }
  if (chrome) return { ...(await startChrome(chrome, { profileDir, headless, hidden })), via: hidden ? 'chrome-hidden' : 'chrome' };
  // No Chrome on this computer: Playwright's own Chromium.
  const context = await chromium.launchPersistentContext(profileDir, { headless, viewport: null });
  return { context, close: () => context.close(), via: 'chromium', keepBrowser: false };
}

// Opens a detached Chrome window that stays alive across read-page/extract-product calls so a
// user solves a site captcha once instead of once per link. Close it with closeSession().
export async function openSession({ url = null, profileDir = PROFILE_DIR, chrome = findChrome() ?? chromium.executablePath(), headless = false, waitForPersonMs = 180000, settleMs = 8000, onCheck = () => {} } = {}) {
  const dir = resolveProfileDir(profileDir);
  let session = await readActiveSession(dir);
  if (!session) {
    await withProfileLock(dir, async (lockedDir) => {
      const existing = await readActiveSession(lockedDir);
      if (existing) {
        session = existing;
        return;
      }
      const port = await freePort();
      const args = chromeArgs(lockedDir, port, { headless, hidden: false, executable: chrome });
      const proc = spawn(chrome, args, { stdio: 'ignore', detached: true });
      proc.unref();
      try {
        await waitForDebugger(port, 15000);
      } catch (err) {
        try { process.kill(proc.pid); } catch { /* already exited */ }
        throw err;
      }
      session = { pid: proc.pid, port, profileDir: lockedDir, startedAt: Date.now() };
      writeFileSync(sessionFileFor(lockedDir), JSON.stringify(session, null, 2));
    });
  }
  if (!url) return { ok: true, ...session, via: 'chrome-session' };
  const page = await openInBrowser(url, { profileDir: dir, waitForPersonMs, settleMs, onCheck, useSession: true, keepTab: true });
  return { ...session, ok: page.ok, url: page.url, status: page.status, via: page.via, ...(page.needs_person ? { needs_person: true } : {}), ...(page.reason ? { reason: page.reason } : {}) };
}

export async function closeSession({ profileDir = PROFILE_DIR } = {}) {
  const dir = resolveProfileDir(profileDir);
  const file = sessionFileFor(dir);
  if (!existsSync(file)) return { closed: false, reason: 'no active browser session' };
  let info = null;
  try { info = JSON.parse(readFileSync(file, 'utf8')); } catch { /* corrupt file */ }
  rmSync(file, { force: true });
  if (info?.pid && pidAlive(info.pid)) {
    try { process.kill(info.pid); } catch { /* already gone */ }
    const until = Date.now() + 5000;
    while (pidAlive(info.pid) && Date.now() < until) await new Promise((r) => setTimeout(r, 150));
  }
  await pruneProfile(dir);
  return { closed: true, pid: info?.pid ?? null, port: info?.port ?? null };
}

// Anti-bot checks that pass by themselves do so within 5-15 s (WB took 7 s, 16.11). Past that
// a person is needed: the caller gets needs_person and asks for a longer wait while someone
// watches the window, instead of every blocked shop holding the run for minutes.
export const AUTO_WAIT_MS = 20000;

export const checkMessage = (reason, waitMs) => (waitMs > AUTO_WAIT_MS
  ? `${reason}. Solve it in the open browser window; waiting up to ${Math.round(waitMs / 1000)} seconds.`
  : `${reason}. Waiting up to ${Math.round(waitMs / 1000)} seconds for it to pass by itself.`);

export async function openInBrowser(url, { timeoutMs = 30000, waitForPersonMs = AUTO_WAIT_MS, profileDir = PROFILE_DIR, headless = false, hidden = false, chrome = findChrome(), settleMs = 0, collect = null, onCheck = () => {}, deadlineMs = 2 * timeoutMs + waitForPersonMs + settleMs, lockTimeoutMs = 60000, useSession = true, keepTab = false } = {}) {
  return withProfileLock(profileDir, async (dir) => {
    const { context, close, via, keepBrowser } = await launch({ profileDir: dir, headless, hidden, chrome, useSession });
    let page = null;
    const cleanup = async () => {
      if (keepBrowser && page && !keepTab && !page.isClosed()) await page.close().catch(() => {});
      await close();
    };
    // Some shops answer a suspected robot with a page whose scripts never stop (Amazon, Zalando
    // and ASOS without a window, 23.11): every read of it waits forever. Closing the tab/browser ends them.
    let expired = false;
    const timer = setTimeout(() => { expired = true; cleanup(); }, deadlineMs);
    try {
      page = keepBrowser ? await context.newPage() : (context.pages()[0] ?? await context.newPage());
      // A passed check reloads the page, so the status that counts is the last document's.
      let status = 0;
      page.on('response', (r) => {
        if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status();
      });
      // collect: JSON the page asks its own server for (WB loads the item card this way).
      // Reading those answers needs no extra request and nothing copied from the site's code.
      const bodies = [];
      if (collect) {
        page.on('response', (r) => {
          if (collect.test(r.url())) bodies.push(r.text().then((body) => ({ url: r.url(), body }), () => null));
        });
      }
      // A script from a host that never answers holds DOMContentLoaded back for good, while the
      // document itself has arrived (accounts.ikea.com outside the VPN, 18.11). Then read what is there.
      const stalled = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs }).then(() => false, (err) => {
        if (!status || err.name !== 'TimeoutError') throw err;
        return true;
      });
      if (!stalled) await page.waitForLoadState('load', { timeout: timeoutMs }).catch(() => {});
      let html = await page.content();
      let block = detectBlock(html, { url: page.url() });
      // Anti-bot pages often have no telling title, only a 403 or 498 status and a script
      // or a captcha that reloads the page once passed. Some (Lamoda) redirect to a check
      // page only after initial load via JS, so we check both before and after settleMs.
      const waiting = () => block?.kind === 'check' || (RETRY_STATUSES.has(status) && block?.kind !== 'denied');
      const waitForCheck = async () => {
        if (!waiting()) return null;
        onCheck(block?.reason ?? `the store answered HTTP ${status}, maybe with a check`);
        const until = Date.now() + waitForPersonMs;
        while (waiting() && Date.now() < until) {
          if (page.isClosed()) return { ok: false, html, status, via, url, reason: 'the browser window was closed before the page opened' };
          await page.waitForTimeout(1000).catch(() => {});
          html = await page.content().catch(() => html);
          block = detectBlock(html, { url: page.url() });
        }
        if (page.isClosed()) return { ok: false, html, status, via, url, reason: 'the browser window was closed before the page opened' };
        await page.waitForLoadState('load', { timeout: timeoutMs }).catch(() => {});
        html = await page.content();
        block = detectBlock(html, { url: page.url() });
        return null;
      };
      const early = await waitForCheck();
      if (early) return early;
      // Search pages fill their results with scripts after load; give them a quiet network.
      if (settleMs && !block) {
        await page.waitForLoadState('networkidle', { timeout: settleMs }).catch(() => {});
        html = await page.content();
        block = detectBlock(html, { url: page.url() });
        const late = await waitForCheck();
        if (late) return late;
        if (!block) {
          await page.waitForLoadState('networkidle', { timeout: Math.min(settleMs, 4000) }).catch(() => {});
          html = await page.content();
          block = detectBlock(html, { url: page.url() });
        }
      }
      const responses = (await Promise.all(bodies)).filter(Boolean);
      const result = { html, status, via, url: page.url(), ...(collect ? { responses } : {}) };
      const waited = `${Math.round(waitForPersonMs / 1000)} s`;
      if (block?.kind === 'check') return { ok: false, ...result, needs_person: true, reason: `${block.reason}, not passed within ${waited}` };
      if (block) return { ok: false, ...result, reason: block.reason };
      if (RETRY_STATUSES.has(status)) return { ok: false, ...result, needs_person: true, reason: `HTTP ${status}, the page did not open within ${waited}` };
      if (status >= 400) return { ok: false, ...result, reason: `HTTP ${status}` };
      return { ok: true, ...result };
    } catch (err) {
      if (!expired) throw err;
      return { ok: false, html: '', status: 0, via, url, reason: `the page did not settle within ${Math.round(deadlineMs / 1000)} s` };
    } finally {
      clearTimeout(timer);
      await cleanup();
    }
  }, { timeoutMs: lockTimeoutMs });
}

export async function fetchPage(url, { timeoutMs = 20000, browser = {}, curl = true, log = () => {} } = {}) {
  await pace(url);
  const plain = await plainFetch(url, timeoutMs);
  if (!needsBrowser(plain)) {
    if (plain.status !== 200) return { ok: false, html: plain.html, status: plain.status, via: 'fetch', url: plain.url, reason: plain.error ?? `HTTP ${plain.status}` };
    return { ok: true, html: plain.html, status: 200, via: 'fetch', url: plain.url };
  }
  if (curl) {
    const second = await curlFetch(url, timeoutMs);
    if (second.status === 200 && !needsBrowser(second)) return { ok: true, html: second.html, status: 200, via: 'curl', url: second.url };
  }
  const got = plain.status === 200 ? (isJsShell(plain.html) ? 'a JS shell' : 'a check page') : plain.status ? `HTTP ${plain.status}` : plain.error;
  const profileDir = browser.profileDir ?? PROFILE_DIR;
  // When a persistent Chrome session is already open (e.g. user solved a Lamoda/Ozon captcha),
  // reuse it directly instead of spinning up a separate headless run that would hit captcha again.
  const active = browser.useSession === false ? null : await readActiveSession(profileDir);
  if (active) {
    log(`${url}: plain request got ${got}, reusing open browser session`);
    const waitForPersonMs = browser.waitForPersonMs ?? AUTO_WAIT_MS;
    return openInBrowser(url, {
      timeoutMs: Math.max(timeoutMs, 30000),
      onCheck: (reason) => log(checkMessage(reason, waitForPersonMs)),
      ...browser,
      waitForPersonMs,
    });
  }
  const chrome = browser.chrome === undefined ? findChrome() : browser.chrome;
  let before = `plain request got ${got}`;
  if (chrome && browser.hidden !== false) {
    log(`${url}: ${before}, trying Chrome without a window`);
    const quiet = await openInBrowser(url, {
      chrome, profileDir: browser.profileDir, settleMs: browser.settleMs, hidden: true,
      timeoutMs: Math.max(timeoutMs, 20000), waitForPersonMs: 15000, deadlineMs: 45000,
    });
    if (quiet.ok) return quiet;
    before = `without a window: ${quiet.reason}`;
  }
  log(`${url}: ${before}, opening a browser window`);
  const waitForPersonMs = browser.waitForPersonMs ?? AUTO_WAIT_MS;
  return openInBrowser(url, {
    timeoutMs: Math.max(timeoutMs, 30000),
    onCheck: (reason) => log(checkMessage(reason, waitForPersonMs)),
    ...browser,
    waitForPersonMs,
  });
}
