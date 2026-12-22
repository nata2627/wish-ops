#!/usr/bin/env node
// Checks what is about to be pushed: commit messages and every file those commits touch.
// `--tree` checks only the current files (part of `npm run check`).
// Private word lists and personal folders live outside git, in orchestration/.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Built from code points so this file does not trip its own checks.
const EM_DASH = String.fromCodePoint(0x2014);
const HOME_PATH = '/' + 'Users/';

const BINARY = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.pdf', '.woff', '.woff2', '.zip', '.skill', '.ico']);
const WORK_FILES = /^(CLAUDE\.md|AGENTS\.md|STATE\.md|\.claude\/|orchestration\/|runs\/|\.harness-backup\/|scripts\/harness\/|\.agents\/(hooks\.json|harness\.json|skills\/|agents\/))/;
const CYRILLIC_OK = /^(dist\/prompt(-[a-z]+)?\.md|skills\/wish-ops\/references\/phrases\.ru\.md|dist\/prompt\.ru\.md|web\/i18n\/ru\.json|tests\/fixtures\/|examples\/[^/]+\.ru\.json)$|^tests\/fixtures\//;
const PLATFORMS_OK = /^(README\.md|skills\/|\.claude-plugin\/|dist\/)/;
// Store pages saved as test input keep their own text: style rules do not apply, privacy rules do.
const SAVED_PAGES = /^tests\/fixtures\/pages\//;
const WORD_RULES_EXEMPT = new Set(['scripts/prepush-check.mjs', 'tests/prepush-check.test.mjs', 'package-lock.json']);

