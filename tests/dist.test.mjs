import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { buildPrompt } from '../scripts/build-dist.mjs';
import { readZip } from '../src/zip.mjs';

const DIST = new URL('../dist/', import.meta.url);
const SKILL = new URL('../skills/wish-ops/', import.meta.url);
const skillFiles = ['SKILL.md', ...readdirSync(new URL('references/', SKILL)).map((name) => `references/${name}`)];
const source = (name) => readFileSync(new URL(name, SKILL));

test('dist/ matches the skill folder', () => {
  const run = spawnSync(process.execPath, [new URL('../scripts/build-dist.mjs', import.meta.url).pathname, '--check'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});

test('skill zip holds one folder named like the skill', () => {
  const zip = readZip(readFileSync(new URL('wish-ops-skill.zip', DIST)));
  assert.deepEqual([...zip.keys()].sort(), skillFiles.map((name) => `wish-ops/${name}`).sort());
  for (const name of skillFiles) assert.ok(zip.get(`wish-ops/${name}`).equals(source(name)), name);
  assert.match(zip.get('wish-ops/SKILL.md').toString(), /^---\nname: wish-ops\n/);
});

test('plugin archive has plugin.json at the root and the skill under skills/', () => {
  const zip = readZip(readFileSync(new URL('wish-ops-plugin.zip', DIST)));
  assert.deepEqual([...zip.keys()].sort(), ['plugin.json', ...skillFiles.map((name) => `skills/wish-ops/${name}`)].sort());
  for (const name of skillFiles) assert.ok(zip.get(`skills/wish-ops/${name}`).equals(source(name)), name);
  const manifest = JSON.parse(zip.get('plugin.json'));
  assert.match(manifest.name, /^[a-z0-9_-]{1,64}$/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.description.length <= 1024);
  const ui = manifest.extensions['com.openai'].interface;
  for (const field of ['displayName', 'shortDescription', 'longDescription', 'developerName']) assert.ok(ui[field], field);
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
  assert.doesNotMatch(prompt, /extractor|curl|Chrome|price_source|Shopify/, 'tool details of the full version');
  assert.ok(prompt.includes(readFileSync(new URL('references/poster-template.md', SKILL), 'utf8').split('## Page')[1].trim().split('\n')[0]));
  assert.doesNotMatch(prompt, /\p{Script=Cyrillic}/u);
  assert.match(prompt, /Reply in the language of the user's messages|reply in the language of the user's messages/);
});
