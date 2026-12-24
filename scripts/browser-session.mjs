#!/usr/bin/env node
// Keeps one Chrome window open across read-page.mjs and extract-product.mjs calls so a
// user solves a site captcha (Lamoda, Ozon, Wildberries) once instead of on every link.
// Usage:
//   node scripts/browser-session.mjs open [url] [--wait seconds]
//   node scripts/browser-session.mjs status
//   node scripts/browser-session.mjs close
import { parseArgs } from 'node:util';
import { checkMessage, closeSession, openSession, readActiveSession } from '../src/sources/browser.mjs';

const { positionals: [cmd, url], values } = parseArgs({
  allowPositionals: true,
  options: { wait: { type: 'string', default: '180' }, headless: { type: 'boolean', default: false } },
});

if (!cmd || !['open', 'status', 'close'].includes(cmd)) {
  console.error('Usage: node scripts/browser-session.mjs open [url] [--wait seconds] | status | close');
  process.exit(2);
}

const log = (line) => console.error(line);

if (cmd === 'open') {
  const waitForPersonMs = Number(values.wait) * 1000;
  const res = await openSession({
    url: url ?? null,
    headless: values.headless,
    waitForPersonMs,
    onCheck: (reason) => log(checkMessage(reason, waitForPersonMs)),
  });
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.ok ? 0 : 1);
} else if (cmd === 'status') {
  const active = await readActiveSession();
  console.log(JSON.stringify(active ? { open: true, ...active } : { open: false }, null, 2));
} else if (cmd === 'close') {
  const res = await closeSession();
  console.log(JSON.stringify(res, null, 2));
}
