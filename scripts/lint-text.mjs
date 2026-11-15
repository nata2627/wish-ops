#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEXT_EXTENSIONS = new Set(['.md', '.html', '.mjs', '.js', '.css', '.json', '.txt']);

// Built from code points so this file does not trip its own checks.
const EM_DASH = String.fromCodePoint(0x2014);
const HOME_PATH = '/' + 'Users/';

const RULES = [
  { name: 'em dash', test: (line) => line.includes(EM_DASH) },
  { name: 'absolute home path', test: (line) => line.includes(HOME_PATH) },
];

export function findTextIssues(content, file) {
  const issues = [];
  content.split('\n').forEach((line, i) => {
    for (const rule of RULES) {
      if (rule.test(line)) issues.push({ file, line: i + 1, rule: rule.name });
    }
  });
  return issues;
}

export function listRepoFiles(cwd = process.cwd()) {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd, encoding: 'utf8' });
  return out.split('\0').filter((f) => f && TEXT_EXTENSIONS.has(extname(f)) && !f.endsWith('package-lock.json'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const issues = listRepoFiles().flatMap((f) => findTextIssues(readFileSync(f, 'utf8'), f));
  for (const { file, line, rule } of issues) console.error(`${file}:${line}: ${rule}`);
  if (issues.length) {
    console.error(`lint-text: ${issues.length} issue(s)`);
    process.exit(1);
  }
  console.log('lint-text: ok');
}
