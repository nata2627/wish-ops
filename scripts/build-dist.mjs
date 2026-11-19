#!/usr/bin/env node
// Builds dist/ from skills/wish-ops: the skill zip for chat apps that take skills, the
// plugin archive for apps that take Agent Plugins, and the chat prompt. All three are the chat
// version only. Every file in dist/ is generated, so the skill folder stays the only place
// where the instructions are written.
// Usage: node scripts/build-dist.mjs [--check]
// It also writes skills/wish-ops/references/poster-template.md from the theme.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createZip } from '../src/zip.mjs';
import { buildPosterTemplate } from '../src/render/chat-template.mjs';

const ROOT = new URL('../', import.meta.url);
const SKILL_DIR = new URL('skills/wish-ops/', ROOT);
const DIST = new URL('dist/', ROOT);
const PACKAGE = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8'));
// The author shown in plugin catalogs comes from package.json, as for npm packages.
const AUTHOR = typeof PACKAGE.author === 'string' ? PACKAGE.author : PACKAGE.author?.name;

// The chat version is chat-mode.md and the poster template, nothing else: the rest of the
// skill is the full version's work with the command line tool and only blurs the rules.
const CHECKLIST = '## Before you send';
// Generated from the theme, kept in the skill folder so the skill zip and the plugin carry it.
const TEMPLATE = new URL('references/poster-template.md', SKILL_DIR);

const read = (path) => readFileSync(new URL(path, SKILL_DIR), 'utf8');

const demote = (markdown) => markdown.replace(/^(#+) /gm, '#$1 ');

// One prompt for every language: the model answers in the language the user writes in.
const HOW_TO = 'Copy everything below the line into a new chat that can search the web (or attach this file), then send your wishes in any language: words, store links or screenshots. The chat answers with a ready poster page: open it, then print and choose "Save as PDF".';

// The chat rules, the template and the checklist in one text. Weaker models hold the first
// and the last lines best: the contract opens it, the checklist ends it.
function chatBody() {
  const chat = read('references/chat-mode.md').trim();
  const [rules, checklist] = chat.split(`\n${CHECKLIST}\n`);
  const template = demote(read('references/poster-template.md')).trim();
  return [rules.trim(), template, `${CHECKLIST}\n\n${checklist.trim()}`].join('\n\n') + '\n';
}

export function buildPrompt() {
  return ['# wish-ops prompt for chats', HOW_TO, '---', chatBody()].join('\n\n');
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

// Agent Plugins format: plugin.json at the root, skills found
// in skills/ without a manifest field. https://developers.openai.com/plugins/build/plugins.md
export function buildPlugin() {
  const manifest = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: 'wish-ops',
    version: PACKAGE.version,
    description: PACKAGE.description,
    ...(AUTHOR ? { author: { name: AUTHOR } } : {}),
    license: PACKAGE.license,
    keywords: ['wishlist', 'gifts', 'poster', 'prices'],
    extensions: {
      'com.openai': {
        interface: {
          displayName: 'wish-ops',
          shortDescription: 'Wishlist poster from your wishes, with checked prices',
          longDescription: 'Finds each wish in real stores, takes the price from the item page and answers at once with a ready wishlist poster as an HTML page, with the item links under it. Open the page in a browser; print it to get a PDF.',
          developerName: AUTHOR ?? 'wish-ops',
        },
      },
    },
  };
  return createZip([
    { name: 'plugin.json', data: `${JSON.stringify(manifest, null, 2)}\n` },
    { name: 'skills/wish-ops/SKILL.md', data: Buffer.from(chatSkill()) },
  ]);
}

export function generate() {
  return {
    'wish-ops-skill.zip': buildSkillZip(),
    'wish-ops-plugin.zip': buildPlugin(),
    'prompt.md': Buffer.from(buildPrompt()),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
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