const SECRET_PATTERNS = [
  ['GitHub token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{50,}/],
  ['API key', /\bsk-(ant-)?[A-Za-z0-9_-]{24,}/],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{30,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ['Telegram bot token', /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const SECRET_FILE = /(^|\/)(\.env(\.[^/]+)?|[^/]+\.(pem|key|p12|pfx|session)|id_(rsa|ed25519)[^/]*|credentials\.json|token\.json)$/i;

const CYRILLIC = /\p{Script=Cyrillic}/u;
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const EMAIL_OK = /@(example\.(com|org|net)|users\.noreply\.github\.com)$|^noreply@/i;

const REQUEST_PHRASES = [
  /\bas requested\b/i, /\bper your request\b/i, /\bthe user (asked|wants|requested)\b/i, /\bthe owner\b/i,
  /\bthe author (decided|asked|wants)\b/i, /\bon behalf of\b/i, /\b(the|my|our) client\b/i, /\bcontractor\b/i,
  // Russian equivalents, escaped so this file stays in English.
  /\u043f\u043e (\u0442\u0432\u043e\u0435\u0439|\u0432\u0430\u0448\u0435\u0439|\u0435\u0435|\u0435\u0433\u043e) \u043f\u0440\u043e\u0441\u044c\u0431\u0435/iu, /\u043a\u0430\u043a (\u043f\u0440\u043e\u0441\u0438\u043b|\u043f\u0440\u043e\u0441\u0438\u043b\u0430|\u043f\u0440\u043e\u0441\u0438\u043b\u0438)/iu, /\u0437\u0430\u043a\u0430\u0437\u0447\u0438\u043a/iu, /\u0438\u0441\u043f\u043e\u043b\u043d\u0438\u0442\u0435\u043b/iu, /\u0432\u043b\u0430\u0434\u0435\u043b\u0438\u0446/iu,
];
const AI_AUTHOR = /\b(generated|written|created|made|authored|produced) (by|with|using) (an? )?(ai|llm|assistant|claude|chatgpt|gpt|codex|gemini|copilot)\b|\bco-authored-by\b|\bgenerated with\b/i;
const PLATFORM_NAMES = /\b(claude code|claude\.ai|claude|codex|chatgpt|deepseek|gemini)\b/i;
const COMMIT_AI_WORDS = /\b(claude|gpt|chatgpt|ai|llm|assistant|generated|copilot)\b/i;

function readList(root, name) {
  const file = join(root, 'orchestration', name);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text, word) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(word)}(?![\\p{L}\\p{N}])`, 'iu').test(text);

export function checkCommitMessage(message, { words = [] } = {}) {
  const problems = [];
  const text = message.replace(/\n+$/, '');
  const [subject, ...rest] = text.split('\n');
  if (rest.some((l) => l.trim())) problems.push('has a body, keep one line');
  if (subject.length > 72) problems.push(`subject is ${subject.length} characters, limit 72`);
  if (/\.$/.test(subject)) problems.push('subject ends with a period');
  if (CYRILLIC.test(text)) problems.push('contains Cyrillic, write in English');
  if (EMOJI.test(text)) problems.push('contains emoji');
  if (text.includes(EM_DASH)) problems.push('contains an em dash');
  if (AI_AUTHOR.test(text)) problems.push('mentions AI authorship');
  const aiWord = COMMIT_AI_WORDS.exec(text);
  if (aiWord) problems.push(`mentions "${aiWord[0]}"`);
  for (const re of REQUEST_PHRASES) if (re.test(text)) problems.push(`work-on-request phrase "${re.exec(text)[0]}"`);
  for (const w of words) if (hasWord(text, w)) problems.push('contains a private word');
  return problems;
}

export function checkFile(path, content, { words = [], personalHashes = new Set() } = {}) {
  const problems = [];
  if (WORK_FILES.test(path)) problems.push('work file must not be committed');
  if (SECRET_FILE.test(path) && !/\.(example|sample|template)$/i.test(path)) problems.push('looks like a secrets file');
  if (personalHashes.has(createHash('sha256').update(content).digest('hex'))) problems.push('same bytes as a file from the personal wishlist');
  if (BINARY.has(extname(path).toLowerCase())) return problems;

  const text = content.toString('utf8');
  for (const [name, re] of SECRET_PATTERNS) if (re.test(text)) problems.push(`possible ${name}`);
  const lines = text.split('\n');
  const at = (re) => lines.findIndex((l) => re.test(l)) + 1;
  const saved = SAVED_PAGES.test(path);
  if (text.includes(EM_DASH) && !saved) problems.push(`em dash at line ${lines.findIndex((l) => l.includes(EM_DASH)) + 1}`);
  if (text.includes(HOME_PATH)) problems.push(`absolute home path at line ${lines.findIndex((l) => l.includes(HOME_PATH)) + 1}`);
  if (saved) {
    for (const w of words) if (hasWord(text, w)) problems.push('contains a private word');
    return problems;
  }
  if (EMOJI.test(text)) problems.push(`emoji at line ${at(EMOJI)}`);
  if (!CYRILLIC_OK.test(path) && CYRILLIC.test(text)) problems.push(`Cyrillic at line ${at(CYRILLIC)}, only translations may use it`);
  const emails = (text.match(EMAIL) ?? []).filter((e) => !EMAIL_OK.test(e) && !/\.(png|jpe?g|webp|svg|js|mjs|css)$/i.test(e) && !/^[\w-]+@\d/.test(e));
  if (emails.length) problems.push(`email address at line ${at(new RegExp(escapeRe(emails[0])))}`);

  if (!WORD_RULES_EXEMPT.has(path)) {
    for (const re of REQUEST_PHRASES) if (re.test(text)) problems.push(`work-on-request phrase "${re.exec(text)[0]}" at line ${at(re)}`);
    if (AI_AUTHOR.test(text)) problems.push(`AI authorship phrase at line ${at(AI_AUTHOR)}`);
    if (!PLATFORMS_OK.test(path) && PLATFORM_NAMES.test(text)) problems.push(`platform name "${PLATFORM_NAMES.exec(text)[0]}" at line ${at(PLATFORM_NAMES)}, allowed only in README, skills/, .claude-plugin/, dist/`);
    for (const w of words) if (hasWord(text, w)) problems.push('contains a private word');
  }
  return problems;
}

export function hashDirs(dirs) {
  const hashes = new Set();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else hashes.add(createHash('sha256').update(readFileSync(full)).digest('hex'));
    }
  };
  for (const dir of dirs) if (existsSync(dir)) walk(dir);
  return hashes;
}

const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });

function commitsToPush() {
  let range = 'HEAD';
  try {
    git(['rev-parse', '--abbrev-ref', '@{u}'], { stdio: 'pipe' });
    range = '@{u}..HEAD';
  } catch {
    // Nothing pushed yet: every commit goes out.
  }
  return git(['rev-list', '--reverse', range]).split('\n').filter(Boolean);
}

function main() {
  const root = git(['rev-parse', '--show-toplevel']).trim();
  process.chdir(root);
  const words = [...readList(root, 'private-words.txt'), ...readList(root, 'prepush-words.txt')];
  const dirs = readList(root, 'prepush-personal-dirs.txt').map((d) => d.replace(/^~(?=\/|$)/, homedir()));
  const opts = { words, personalHashes: hashDirs(dirs) };
  const findings = [];
  const seenBlobs = new Set();

  const checkBlob = (where, path, read) => {
    for (const p of checkFile(path, read(), opts)) findings.push(`${where} ${path}: ${p}`);
  };

  if (process.argv.includes('--tree')) {
    const files = git(['ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
    for (const f of files) if (existsSync(f)) checkBlob('tree', f, () => readFileSync(f));
  } else {
    const commits = commitsToPush();
    for (const sha of commits) {
      const short = sha.slice(0, 7);
      for (const p of checkCommitMessage(git(['log', '-1', '--format=%B', sha]), opts)) findings.push(`commit ${short}: ${p}`);
      const entries = git(['diff-tree', '--root', '--no-commit-id', '-r', '-z', '--diff-filter=d', sha]).split('\0').filter(Boolean);
      for (let i = 0; i < entries.length; i += 2) {
        const blob = entries[i].split(' ')[3];
        const path = entries[i + 1];
        if (seenBlobs.has(blob)) continue;
        seenBlobs.add(blob);
        checkBlob(`commit ${short}`, path, () => execFileSync('git', ['cat-file', 'blob', blob], { maxBuffer: 1 << 28 }));
      }
    }
    console.log(`prepush: ${commits.length} commit(s), ${seenBlobs.size} file version(s) checked`);
  }

  for (const f of findings) console.error(f);
  if (findings.length) {
    console.error(`prepush: ${findings.length} problem(s)`);
    process.exit(1);
  }
  console.log(`prepush: ok${process.argv.includes('--tree') ? ' (tree)' : ''}, ${words.length} private words, ${opts.personalHashes.size} personal files hashed`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
