import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

test('chromium renders a page', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<h1>ok</h1>');
    assert.equal(await page.textContent('h1'), 'ok');
  } finally {
    await browser.close();
  }
});
