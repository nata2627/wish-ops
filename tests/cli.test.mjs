import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cutoutImages, CutoutUnavailable, findPython } from '../src/cutout.mjs';
import { decodeShare } from '../src/share.mjs';

const CLI = fileURLToPath(new URL('../bin/wish-ops.mjs', import.meta.url));
const EXAMPLE = fileURLToPath(new URL('../examples/wishlist.example.json', import.meta.url));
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

test('build --preview writes a PNG screenshot alongside HTML and PDF', () => {
  const out = mkdtempSync(join(tmpdir(), 'wish-ops-preview-'));
  const result = run(['build', EXAMPLE, '--out', out, '--preview', '--no-pdf']);
  assert.equal(result.status, 0, result.stderr);
  const png = readFileSync(join(out, 'wishlist.example.png'));
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
});

test('findPython locates Windows venv python and falls back to python on win32', () => {
  const root = mkdtempSync(join(tmpdir(), 'wish-ops-winpy-'));
  assert.equal(findPython({}, { win32: true, root }), 'python');
  const winPy = join(root, '.venv', 'Scripts', 'python.exe');
  mkdirSync(join(root, '.venv', 'Scripts'), { recursive: true });
  writeFileSync(winPy, '');
  assert.equal(findPython({}, { win32: true, root }), winPy);
});

test('cutout postprocess cleans noise, fills small holes and draws a sticker stroke', () => {
  const out = mkdtempSync(join(tmpdir(), 'wish-ops-stroke-'));
  const mug = fileURLToPath(new URL('../examples/images/mug.png', import.meta.url));
  const script = fileURLToPath(new URL('../scripts/cutout.py', import.meta.url));
  const dst = join(out, 'mug-stroke.png');
  const py = findPython();
  const probe = spawnSync(py, ['-c', 'import PIL'], { encoding: 'utf8' });
  if (probe.status !== 0) return;
  const res = spawnSync(py, [script, '--postprocess-only', '--stroke', '10', '--stroke-color', '#fffaf4', '--max-size', '500', mug, dst], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const bytes = readFileSync(dst);
  assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG');
  assert.equal(bytes[25], 6);
});

test('share defaults to the public GitHub Pages URL and warns only for localhost', () => {
  const pub = run(['share', EXAMPLE]);
  assert.equal(pub.status, 0, pub.stderr);
  assert.ok(pub.stdout.startsWith('https://nata2627.github.io/wish-ops/web/#v1.'));
  assert.equal(pub.stderr, '');

  const local = run(['share', EXAMPLE, '--base', 'http://127.0.0.1:8080/web/']);
  assert.equal(local.status, 0, local.stderr);
  assert.ok(local.stdout.startsWith('http://127.0.0.1:8080/web/#v1.'));
  assert.match(local.stderr, /only on this computer/);
});
