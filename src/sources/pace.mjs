// Shops answer bursts of requests with captchas. Each page of one site waits 1.5-4 s after
// the previous one, also across the separate processes an agent starts one per page, so the
// last visit to each site is kept in a small file next to the browser profile.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const PACE_FILE = process.env.WISH_OPS_PACE_FILE ?? join(homedir(), '.wish-ops', 'last-visit.json');
const FALLBACK_PACE_FILE = join(tmpdir(), 'wish-ops', 'last-visit.json');

// ozon.ru and www.ozon.ru are one site; market.yandex.ru counts as yandex.ru.
export const siteOf = (url) => new URL(url).hostname.split('.').slice(-2).join('.');

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;
const PERM_ERROR = new Set(['EPERM', 'EACCES', 'EROFS']);

function readVisits(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeVisits(file, visits) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(visits));
}

// Returns how long it waited, in ms.
export async function pace(url, { file = PACE_FILE, fallbackFile = FALLBACK_PACE_FILE, minMs = 1500, maxMs = 4000, random = Math.random, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const { hostname } = new URL(url);
  if (LOCAL.test(hostname)) return 0;
  const site = siteOf(url);
  let target = file;
  let visits = readVisits(file);
  if (visits === null && fallbackFile && fallbackFile !== file) {
    const alt = readVisits(fallbackFile);
    if (alt !== null) {
      visits = alt;
      target = fallbackFile;
    }
  }
  visits ??= {};
  const gap = minMs + random() * (maxMs - minMs);
  const wait = Math.max(0, (visits[site] ?? 0) + gap - now());
  if (wait) await sleep(wait);
  visits[site] = now();
  try {
    writeVisits(target, visits);
  } catch (err) {
    // Sandboxed agents often block writes outside the repo; fall back to tmpdir instead of breaking store access.
    if (!PERM_ERROR.has(err?.code)) throw err;
    if (fallbackFile && target !== fallbackFile) {
      try {
        writeVisits(fallbackFile, visits);
      } catch (fallbackErr) {
        if (!PERM_ERROR.has(fallbackErr?.code)) throw fallbackErr;
      }
    }
  }
  return Math.round(wait);
}
