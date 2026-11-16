import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { validateWishlist, parseWishlist } from '../src/schema/validate.mjs';

const minimal = () => ({
  version: 1,
  title: 'Test',
  locale: 'en',
  items: [{ id: 'mug', name: 'Mug', price: 12, currency: 'EUR', checked_at: '2026-11-15' }],
});

const samples = ['examples', 'demo'].flatMap((dir) =>
  readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((f) => f.endsWith('.json')).map((f) => `${dir}/${f}`));

for (const file of samples) {
  test(`${file} is valid`, () => {
    const data = JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
    assert.deepEqual(validateWishlist(data), { ok: true, errors: [] });
  });
}

test('minimal wishlist is valid', () => {
  assert.equal(validateWishlist(minimal()).ok, true);
});

test('price without checked_at names the field', () => {
  const data = minimal();
  delete data.items[0].checked_at;
  assert.deepEqual(validateWishlist(data).errors, [
    'items[0]: missing field "checked_at" (a price is set, so add the date it was checked as YYYY-MM-DD)',
  ]);
});

test('unknown price as null needs no date', () => {
  const data = minimal();
  data.items[0].price = null;
  delete data.items[0].checked_at;
  assert.equal(validateWishlist(data).ok, true);
});

test('offer price without checked_at is rejected', () => {
  const data = minimal();
  data.items[0].offers = [{ store: 'Shop', url: 'https://example.com/a', price: 10 }];
  assert.deepEqual(validateWishlist(data).errors, ['items[0].offers[0]: missing field "checked_at" (a price is set, so add the date it was checked as YYYY-MM-DD)']);
});

test('extra root field is rejected, extra item field is allowed', () => {
  const data = minimal();
  data.extra = true;
  data.items[0].colors = ['red'];
  assert.deepEqual(validateWishlist(data).errors, ['top level: unknown field "extra"']);
});

test('price as a string gets one readable error', () => {
  const data = minimal();
  data.items[0].price = '12';
  assert.deepEqual(validateWishlist(data).errors, ['items[0].price: expected a number or null, got "12"']);
});

test('wrong date format is explained', () => {
  const data = minimal();
  data.items[0].checked_at = '15.11.2026';
  assert.deepEqual(validateWishlist(data).errors, ['items[0].checked_at: expected a date like 2026-11-15, got "15.11.2026"']);
});

test('trailing comma reports line and column', () => {
  const result = parseWishlist('{\n  "title": "x",\n}');
  assert.equal(result.ok, false);
  assert.match(result.errors[0], /line 3, column 1/);
});
