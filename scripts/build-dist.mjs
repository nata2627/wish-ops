#!/usr/bin/env node
// Builds dist/ from skills/wish-ops: wish-ops.skill (a zip, the format chat apps ask for since
// November 2026) for chat apps that take skills, prompt.md for every other chat, and
// prompt-<chat>.md for each chat with its own part in references/chat-<chat>.md. All of them
// are the chat version only. A plugin archive for chat apps was dropped on 20.11: the one app
// that took it wrote its own page and made up photos, while the same rules pasted as a prompt
// filled the template exactly. Every file in dist/ is generated, so the skill folder stays the only place
// where the instructions are written.
// Usage: node scripts/build-dist.mjs [--check]
// It also writes skills/wish-ops/references/poster-template.md from the theme.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createZip } from '../src/zip.mjs';
import { buildPosterTemplate } from '../src/render/chat-template.mjs';

const ROOT = new URL('../', import.meta.url);
const SKILL_DIR = new URL('skills/wish-ops/', ROOT);
const DIST = new URL('dist/', ROOT);
const PACKAGE = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8'));

// The chat version is chat-mode.md and the poster template, nothing else: the rest of the
// skill is the full version's work with the command line tool and only blurs the rules.
const CHECKLIST = '## Before you send';
// Generated from the theme, kept in the skill folder so the skill zip carries it.
const TEMPLATE = new URL('references/poster-template.md', SKILL_DIR);

const read = (path) => readFileSync(new URL(path, SKILL_DIR), 'utf8');

const demote = (markdown) => markdown.replace(/^(#+) /gm, '#$1 ');

// Chats whose page tools differ enough to need their own rules: each has references/chat-<id>.md.
const CHAT_PART = /^chat-(?!mode\.md$)([a-z]+)\.md$/;
export const CHATS = readdirSync(new URL('references/', SKILL_DIR)).map((name) => name.match(CHAT_PART)?.[1]).filter(Boolean).sort();

// A chat part is a title (the chat's name), notes for whoever edits it, then `## <slot>` sections.
// `how-to` is the line above the prompt for the person; every other section fills the marker
// `<!-- slot <name> -->` in chat-mode.md.
export function chatPart(id) {
  const text = read(`references/chat-${id}.md`);
  const sections = {};
  for (const [, slot, body] of text.matchAll(/^## (\S+)\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)) sections[slot] = body.trim();
  return { name: text.match(/^# (.+)$/m)[1], sections };
}

// chat-mode.md is one text for every chat. Its markers say where chats differ: text inside
// `<!-- not <ids> -->...<!-- /not -->` is left out for those chats, text inside `only` is kept
// only for them, and a slot takes the chat's section of that name. Markers stay inside one line;
// a line left empty by them is dropped, so the text without a chat part reads as before.
// phrases.ru.md marks its rows the same way.
function tailor(text, id, sections = {}) {
  const used = new Set();
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.includes('<!--')) {
      out.push(line);
      continue;
    }
    const result = line
      .replace(/<!-- (not|only) ([a-z ]+) -->(.*?)<!-- \/\1 -->/g, (_, kind, ids, inner) => (ids.split(' ').includes(id) === (kind === 'only') ? inner : ''))
      .replace(/<!-- slot ([a-z-]+) -->/g, (marker, slot, at, whole) => {
        used.add(slot);
        const body = sections[slot] ?? '';
        const lead = body && at > 0 && !/\s/.test(whole[at - 1]) ? ' ' : '';
        return lead + (body && at + marker.length < whole.length ? `${body} ` : body);
      });
    if (result.includes('<!--')) throw new Error(`unknown marker: ${line.slice(0, 80)}`);
    if (result.trim()) out.push(result);
    else if (out.at(-1) === '' && lines[i + 1] === '') i += 1;
  }
  const unused = Object.keys(sections).filter((slot) => slot !== 'how-to' && !used.has(slot));
  if (unused.length) throw new Error(`chat-${id}.md: no slot in chat-mode.md for ${unused.join(', ')}`);
  return out.join('\n');
}

// One prompt for every language: the model answers in the language the user writes in.
const HOW_TO = 'Copy everything below the line into a new chat that can search the web (or attach this file), then send your wishes in any language: words, store links or screenshots. The chat answers with a ready poster page: open it in a browser and tap PDF on the poster.';

// The chat rules, the template and the checklist in one text. Weaker models hold the first
// and the last lines best: the contract opens it, the checklist ends it.
function chatBody(id, sections) {
  const chat = tailor(read('references/chat-mode.md'), id, sections).trim();
  const [rules, checklist] = chat.split(`\n${CHECKLIST}\n`);
  const template = demote(read('references/poster-template.md')).trim();
  // Sentences the author chose in Russian; a retold version loses the tone (24.11). Each chat
  // gets only its own rows: with both photo sentences one chat took the wrong one (24.11).
  const phrases = demote(tailor(read('references/phrases.ru.md'), id)).trim();
  return [rules.trim(), phrases, template, `${CHECKLIST}\n\n${checklist.trim()}`].join('\n\n') + '\n';
}

export function buildPrompt(id) {
  if (!id) return ['# wish-ops prompt for chats', HOW_TO, '---', chatBody()].join('\n\n');
  const { name, sections } = chatPart(id);
  return [`# wish-ops prompt for ${name}`, sections['how-to'], '---', chatBody(id, sections)].join('\n\n');
}

// Chats with skills got the full skill before 18.11, and one chat app never opened the chat rules
// in references/: it asked nothing, but wrote its own cards and a PDF without photos. The
// chat skill is now one file, so whatever loads the skill has every rule.
export const CHAT_DESCRIPTION = 'Builds a wishlist poster at once from wishes given as words, store links or screenshots: finds each item in real stores, takes the price from the item page and returns a ready HTML poster (a file or one html code block) with the item links under it. No questions first. Use when someone asks to make, update or print a wishlist, gift list or birthday list.';

export function chatSkill() {
  return `---\nname: wish-ops\ndescription: ${JSON.stringify(CHAT_DESCRIPTION)}\nlicense: ${PACKAGE.license}\n---\n\n${chatBody()}`;
}

export function buildSkillZip() {
  return createZip([{ name: 'wish-ops/SKILL.md', data: Buffer.from(chatSkill()) }]);
}

export function generate() {
  return {
    'wish-ops.skill': buildSkillZip(),
    'prompt.md': Buffer.from(buildPrompt()),
    ...Object.fromEntries(CHATS.map((id) => [`prompt-${id}.md`, Buffer.from(buildPrompt(id))])),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const template = buildPosterTemplate();
  if (process.argv.includes('--check')) {
    const current = (url) => {
      try {
        return readFileSync(url);
      } catch {
        return null;
      }
    };
    const stale = [
      ...(current(TEMPLATE)?.toString() === template ? [] : ['skills/wish-ops/references/poster-template.md']),
      ...Object.entries(generate()).filter(([name, data]) => !current(new URL(name, DIST))?.equals(data)).map(([name]) => `dist/${name}`),
    ];
    if (stale.length) {
      console.error(`out of date: ${stale.join(', ')}; run node scripts/build-dist.mjs`);
      process.exit(1);
    }
  } else {
    // The archives and the prompt read the template from the skill folder, so it is written first.
    writeFileSync(TEMPLATE, template);
    mkdirSync(DIST, { recursive: true });
    const files = generate();
    for (const [name, data] of Object.entries(files)) writeFileSync(new URL(name, DIST), data);
    console.log(Object.entries(files).map(([name, data]) => `dist/${name} ${data.length} bytes`).join('\n'));
  }
}
