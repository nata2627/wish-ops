import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildPrompt, chatSkill } from '../scripts/build-dist.mjs';
import { readZip } from '../src/zip.mjs';

const DIST = new URL('../dist/', import.meta.url);
const SKILL = new URL('../skills/wish-ops/', import.meta.url);

test('dist/ matches the skill folder', () => {
  const run = spawnSync(process.execPath, [new URL('../scripts/build-dist.mjs', import.meta.url).pathname, '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});

test('skill zip holds one folder with the chat skill in a single SKILL.md', () => {
  const zip = readZip(readFileSync(new URL('wish-ops.skill', DIST)));
  assert.deepEqual([...zip.keys()], ['wish-ops/SKILL.md']);
  assert.equal(zip.get('wish-ops/SKILL.md').toString(), chatSkill());
});

test('chat skill: valid frontmatter, then the same text as the prompt', () => {
  const skill = chatSkill();
  const [, front, body] = skill.match(/^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/);
  const fields = Object.fromEntries(front.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
  assert.equal(fields.name, 'wish-ops');
  assert.ok(JSON.parse(fields.description).length <= 1024);
  assert.ok(buildPrompt().endsWith(body));
});

test('chat prompt is the chat version: self-contained, in English, with the poster template', () => {
  const prompt = buildPrompt();
  assert.doesNotMatch(prompt, /\]\((references\/)?[\w.-]+\.(md|json)\)/, 'link to a file the chat does not have');
  assert.doesNotMatch(prompt, /SKILL\.md|^## (Which mode|add|find|build|export|Setup|Report at the end)\b/m, 'a full-version section left in');
  assert.doesNotMatch(prompt, /read-page\.mjs|extract-product\.mjs|npm install/, 'command line steps left in');
  assert.match(prompt.split('\n---\n')[1], /^\s*# Chat mode\n\nAnswer the user's first message with a finished wishlist poster\./, 'the contract opens the prompt');
  assert.match(prompt, /## Before you send\n\n(- \[ \] .+\n)+$/, 'the checklist ends the prompt');
  for (const title of ['Rules', 'How to pick', 'The answer', 'Poster template']) assert.match(prompt, new RegExp(`^## ${title}$`, 'm'));
  assert.doesNotMatch(prompt, /^## (Two versions|Honest data|Where to search|Known behavior)/m, 'full-version text in the chat prompt');
  assert.doesNotMatch(prompt, /extractor|curl|Chrome|price_source/, 'tool details of the full version');
  assert.ok(prompt.includes(readFileSync(new URL('references/poster-template.md', SKILL), 'utf8').split('## Page')[1].trim().split('\n')[0]));
  assert.doesNotMatch(prompt.replace(/^### Fixed phrases\n[\s\S]*?(?=\n## )/m, ''), /\p{Script=Cyrillic}/u, 'Cyrillic outside the fixed phrases');
  for (const row of readFileSync(new URL('references/phrases.ru.md', SKILL), 'utf8').split('\n').filter((line) => /^\| [^C-]/.test(line))) assert.ok(prompt.includes(row), 'a fixed phrase is missing');
  assert.match(prompt, /Reply in the language of the user's messages|reply in the language of the user's messages/);
});
