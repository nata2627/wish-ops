import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findTextIssues } from '../scripts/lint-text.mjs';

const EM_DASH = String.fromCodePoint(0x2014);

test('clean text has no issues', () => {
  assert.deepEqual(findTextIssues('plain text, with a hyphen - and commas', 'a.md'), []);
});

test('em dash is reported with line number', () => {
  const issues = findTextIssues(`first\nsecond ${EM_DASH} line`, 'a.md');
  assert.deepEqual(issues, [{ file: 'a.md', line: 2, rule: 'em dash' }]);
});

test('absolute home path is reported', () => {
  const issues = findTextIssues('see /' + 'Users/someone/file', 'b.mjs');
  assert.equal(issues[0].rule, 'absolute home path');
});
