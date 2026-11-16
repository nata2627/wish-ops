// Pure: no fs, no DOM, so the web page imports this file as is.
import validate from './compiled.mjs';

const HINTS = {
  checked_at: 'a price is set, so add the date it was checked as YYYY-MM-DD',
};

function formatPath(instancePath) {
  if (!instancePath) return 'top level';
  return instancePath
    .split('/')
    .slice(1)
    .map((part) => (/^\d+$/.test(part) ? `[${part}]` : `.${part}`))
    .join('')
    .replace(/^\./, '');
}

function describe(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'string') return JSON.stringify(value.length > 40 ? value.slice(0, 40) + '...' : value);
  return typeof value === 'object' ? 'an object' : String(value);
}

function valueAt(data, instancePath) {
  return instancePath
    .split('/')
    .slice(1)
    .reduce((node, key) => (node == null ? undefined : node[key]), data);
}

function message(err, data) {
  const where = formatPath(err.instancePath);
  const got = describe(valueAt(data, err.instancePath));
  switch (err.keyword) {
    case 'required': {
      const field = err.params.missingProperty;
      return `${where}: missing field "${field}"` + (HINTS[field] ? ` (${HINTS[field]})` : '');
    }
    case 'additionalProperties':
      return `${where}: unknown field "${err.params.additionalProperty}"`;
    case 'type':
      return `${where}: expected ${err.params.type}, got ${got}`;
    case 'anyOf':
      return `${where}: expected a number or null, got ${got}`;
    case 'format':
      return err.params.format === 'date'
        ? `${where}: expected a date like 2026-11-15, got ${got}`
        : `${where}: expected a full URL starting with https://, got ${got}`;
    case 'enum':
      return `${where}: expected one of ${err.params.allowedValues.map((v) => JSON.stringify(v)).join(', ')}, got ${got}`;
    case 'const':
      return `${where}: expected ${JSON.stringify(err.params.allowedValue)}, got ${got}`;
    case 'pattern':
      return where.endsWith('currency') || where.endsWith('currency_default')
        ? `${where}: expected a three-letter currency code like EUR, got ${got}`
        : `${where}: expected lowercase letters, digits and hyphens, got ${got}`;
    case 'minimum':
      return `${where}: must not be negative, got ${got}`;
    case 'minItems':
      return `${where}: the list is empty, add at least one item`;
    case 'minLength':
      return `${where}: must not be empty`;
    case 'maxLength':
      return `${where}: too long, at most ${err.params.limit} characters`;
    default:
      return `${where}: ${err.message}`;
  }
}

export function validateWishlist(data) {
  if (validate(data)) return { ok: true, errors: [] };
  // anyOf already says "number or null", so the per-branch type errors under it are noise.
  const anyOfPaths = new Set(validate.errors.filter((e) => e.keyword === 'anyOf').map((e) => e.instancePath));
  const errors = validate.errors
    .filter((e) => e.keyword !== 'if')
    .filter((e) => !(anyOfPaths.has(e.instancePath) && e.schemaPath.includes('/anyOf/')))
    .map((e) => message(e, data));
  return { ok: false, errors: [...new Set(errors)] };
}

// Engines word JSON.parse errors differently and Safari gives no position at all,
// so the offset of the first syntax error is found here. Only called after JSON.parse failed.
export function jsonErrorOffset(text) {
  let i = 0;
  const fail = () => { throw i; };
  const space = () => { while (/[ \t\n\r]/.test(text[i] ?? '')) i++; };
  const literal = (word) => { if (text.startsWith(word, i)) i += word.length; else fail(); };
  const string = () => {
    if (text[i] !== '"') fail();
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text.charCodeAt(i) < 0x20) fail();
      if (text[i] === '\\') {
        i++;
        if (text[i] === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) fail();
          i += 4;
        } else if (!'"\\/bfnrt'.includes(text[i] ?? 'x')) fail();
      }
      i++;
    }
    if (i >= text.length) fail();
    i++;
  };
  const number = () => {
    const match = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!match) fail();
    i += match[0].length;
  };
  const list = (close, entry) => {
    i++;
    space();
    if (text[i] === close) { i++; return; }
    for (;;) {
      entry();
      space();
      if (text[i] === close) { i++; return; }
      if (text[i] !== ',') fail();
      i++;
      space();
    }
  };
  const value = () => {
    space();
    const c = text[i];
    if (c === '{') list('}', () => { string(); space(); if (text[i] !== ':') fail(); i++; value(); });
    else if (c === '[') list(']', value);
    else if (c === '"') string();
    else if (c === 't') literal('true');
    else if (c === 'f') literal('false');
    else if (c === 'n') literal('null');
    else number();
  };
  try {
    value();
    space();
    if (i < text.length) fail();
    return null;
  } catch (offset) {
    return offset;
  }
}

export function parseWishlist(text) {
  try {
    return { ok: true, data: JSON.parse(text) };
  } catch (err) {
    const pos = jsonErrorOffset(text);
    if (pos === null) return { ok: false, errors: [`not valid JSON: ${err.message}`] };
    const before = text.slice(0, pos).split('\n');
    const line = before.length;
    const column = before.at(-1).length + 1;
    const excerpt = text.split('\n')[line - 1].trim().slice(0, 80) || '(the text ends here)';
    return { ok: false, errors: [`not valid JSON at line ${line}, column ${column}: ${excerpt}`] };
  }
}
