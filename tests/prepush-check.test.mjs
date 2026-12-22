import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkCommitMessage, checkFile, hashDirs } from '../scripts/prepush-check.mjs';

const EM_DASH = String.fromCodePoint(0x2014);
const CYRILLIC_WORD = '\u043f\u0440\u0438\u0432\u0435\u0442';

test('clean commit message passes', () => {
  assert.deepEqual(checkCommitMessage('Add grid layouts for 6 to 16 items\n'), []);
});

test('Cyrillic commit message fails', () => {
  assert.deepEqual(checkCommitMessage(`Add ${CYRILLIC_WORD}`), ['contains Cyrillic, write in English']);
});

test('commit with a body fails', () => {
  assert.deepEqual(checkCommitMessage('Add schema\n\nLonger explanation here'), ['has a body, keep one line']);
});

test('commit longer than 72 characters fails', () => {
  assert.deepEqual(checkCommitMessage(`Add ${'x'.repeat(70)}`), ['subject is 74 characters, limit 72']);
});

test('work-on-request phrase in commit fails', () => {
  assert.deepEqual(checkCommitMessage('Rename fields as requested'), ['work-on-request phrase "as requested"']);
});

test('trailer and AI words in commit fail', () => {
  const problems = checkCommitMessage('Fix layout\n\nCo-Authored-By: Someone <x@example.com>');
  assert.ok(problems.includes('mentions AI authorship'));
  assert.ok(checkCommitMessage('Tune AI prompt').includes('mentions "AI"'));
  assert.deepEqual(checkCommitMessage('Update ChatGPT prompt rules'), []);
});

test('clean file passes', () => {
  assert.deepEqual(checkFile('src/a.mjs', Buffer.from('export const a = 1;\n')), []);
});

test('Cyrillic outside translation files fails, inside passes', () => {
  assert.deepEqual(checkFile('src/a.mjs', Buffer.from(`// ok\nconst s = '${CYRILLIC_WORD}';\n`)), ['Cyrillic at line 2, only translations may use it']);
  assert.deepEqual(checkFile('web/i18n/ru.json', Buffer.from(`{"a": "${CYRILLIC_WORD}"}`)), []);
});

test('copy of a personal image fails by hash', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wish-ops-personal-'));
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  writeFileSync(join(dir, 'private.png'), bytes);
  const personalHashes = hashDirs([dir]);
  assert.deepEqual(checkFile('examples/images/a.png', bytes, { personalHashes }), ['same bytes as a file from the personal wishlist']);
  assert.deepEqual(checkFile('examples/images/b.png', Buffer.from([1, 2]), { personalHashes }), []);
});

test('em dash, home path, emails and private words fail', () => {
  const text = `a ${EM_DASH} b\nsee /${'Users'}/me\nmail jane.doe${'@'}mail.test\nsecret-name here`;
  const problems = checkFile('docs/x.md', Buffer.from(text), { words: ['secret-name'] });
  assert.deepEqual(problems, ['em dash at line 1', 'absolute home path at line 2', 'email address at line 3', 'contains a private word']);
});

test('platform names only where installation is described', () => {
  const text = Buffer.from('Works in Codex and other agents');
  assert.match(checkFile('src/x.mjs', text)[0], /platform name "Codex"/);
  assert.deepEqual(checkFile('README.md', text), []);
  assert.deepEqual(checkFile('skills/wish-ops/SKILL.md', text), []);
});

test('work files and secrets are rejected', () => {
  assert.deepEqual(checkFile('orchestration/PLAN.md', Buffer.from('plan')), ['work file must not be committed']);
  assert.deepEqual(checkFile('STATE.md', Buffer.from('state')), ['work file must not be committed']);
  assert.deepEqual(checkFile('runs/AUDIT.md', Buffer.from('audit')), ['work file must not be committed']);
  assert.deepEqual(checkFile('scripts/harness/state_check.py', Buffer.from('x')), ['work file must not be committed']);
  assert.deepEqual(checkFile('.agents/hooks.json', Buffer.from('{}')), ['work file must not be committed']);
  assert.deepEqual(checkFile('.agents/skills.json', Buffer.from('{"entries":[{"path":"skills"}]}\n')), []);
  assert.deepEqual(checkFile('.env', Buffer.from('X=1')), ['looks like a secrets file']);
  assert.deepEqual(checkFile('src/k.mjs', Buffer.from(`const k = 'AKIA${'A'.repeat(16)}';`)), ['possible AWS key']);
});

test('saved store pages keep their text but not private data', () => {
  const page = `<h1>${CYRILLIC_WORD} ${EM_DASH} shop${'@'}store.test</h1>\nwe act on behalf of the owner\nsecret-name`;
  assert.deepEqual(checkFile('tests/fixtures/pages/shop.html', Buffer.from(page), { words: ['secret-name'] }), ['contains a private word']);
  assert.ok(checkFile('tests/fixtures/pages/shop.html', Buffer.from(`/${'Users'}/me`)).length);
  assert.ok(checkFile('tests/fixtures/notes.md', Buffer.from(page)).length > 1);
});
