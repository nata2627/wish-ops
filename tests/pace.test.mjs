import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pace, siteOf } from '../src/sources/pace.mjs';

const clock = (start) => {
  let t = start;
  return { now: () => t, sleep: async (ms) => { t += ms; } };
};

test('pages of one site wait for each other, other sites do not', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'wish-ops-pace-')), 'visits.json');
  const c = clock(1_000_000);
  const opts = { file, random: () => 0.5, ...c };
  assert.equal(await pace('https://www.ozon.ru/product/1/', opts), 0);
  assert.equal(await pace('https://www.ozon.ru/product/2/', opts), 2750);
  assert.equal(await pace('https://www.wildberries.ru/catalog/1/detail.aspx', opts), 0);
  c.sleep(10_000);
  assert.equal(await pace('https://ozon.ru/product/3/', opts), 0);
});

test('local pages are not paced and sites group by the last two labels', async () => {
  assert.equal(await pace('http://127.0.0.1:8080/x', { file: '/nonexistent/never-written.json' }), 0);
  assert.equal(siteOf('https://market.yandex.ru/card/x'), 'yandex.ru');
  assert.equal(siteOf('https://www.ozon.ru/'), 'ozon.ru');
});

test('read-only pace path falls back instead of throwing EACCES', async () => {
  if (process.platform === 'win32' || process.getuid?.() === 0) return;
  const lockedDir = mkdtempSync(join(tmpdir(), 'wish-ops-pace-ro-'));
  const fallback = join(mkdtempSync(join(tmpdir(), 'wish-ops-pace-fb-')), 'visits.json');
  chmodSync(lockedDir, 0o555);
  try {
    const waited = await pace('https://www.ozon.ru/product/1/', { file: join(lockedDir, 'sub', 'visits.json'), fallbackFile: fallback, now: () => 5000 });
    assert.equal(waited, 0);
    assert.ok(existsSync(fallback));
  } finally {
    chmodSync(lockedDir, 0o755);
  }
});
