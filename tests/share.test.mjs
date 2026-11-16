import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compact, decodeShare, encodeShare, ShareError } from '../src/share.mjs';

const example = JSON.parse(readFileSync(new URL('../examples/wishlist.example.json', import.meta.url), 'utf8'));

test('a share link decodes to the poster fields of the wishlist', async () => {
  const hash = await encodeShare(example);
  assert.match(hash, /^v1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeShare(`#${hash}`), compact(example));
});

test('fields the poster does not show stay out of the link', () => {
  const item = compact(example).items.find((i) => i.id === 'dotted-mug');
  assert.equal(item.offers, undefined);
  assert.equal(item.price_source, undefined);
  assert.equal(item.image_file, undefined);
  assert.equal(item.price, 18.5);
  assert.equal(item.checked_at, '2026-11-14');
});

test('embedded photos are dropped, linked photos are kept', () => {
  const data = { ...example, items: [
    { id: 'a', name: 'A', image_url: 'data:image/png;base64,AAAA' },
    { id: 'b', name: 'B', image_url: 'https://example.com/b.jpg' },
  ] };
  assert.deepEqual(compact(data).items, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', image_url: 'https://example.com/b.jpg' }]);
});

test('a cut off link is reported as damaged', async () => {
  const hash = await encodeShare(example);
  await assert.rejects(decodeShare(`#${hash.slice(0, hash.length / 2)}`), ShareError);
  await assert.rejects(decodeShare('#something-else'), ShareError);
});
