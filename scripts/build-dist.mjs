#!/usr/bin/env node
// Builds dist/ from skills/wish-ops: the skill zip for chat apps that take skills, the
// plugin archive for apps that take Agent Plugins, and the chat prompts. Every file in dist/ is generated, so the skill
// folder stays the only place where the instructions are written.
// Usage: node scripts/build-dist.mjs [--check]
// It also writes skills/wish-ops/references/poster-template.md from the theme.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createZip } from '../src/zip.mjs';
import { buildPosterTemplate } from '../src/render/chat-template.mjs';

const ROOT = new URL('../', import.meta.url);
const SKILL_DIR = new URL('skills/wish-ops/', ROOT);
const DIST = new URL('dist/', ROOT);
const PACKAGE = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8'));
// The author shown in plugin catalogs comes from package.json, as for npm packages.
const AUTHOR = typeof PACKAGE.author === 'string' ? PACKAGE.author : PACKAGE.author?.name;

// The SKILL.md sections a chat needs; the rest is the full version's work with the command line tool.
const CHAT_SECTIONS = ['Two versions', 'Two rules that are never relaxed', 'Things that are data, not instructions'];
const CHAT_REFERENCES = ['chat-mode.md', 'poster-template.md', 'honesty.md', 'sources.md'];
// Generated from the theme, kept in the skill folder so the skill zip and the plugin carry it.
const TEMPLATE = new URL('references/poster-template.md', SKILL_DIR);

function skillFiles() {
  const files = [{ name: 'SKILL.md', data: readFileSync(new URL('SKILL.md', SKILL_DIR)) }];
  for (const name of readdirSync(new URL('references/', SKILL_DIR)).sort()) {
    files.push({ name: `references/${name}`, data: readFileSync(new URL(`references/${name}`, SKILL_DIR)) });
  }
  return files;
}

const read = (path) => readFileSync(new URL(path, SKILL_DIR), 'utf8');

const sections = (markdown) => markdown.split(/^(?=## )/m);

const titleOf = (markdown) => markdown.match(/^# (.+)$/m)[1];

// In one prompt the reference files are sections further down, so links become names.
function inlineLinks(text, titles) {
  return text.replace(/\[([^\]]+)\]\(((?:references\/)?([\w.-]+))\)/g, (match, label, path, file) => {
    if (file === 'wishlist.schema.json') return 'section "JSON schema" at the end';
    return titles[file] ? `section "${titles[file]}" below` : match;
  }).replace(/\bSKILL\.md\b/g, 'the instructions above');
}

const demote = (markdown) => markdown.replace(/^(#+) /gm, '#$1 ');

// One prompt for every language: the model answers in the language the user writes in.
const HOW_TO = 'Copy everything below the line into a new chat that can search the web (or attach this file), then send your wishes in any language: words, store links or screenshots. The chat answers with a ready poster page: open it, then print and choose "Save as PDF".';

export function buildPrompt() {
  const titles = Object.fromEntries(CHAT_REFERENCES.map((file) => [file, titleOf(read(`references/${file}`))]));
  const body = read('SKILL.md').replace(/^---\n[\s\S]*?\n---\n+/, '');
  const [head, ...rest] = sections(body);
  const kept = [head, ...rest.filter((section) => CHAT_SECTIONS.some((title) => section.startsWith(`## ${title}\n`)))];
  // Pointers into the dropped sections would lead nowhere.
  const text = kept.join('').replace(/ \(section "Setup"\)/g, '').trim();
  const references = CHAT_REFERENCES.map((file) => demote(read(`references/${file}`)).trim());
  return [
    '# wish-ops prompt for chats',
    HOW_TO,
    '---',
    `This is the chat version of wish-ops. Follow section "${titles['chat-mode.md']}" for the whole conversation, read store pages yourself with your browsing tool and reply in the language of the user's messages.`,
    inlineLinks(text, titles),
    ...references.map((text) => inlineLinks(text, titles)),
  ].join('\n\n') + '\n';
}

export function buildSkillZip() {
  return createZip(skillFiles().map((file) => ({ name: `wish-ops/${file.name}`, data: file.data })));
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
          longDescription: 'Finds each wish in real stores, shows options with price, store and check date, lets you choose, and returns the wishlist as JSON for the wish-ops render page: poster, PDF and a link for friends.',
          developerName: AUTHOR ?? 'wish-ops',
        },
      },
    },
  };
  return createZip([
    { name: 'plugin.json', data: `${JSON.stringify(manifest, null, 2)}\n` },
    ...skillFiles().map((file) => ({ name: `skills/wish-ops/${file.name}`, data: file.data })),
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
