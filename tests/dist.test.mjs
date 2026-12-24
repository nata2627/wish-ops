import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CHATS, buildPrompt, chatPart, chatSkill } from '../scripts/build-dist.mjs';
import { readZip } from '../src/zip.mjs';

const DIST = new URL('../dist/', import.meta.url);
const SKILL = new URL('../skills/wish-ops/', import.meta.url);

test('dist/ matches the skill folder', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/build-dist.mjs', import.meta.url)), '--check'], { encoding: 'utf8' });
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

// The generic prompt and one per chat part; every one of them is the whole chat version.
const PROMPTS = [undefined, ...CHATS];
// Fixed phrases, some marked for some chats only, like chat-mode.md.
const PHRASE_ROWS = readFileSync(new URL('references/phrases.ru.md', SKILL), 'utf8').split('\n')
  .map((line) => line.match(/^<!-- (not|only) ([a-z ]+) -->(.*)<!-- \/\1 -->$/)?.slice(1) ?? [undefined, '', line])
  .map(([kind, ids, row]) => ({ kind, ids: ids.split(' '), row }))
  .filter(({ row }) => /^\| [^C-]/.test(row));

test('a prompt for every chat part, written to dist/', () => {
  assert.ok(CHATS.length >= 2);
  for (const id of CHATS) assert.equal(readFileSync(new URL(`prompt-${id}.md`, DIST), 'utf8'), buildPrompt(id));
});

for (const id of PROMPTS) test(`chat prompt${id ? ` for ${id}` : ''} is the chat version: self-contained, in English, with the poster template`, () => {
  const prompt = buildPrompt(id);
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
  for (const { kind, ids, row } of PHRASE_ROWS) {
    const meant = !kind || ids.includes(id) === (kind === 'only');
    assert.equal(prompt.includes(row), meant, `fixed phrase ${meant ? 'missing' : 'meant for other chats'}: ${row.slice(0, 60)}`);
  }
  assert.match(prompt, /Reply in the language of the user's messages|reply in the language of the user's messages/);
  assert.doesNotMatch(prompt, /<!--/, 'a marker of chat-mode.md left in');
  assert.equal(prompt.split('\n---\n').length, 2, 'one line between the note for the person and the prompt');
});

test('a chat part fills its slots and leaves out the text marked for other chats', () => {
  const mode = readFileSync(new URL('references/chat-mode.md', SKILL), 'utf8');
  const marked = (kind) => [...mode.matchAll(new RegExp(`<!-- ${kind} ([a-z ]+) -->(.*?)<!-- /${kind} -->`, 'g'))].map(([, ids, text]) => ({ ids: ids.split(' '), text }));
  const generic = buildPrompt();
  for (const { text } of marked('not')) assert.ok(generic.includes(text), 'the generic prompt lost text');
  for (const id of CHATS) {
    const prompt = buildPrompt(id);
    const { name, sections } = chatPart(id);
    assert.ok(prompt.startsWith(`# wish-ops prompt for ${name}\n\n${sections['how-to']}\n\n---\n`));
    for (const [slot, body] of Object.entries(sections)) {
      assert.ok(prompt.includes(body), `section ${slot} is missing`);
      if (slot !== 'how-to') assert.ok(!generic.includes(body), `section ${slot} leaked into the generic prompt`);
    }
    for (const { ids, text } of marked('not')) assert.equal(prompt.includes(text), !ids.includes(id), `not ${ids}: ${text.slice(0, 40)}`);
    assert.match(prompt.split('\n---\n')[1], /^\s*# Chat mode\n\nAnswer the user's first message with a finished wishlist poster\./);
  }
});
