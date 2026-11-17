#!/usr/bin/env node
// Builds dist/ from skills/wish-ops: the skill zip for chat apps that take skills, the
// plugin archive for apps that take Agent Plugins, and the chat prompts. Every file in dist/ is generated, so the skill
// folder stays the only place where the instructions are written.
// Usage: node scripts/build-dist.mjs [--check]
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createZip } from '../src/zip.mjs';

const ROOT = new URL('../', import.meta.url);
const SKILL_DIR = new URL('skills/wish-ops/', ROOT);
const DIST = new URL('dist/', ROOT);
const PACKAGE = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8'));
// The author shown in plugin catalogs comes from package.json, as for npm packages.
const AUTHOR = typeof PACKAGE.author === 'string' ? PACKAGE.author : PACKAGE.author?.name;

// SKILL.md sections that need a shell; a chat cannot follow them.
const SHELL_ONLY = ['Which mode', 'build: render the poster', 'export: PDF and link for friends', 'Setup'];
const CHAT_REFERENCES = ['chat-mode.md', 'honesty.md', 'sources.md', 'wishlist-format.md'];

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
const HOW_TO = 'Copy everything below the line into a new chat that can search the web, then send your wishes in any language: words, store links or screenshots. When you are done choosing, the chat gives you a JSON block: paste it into the wish-ops render page to get the poster, a PDF and a link for friends.';

export function buildPrompt() {
  const titles = Object.fromEntries(CHAT_REFERENCES.map((file) => [file, titleOf(read(`references/${file}`))]));
  const body = read('SKILL.md').replace(/^---\n[\s\S]*?\n---\n+/, '');
  const kept = sections(body).filter((section) => !SHELL_ONLY.some((title) => section.startsWith(`## ${title}\n`)));
  // Pointers into the dropped sections would lead nowhere.
  const text = kept.join('').replace(/ \(see "(?:Setup)" below\)/g, '').trim();
  const references = CHAT_REFERENCES.map((file) => demote(read(`references/${file}`)).trim());
  const schema = read('references/wishlist.schema.json').trim();
  return [
    '# wish-ops prompt for chats',
    HOW_TO,
    '---',
    `You are wish-ops in chat mode. You cannot run commands or write files, so follow section "${titles['chat-mode.md']}" for the output. Where the text below mentions commands, scripts, the CLI or local files, skip that part and read store pages yourself with your browsing tool. Reply in the language of the user's messages.`,
    inlineLinks(text, titles),
    ...references.map((text) => inlineLinks(text, titles)),
    `## JSON schema\n\n\`\`\`json\n${schema}\n\`\`\``,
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
  const files = generate();
  if (process.argv.includes('--check')) {
    const stale = Object.entries(files).filter(([name, data]) => {
      try {
        return !readFileSync(new URL(name, DIST)).equals(data);
      } catch {
        return true;
      }
    });
    if (stale.length) {
      console.error(`dist/ is out of date (${stale.map(([name]) => name).join(', ')}), run node scripts/build-dist.mjs`);
      process.exit(1);
    }
  } else {
    mkdirSync(DIST, { recursive: true });
    for (const [name, data] of Object.entries(files)) writeFileSync(new URL(name, DIST), data);
    console.log(Object.entries(files).map(([name, data]) => `dist/${name} ${data.length} bytes`).join('\n'));
  }
}
