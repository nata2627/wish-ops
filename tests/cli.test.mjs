import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cutoutImages, CutoutUnavailable, findPython } from '../src/cutout.mjs';
import { decodeShare } from '../src/share.mjs';

const CLI = new URL('../bin/wish-ops.mjs', import.meta.url).pathname;
const EXAMPLE = new URL('../examples/wishlist.example.json', import.meta.url).pathname;
const run = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

test('build writes HTML with embedded images and an A4-wide PDF', () => {
  const out = mkdtempSync(join(tmpdir(), 'wish-ops-build-'));
  const result = run(['build', EXAMPLE, '--out', out]);
  assert.equal(result.status, 0, result.stderr);
  const html = readFileSync(join(out, 'wishlist.example.html'), 'utf8');
  assert.equal(html.match(/class="piece"/g).length, 5);
  assert.equal(html.match(/<img src="data:image\//g).length, 5);
  assert.ok(!/<img src="http/.test(html));
  const pdf = readFileSync(join(out, 'wishlist.example.pdf'));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  // 210 x 384 mm in points
  assert.match(pdf.toString('latin1'), /\/MediaBox \[0 0 595\.\d+ 1088\.\d+\]|\/MediaBox \[0 0 59[45]\.?\d* 108[89]\.?\d*\]/);
});

test('invalid wishlist exits with readable errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wish-ops-bad-'));
  const file = join(dir, 'bad.json');
  writeFileSync(file, JSON.stringify({ version: 1, title: 'x', locale: 'en', items: [{ id: 'a', name: 'A', price: 5 }] }));
  const result = run(['build', file, '--out', dir]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /items\[0\]: missing field "checked_at"/);
  assert.ok(!existsSync(join(dir, 'bad.html')));
});

test('--cutout without rembg names the install command', () => {
  const out = mkdtempSync(join(tmpdir(), 'wish-ops-cut-'));
  const result = run(['build', EXAMPLE, '--out', out, '--cutout', '--no-pdf'], { WISH_OPS_PYTHON: '/nonexistent/python3' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--cutout needs rembg/);
  assert.match(result.stderr, /pip install "rembg\[cpu\]"/);
  assert.throws(() => cutoutImages({ a: 'data:image/png;base64,AA' }, { python: '/nonexistent/python3' }), CutoutUnavailable);
});

test('image type is taken from the bytes', async () => {
  const { sniffImage } = await import('../src/build.mjs');
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
  assert.equal(sniffImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'image/webp');
  assert.equal(sniffImage(Buffer.from('<html>', 'latin1')), null);
});

const hasRembg = spawnSync(findPython(), ['-c', 'import rembg'], { encoding: 'utf8' }).status === 0;

test('--cutout turns a photo into a PNG with transparency', { skip: !hasRembg && 'rembg is not installed' }, () => {
  const out = mkdtempSync(join(tmpdir(), 'wish-ops-cutout-'));
  const png = readFileSync(new URL('../examples/images/mug.png', import.meta.url));
  const result = cutoutImages({ mug: `data:image/png;base64,${png.toString('base64')}` }, { model: 'u2netp', cacheDir: out });
  assert.match(result.mug, /^data:image\/png;base64,/);
  // PNG color type 6 is RGBA.
  assert.equal(Buffer.from(result.mug.split(',')[1], 'base64')[25], 6);
});

test('share prints a page link that decodes back to the wishlist', async () => {
  const result = run(['share', EXAMPLE, '--base', 'https://example.com/wish-ops/']);
  assert.equal(result.status, 0, result.stderr);
  const url = new URL(result.stdout.trim());
  assert.equal(url.origin + url.pathname, 'https://example.com/wish-ops/');
  const shared = await decodeShare(url.hash);
  const example = JSON.parse(readFileSync(EXAMPLE, 'utf8'));
  assert.deepEqual(shared.items.map((i) => i.name), example.items.map((i) => i.name));
  assert.equal(result.stderr, '');
});

test('share without --base warns that the link is local', () => {
  const result = run(['share', EXAMPLE]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.startsWith('http://127.0.0.1:8080/web/#v1.'));
  assert.match(result.stderr, /only on this computer/);
});
